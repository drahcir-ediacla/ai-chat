"""Generating a reply: stream it from Ollama to the client, then store it.

The response body is newline-delimited JSON (one event per line):

    {"type": "start", "user_message": {...} | null, "assistant_message_id": "..."}
    {"type": "delta", "content": "...", "thinking": "..."}      (repeated; empty fields omitted)
    {"type": "done", "message": {...}}                            reply finished and saved
    {"type": "error", "error": "...", "message": {...}}           generation failed; partial reply saved

If the client disconnects (the user pressed Stop), whatever was generated is saved with
status "stopped" and the request to Ollama is closed so it stops generating.
"""

import json
import uuid
from collections.abc import AsyncIterator
from contextlib import aclosing
from typing import Any, Protocol

import anyio
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from app.models import Conversation, Message, MessageStatus, Role
from app.ollama import ChatChunk, OllamaError
from app.schemas import MessageRead


class ChatBackend(Protocol):
    def chat_stream(self, model: str, messages: list[dict]) -> AsyncIterator[ChatChunk]: ...


def history_for_model(messages: list[Message]) -> list[dict[str, str]]:
    """The conversation as Ollama expects it. Replies with no text (failed or stopped
    before any output) are left out."""
    return [{"role": m.role, "content": m.content} for m in messages if m.content.strip()]


def _line(event: dict[str, Any]) -> bytes:
    return (json.dumps(event, separators=(",", ":")) + "\n").encode()


def _message_json(message: Message | None) -> dict | None:
    return MessageRead.model_validate(message).model_dump(mode="json") if message else None


async def _save_reply(
    session_factory: async_sessionmaker[AsyncSession],
    *,
    message_id: uuid.UUID,
    conversation_id: uuid.UUID,
    model: str,
    content: str,
    thinking: str,
    status: MessageStatus,
    error: str | None = None,
) -> Message | None:
    async with session_factory() as session:
        message = Message(
            id=message_id,
            conversation_id=conversation_id,
            role=Role.ASSISTANT,
            content=content,
            thinking=thinking or None,
            model=model,
            status=status,
            error=error,
        )
        session.add(message)
        conversation = await session.get(Conversation, conversation_id)
        if conversation is None:
            return None  # deleted while the reply was being generated
        conversation.updated_at = func.now()
        try:
            await session.commit()
        except IntegrityError:
            return None  # deleted between the check and the commit
        await session.refresh(message)
        return message


async def stream_reply(
    *,
    session_factory: async_sessionmaker[AsyncSession],
    ollama: ChatBackend,
    conversation_id: uuid.UUID,
    model: str,
    history: list[dict[str, str]],
    user_message: Message | None,
) -> AsyncIterator[bytes]:
    message_id = uuid.uuid4()
    content: list[str] = []
    thinking: list[str] = []

    async def save(status: MessageStatus, error: str | None = None) -> Message | None:
        return await _save_reply(
            session_factory,
            message_id=message_id,
            conversation_id=conversation_id,
            model=model,
            content="".join(content),
            thinking="".join(thinking),
            status=status,
            error=error,
        )

    error: str | None = None
    try:
        yield _line(
            {
                "type": "start",
                "user_message": _message_json(user_message),
                "assistant_message_id": str(message_id),
            }
        )
        try:
            async with aclosing(ollama.chat_stream(model, history)) as chunks:
                async for chunk in chunks:
                    delta: dict[str, Any] = {"type": "delta"}
                    if chunk.content:
                        content.append(chunk.content)
                        delta["content"] = chunk.content
                    if chunk.thinking:
                        thinking.append(chunk.thinking)
                        delta["thinking"] = chunk.thinking
                    yield _line(delta)
        except OllamaError as exc:
            error = str(exc)
        except Exception as exc:  # anything unexpected (bad data from Ollama, a bug)
            error = f"Generation failed: {exc}"
    except BaseException:
        # The client went away (GeneratorExit or cancellation). Keep the partial reply.
        # Shielded so the save still runs while this task is being cancelled.
        with anyio.CancelScope(shield=True):
            await save(MessageStatus.STOPPED)
        raise

    if error is None:
        message = await save(MessageStatus.COMPLETE)
        yield _line({"type": "done", "message": _message_json(message)})
    else:
        message = await save(MessageStatus.ERROR, error)
        yield _line({"type": "error", "error": error, "message": _message_json(message)})


class NDJSONStreamingResponse(StreamingResponse):
    """A StreamingResponse that always closes its iterator.

    Starlette stops iterating when the client disconnects but leaves the generator
    suspended. Closing it here runs stream_reply's cleanup straight away, so the
    partial reply is saved and the request to Ollama is closed.
    """

    media_type = "application/x-ndjson"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            aclose = getattr(self.body_iterator, "aclose", None)
            if aclose is not None:
                with anyio.CancelScope(shield=True):
                    await aclose()
