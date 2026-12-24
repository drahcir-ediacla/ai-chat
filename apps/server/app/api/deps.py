from fastapi import Request

from app.ollama import OllamaClient


def get_ollama(request: Request) -> OllamaClient:
    """The shared Ollama client created at startup (see app.main.lifespan)."""
    return request.app.state.ollama
