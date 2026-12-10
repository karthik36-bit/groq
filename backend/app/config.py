"""Application settings loaded from environment variables / .env file."""
from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    """Typed, validated configuration. Field names map to env vars case-insensitively
    (e.g. `groq_api_key` <- GROQ_API_KEY)."""

    model_config = SettingsConfigDict(
        env_file=(str(_ENV_PATH), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Groq Chatbot API"
    environment: str = "development"

    groq_api_key: str = Field(..., min_length=10)

    # Stored as comma-separated strings so they are easy to set in .env;
    # exposed as lists through the properties below.
    allowed_models_raw: str = Field(
        "llama-3.3-70b-versatile,openai/gpt-oss-120b,openai/gpt-oss-20b,llama-3.1-8b-instant",
        alias="ALLOWED_MODELS",
    )
    default_model: str | None = None

    temperature: float = Field(0.7, ge=0.0, le=2.0)
    max_tokens: int = Field(2048, ge=1, le=32768)
    max_history_messages: int = Field(40, ge=1)
    system_prompt: str = (
        "You are a helpful, knowledgeable AI assistant. Answer clearly and accurately. "
        "Use Markdown for formatting and fenced code blocks with a language tag for code."
    )

    cors_origins_raw: str = Field("http://localhost:5173", alias="CORS_ORIGINS")
    rate_limit_per_minute: int = Field(30, ge=1)

    @field_validator("allowed_models_raw")
    @classmethod
    def must_have_allowed_models(cls, value: str) -> str:
        if not any(m.strip() for m in value.split(",")):
            raise ValueError("ALLOWED_MODELS must include at least one model ID.")
        return value

    @property
    def allowed_models(self) -> list[str]:
        return [m.strip() for m in self.allowed_models_raw.split(",") if m.strip()]

    @property
    def resolved_default_model(self) -> str:
        if self.default_model and self.default_model in self.allowed_models:
            return self.default_model
        return self.allowed_models[0]

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins_raw.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance (env is read once per process)."""
    return Settings()
