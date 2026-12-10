"""FastAPI dependencies: service injection and a per-IP rate limiter."""
import asyncio
import time
from collections import defaultdict, deque

from fastapi import Depends, HTTPException, Request, status

from app.config import Settings, get_settings
from app.services.groq_service import GroqService


def get_groq_service(request: Request) -> GroqService:
    """The service is created once in the app lifespan and stored on app.state."""
    return request.app.state.groq_service


class SlidingWindowRateLimiter:
    """In-memory sliding-window limiter (fine for a single process;
    use Redis for multi-instance deployments)."""

    def __init__(self, window_seconds: int = 60) -> None:
        self.window = window_seconds
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.lock = asyncio.Lock()

    async def check(self, key: str, limit: int) -> None:
        now = time.monotonic()
        async with self.lock:
            bucket = self.hits[key]
            while bucket and now - bucket[0] > self.window:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = int(self.window - (now - bucket[0])) + 1
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many requests. Please slow down.",
                    headers={"Retry-After": str(retry_after)},
                )
            bucket.append(now)

            # Periodically prune stale empty buckets to keep memory bounded.
            if len(self.hits) > 1024:
                stale = [k for k, q in self.hits.items() if not q or now - q[-1] > self.window]
                for k in stale:
                    del self.hits[k]


_limiter = SlidingWindowRateLimiter()


async def rate_limit(request: Request, settings: Settings = Depends(get_settings)) -> None:
    client_ip = request.client.host if request.client else "unknown"
    await _limiter.check(client_ip, settings.rate_limit_per_minute)
