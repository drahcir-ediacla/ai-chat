from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import get_ollama
from app.ollama import OllamaClient, OllamaError
from app.schemas import ModelList

router = APIRouter(tags=["models"])


@router.get("/models", response_model=ModelList)
async def list_models(ollama: OllamaClient = Depends(get_ollama)) -> dict:
    """Models installed in Ollama that can be used for chat."""
    try:
        return {"models": await ollama.list_models()}
    except OllamaError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
