from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import conversations, health, models
from app.config import get_settings
from app.database import engine
from app.ollama import OllamaClient


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.ollama = OllamaClient(get_settings().ollama_url)
    yield
    await app.state.ollama.aclose()
    await engine.dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title=settings.app_name, debug=settings.debug, lifespan=lifespan)

    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    app.include_router(health.router)
    app.include_router(conversations.router, prefix="/api/v1")
    app.include_router(models.router, prefix="/api/v1")
    return app


app = create_app()
