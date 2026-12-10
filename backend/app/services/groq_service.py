"""Thin, async wrapper around the Groq SDK.

Keeps all Groq-specific logic (model resolution, prompt assembly, streaming,
usage extraction) in one place so routers stay small and testable.
"""
import inspect
import logging
from collections.abc import AsyncIterator
from typing import Any

from groq import AsyncGroq

from app.config import Settings
from app.schemas import ChatRequest, ChatResponse, Usage

logger = logging.getLogger(__name__)

# Friendly names shown in the UI's model picker.
MODEL_LABELS: dict[str, str] = {
    "llama-3.3-70b-versatile": "Llama 3.3 70B",
    "llama-3.1-8b-instant": "Llama 3.1 8B (fast)",
    "openai/gpt-oss-120b": "GPT-OSS 120B",
    "openai/gpt-oss-20b": "GPT-OSS 20B",
    "qwen/qwen3.8-27b": "Qwen 3.8 27B",
    "allam-2-7b": "ALLaM 2 7B",
}


class ModelNotAllowedError(ValueError):
    """Raised when a client requests a model that is not in ALLOWED_MODELS."""


class GroqService:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        # One client per process: it holds a pooled HTTP connection.
        self.client = AsyncGroq(api_key=settings.groq_api_key, timeout=60.0, max_retries=2)

    # ---------- helpers ----------
    def list_models(self) -> list[dict[str, str]]:
        return [{"id": m, "label": MODEL_LABELS.get(m, m)} for m in self.settings.allowed_models]

    def resolve_model(self, requested: str | None) -> str:
        if not requested:
            return self.settings.resolved_default_model
        if requested not in self.settings.allowed_models:
            raise ModelNotAllowedError(f"Model '{requested}' is not allowed.")
        return requested

    def build_messages(self, req: ChatRequest) -> list[dict[str, str]]:
        """System prompt + the most recent N turns (keeps context within limits)."""
        system = req.system_prompt or self.settings.system_prompt
        history = req.messages[-self.settings.max_history_messages :]
        return [{"role": "system", "content": system}] + [m.model_dump() for m in history]

    def _params(self, req: ChatRequest) -> dict[str, Any]:
        return {
            "model": self.resolve_model(req.model),
            "messages": self.build_messages(req),
            "temperature": req.temperature if req.temperature is not None else self.settings.temperature,
            "max_tokens": req.max_tokens or self.settings.max_tokens,
        }

    @staticmethod
    def _to_usage(raw: Any) -> Usage | None:
        if raw is None:
            return None
        return Usage(
            prompt_tokens=getattr(raw, "prompt_tokens", 0) or 0,
            completion_tokens=getattr(raw, "completion_tokens", 0) or 0,
            total_tokens=getattr(raw, "total_tokens", 0) or 0,
        )

    # ---------- public API ----------
    async def complete(self, req: ChatRequest) -> ChatResponse:
        """Single, non-streaming completion."""
        params = self._params(req)
        completion = await self.client.chat.completions.create(**params)
        return ChatResponse(
            id=completion.id,
            model=completion.model,
            content=completion.choices[0].message.content or "",
            usage=self._to_usage(completion.usage),
        )

    async def stream(self, req: ChatRequest) -> AsyncIterator[dict[str, Any]]:
        """Yield events: {'type':'start'} -> {'type':'token'}* -> {'type':'done'}."""
        params = self._params(req)
        yield {"type": "start", "model": params["model"]}

        stream = await self.client.chat.completions.create(**params, stream=True)
        usage: Usage | None = None
        try:
            async for chunk in stream:
                if chunk.choices:
                    delta = chunk.choices[0].delta.content
                    if delta:
                        yield {"type": "token", "content": delta}
                # Groq attaches token usage to the final chunk under `x_groq`.
                x_groq = getattr(chunk, "x_groq", None)
                raw_usage = getattr(x_groq, "usage", None) if x_groq is not None else getattr(chunk, "usage", None)
                if raw_usage is not None:
                    usage = self._to_usage(raw_usage)
        finally:
            close_fn = getattr(stream, "close", None)
            if callable(close_fn):
                result = close_fn()
                if inspect.isawaitable(result):
                    await result

        yield {"type": "done", "usage": usage.model_dump() if usage else None}

    async def close(self) -> None:
        await self.client.close()
