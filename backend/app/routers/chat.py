"""Chat endpoints: model list, one-shot completion, and SSE streaming."""
import json
import logging
from collections.abc import AsyncIterator

import groq
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from app.config import Settings, get_settings
from app.dependencies import get_groq_service, rate_limit
from app.schemas import ChatRequest, ChatResponse, ModelInfo, ModelsResponse
from app.services.groq_service import GroqService, ModelNotAllowedError

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["chat"])


def map_groq_error(exc: Exception) -> tuple[int, str]:
    """Translate SDK exceptions into (HTTP status, user-safe message)."""
    if isinstance(exc, ModelNotAllowedError):
        return status.HTTP_400_BAD_REQUEST, str(exc)
    if isinstance(exc, groq.AuthenticationError):
        return status.HTTP_502_BAD_GATEWAY, "Groq rejected the API key. Check GROQ_API_KEY."
    if isinstance(exc, groq.RateLimitError):
        return status.HTTP_429_TOO_MANY_REQUESTS, "Groq rate limit reached. Try again shortly."
    if isinstance(exc, groq.BadRequestError):
        return status.HTTP_400_BAD_REQUEST, "The request was rejected by the model provider."
    if isinstance(exc, groq.APITimeoutError):
        return status.HTTP_504_GATEWAY_TIMEOUT, "The model took too long to respond."
    if isinstance(exc, groq.APIConnectionError):
        return status.HTTP_503_SERVICE_UNAVAILABLE, "Could not reach Groq. Check your connection."
    if isinstance(exc, groq.APIStatusError):
        return status.HTTP_502_BAD_GATEWAY, f"Upstream error ({exc.status_code})."
    return status.HTTP_500_INTERNAL_SERVER_ERROR, "Unexpected server error."


def log_error(code: int, message: str) -> None:
    """5xx = our/upstream fault -> full traceback; 4xx = client issue -> warning."""
    if code >= 500:
        logger.exception(message)
    else:
        logger.warning(message)


def sse(data: dict) -> str:
    """Format one Server-Sent Event frame."""
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n"


@router.get("/models", response_model=ModelsResponse)
async def list_models(
    service: GroqService = Depends(get_groq_service),
    settings: Settings = Depends(get_settings),
) -> ModelsResponse:
    return ModelsResponse(
        models=[ModelInfo(**m) for m in service.list_models()],
        default=settings.resolved_default_model,
    )


@router.post("/chat", response_model=ChatResponse, dependencies=[Depends(rate_limit)])
async def chat(req: ChatRequest, service: GroqService = Depends(get_groq_service)) -> ChatResponse:
    """Non-streaming endpoint (handy for scripts, tests and integrations)."""
    try:
        return await service.complete(req)
    except Exception as exc:  # noqa: BLE001 - mapped to a clean HTTP error
        code, message = map_groq_error(exc)
        log_error(code, message)
        raise HTTPException(status_code=code, detail=message) from exc


@router.post("/chat/stream", dependencies=[Depends(rate_limit)])
async def chat_stream(
    req: ChatRequest,
    request: Request,
    service: GroqService = Depends(get_groq_service),
) -> StreamingResponse:
    """Stream tokens as Server-Sent Events.

    Validation errors (e.g. disallowed model) are raised *before* streaming starts,
    so the client gets a normal HTTP error. Errors mid-stream are sent as an
    `{"type": "error"}` event because the 200 status has already been sent.
    """
    try:
        service.resolve_model(req.model)
    except ModelNotAllowedError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    async def event_generator() -> AsyncIterator[str]:
        try:
            async for event in service.stream(req):
                if await request.is_disconnected():
                    logger.info("Client disconnected; stopping stream")
                    break
                yield sse(event)
        except Exception as exc:  # noqa: BLE001
            code, message = map_groq_error(exc)
            log_error(code, message)
            yield sse({"type": "error", "status": code, "message": message})

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",  # disable proxy buffering (nginx)
        },
    )
