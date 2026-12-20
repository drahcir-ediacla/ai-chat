from collections.abc import AsyncIterator

from app.ollama import ChatChunk, OllamaError


class FakeOllama:
    """Stands in for OllamaClient. Replies with the given chunks, optionally failing part-way."""

    def __init__(
        self,
        chunks: list[ChatChunk] | None = None,
        fail_after: int | None = None,
        models: list[dict] | None = None,
        unreachable: bool = False,
    ) -> None:
        self.chunks = chunks if chunks is not None else [ChatChunk(content="Hello"), ChatChunk(content=" there")]
        self.fail_after = fail_after
        self.models = models if models is not None else []
        self.unreachable = unreachable
        self.calls: list[dict] = []
        self.closed = False

    async def list_models(self) -> list[dict]:
        if self.unreachable:
            raise OllamaError("Can't reach Ollama")
        return self.models

    async def chat_stream(self, model: str, messages: list[dict]) -> AsyncIterator[ChatChunk]:
        self.calls.append({"model": model, "messages": messages})
        if self.unreachable:
            raise OllamaError("Can't reach Ollama")
        try:
            for i, chunk in enumerate(self.chunks):
                if self.fail_after is not None and i == self.fail_after:
                    raise OllamaError("model crashed")
                yield chunk
        finally:
            self.closed = True
