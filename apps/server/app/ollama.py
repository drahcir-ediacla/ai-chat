"""A small async client for the parts of the Ollama API this app uses."""

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass

import httpx


class OllamaError(Exception):
    """Ollama couldn't be reached or reported an error."""


@dataclass(frozen=True)
class ChatChunk:
    content: str = ""
    thinking: str = ""


class OllamaClient:
    def __init__(self, base_url: str) -> None:
        self.base_url = base_url.rstrip("/")
        # No read timeout: loading a model or a long "thinking" pause can take minutes.
        self._http = httpx.AsyncClient(
            base_url=self.base_url, timeout=httpx.Timeout(10.0, read=None)
        )

    async def aclose(self) -> None:
        await self._http.aclose()

    def _unreachable(self, exc: Exception) -> OllamaError:
        return OllamaError(
            f"Can't reach Ollama at {self.base_url}. Start it with \"ollama serve\" and try again."
        )

    async def list_models(self) -> list[dict]:
        """Installed models that can chat (embedding-only models are left out)."""
        try:
            response = await self._http.get("/api/tags")
        except httpx.HTTPError as exc:
            raise self._unreachable(exc) from exc
        if response.status_code != 200:
            raise OllamaError(f"Ollama returned {response.status_code}")

        models = []
        for m in response.json().get("models", []):
            capabilities = m.get("capabilities") or []
            if capabilities and "completion" not in capabilities:
                continue
            models.append(
                {
                    "name": m["name"],
                    "parameter_size": (m.get("details") or {}).get("parameter_size"),
                    "capabilities": capabilities,
                }
            )
        return sorted(models, key=lambda m: m["name"])

    async def chat_stream(self, model: str, messages: list[dict]) -> AsyncIterator[ChatChunk]:
        """Streams a reply. Closing the iterator early closes the request, which makes
        Ollama stop generating."""
        try:
            async with self._http.stream(
                "POST", "/api/chat", json={"model": model, "messages": messages, "stream": True}
            ) as response:
                if response.status_code != 200:
                    body = (await response.aread()).decode(errors="replace")
                    try:
                        detail = json.loads(body).get("error") or body
                    except ValueError:
                        detail = body or f"Ollama returned {response.status_code}"
                    raise OllamaError(detail)

                async for line in response.aiter_lines():
                    if not line.strip():
                        continue
                    data = json.loads(line)
                    if data.get("error"):
                        raise OllamaError(data["error"])
                    message = data.get("message") or {}
                    chunk = ChatChunk(
                        content=message.get("content") or "", thinking=message.get("thinking") or ""
                    )
                    if chunk.content or chunk.thinking:
                        yield chunk
        except httpx.HTTPError as exc:
            raise self._unreachable(exc) from exc
