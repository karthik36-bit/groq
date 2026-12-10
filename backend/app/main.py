"""FastAPI application factory and entry point.

Run with:  uvicorn app.main:app --reload --port 8000
"""
import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routers import chat, health
from app.services.groq_service import GroqService

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [%(name)s] %(message)s")
logger = logging.getLogger("app")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Create shared resources on startup and clean them up on shutdown."""
    settings = get_settings()
    app.state.groq_service = GroqService(settings)
    logger.info("Started %s with models: %s", settings.app_name, ", ".join(settings.allowed_models))
    yield
    await app.state.groq_service.close()
    logger.info("Shutdown complete")


def create_app() -> FastAPI:
    settings = get_settings()
    is_prod = settings.environment.lower() == "production"
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def log_requests(request: Request, call_next):
        start = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - start) * 1000
        logger.info("%s %s -> %s (%.0f ms)", request.method, request.url.path, response.status_code, elapsed_ms)
        return response

    app.include_router(health.router)
    app.include_router(chat.router)
    return app


app = create_app()
