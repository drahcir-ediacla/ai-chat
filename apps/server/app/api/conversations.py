import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import selectinload

from app.api.deps import get_ollama
from app.chat import NDJSONStreamingResponse, history_for_model, stream_reply
from app.config import Settings, get_settings
from app.database import get_session, get_session_factory
from app.models import Conversation, Message, Role
from app.ollama import OllamaClient
from app.schemas import (
    ChatRequest,
    ConversationCreate,
    ConversationDetail,
    ConversationRead,
    ConversationUpdate,
    MessageCreate,
    MessageRead,
    RegenerateRequest,
)

router = APIRouter(prefix="/conversations", tags=["conversations"])


async def _get_conversation(session: AsyncSession, conversation_id: uuid.UUID) -> Conversation:
    conversation = await session.get(Conversation, conversation_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conversation


@router.post("", response_model=ConversationRead, status_code=status.HTTP_201_CREATED)
async def create_conversation(
    payload: ConversationCreate, session: AsyncSession = Depends(get_session)
) -> Conversation:
    conversation = Conversation(**payload.model_dump())
    session.add(conversation)
    await session.commit()
    await session.refresh(conversation)
    return conversation


@router.get("", response_model=list[ConversationRead])
async def list_conversations(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_session),
) -> list[Conversation]:
    result = await session.scalars(
        select(Conversation).order_by(Conversation.updated_at.desc()).limit(limit).offset(offset)
    )
    return list(result)


@router.get("/{conversation_id}", response_model=ConversationDetail)
async def get_conversation(
    conversation_id: uuid.UUID, session: AsyncSession = Depends(get_session)
) -> Conversation:
    conversation = await session.scalar(
        select(Conversation)
        .where(Conversation.id == conversation_id)
        .options(selectinload(Conversation.messages))
    )
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conversation


@router.patch("/{conversation_id}", response_model=ConversationRead)
async def update_conversation(
    conversation_id: uuid.UUID,
    payload: ConversationUpdate,
    session: AsyncSession = Depends(get_session),
) -> Conversation:
    conversation = await _get_conversation(session, conversation_id)
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(conversation, field, value)
    await session.commit()
    await session.refresh(conversation)
    return conversation


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: uuid.UUID, session: AsyncSession = Depends(get_session)
) -> Response:
    conversation = await _get_conversation(session, conversation_id)
    await session.delete(conversation)
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{conversation_id}/messages", response_model=list[MessageRead])
async def list_messages(
    conversation_id: uuid.UUID, session: AsyncSession = Depends(get_session)
) -> list[Message]:
    await _get_conversation(session, conversation_id)
    result = await session.scalars(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at)
    )
    return list(result)


@router.post(
    "/{conversation_id}/messages",
    response_model=MessageRead,
    status_code=status.HTTP_201_CREATED,
)
async def add_message(
    conversation_id: uuid.UUID,
    payload: MessageCreate,
    session: AsyncSession = Depends(get_session),
) -> Message:
    """Store a message without generating a reply. Use /chat to get a reply."""
    conversation = await _get_conversation(session, conversation_id)
    message = Message(conversation_id=conversation.id, role=payload.role, content=payload.content)
    session.add(message)
    conversation.updated_at = func.now()  # keeps the conversation list sorted by recent activity
    await session.commit()
    await session.refresh(message)
    return message


async def _load_messages(session: AsyncSession, conversation_id: uuid.UUID) -> list[Message]:
    result = await session.scalars(
        select(Message)
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.created_at)
    )
    return list(result)


def _pick_model(requested: str | None, conversation: Conversation, settings: Settings) -> str:
    model = requested or conversation.model or settings.default_model
    if not model:
        raise HTTPException(
            status_code=400,
            detail="No model chosen. Pass `model`, set it on the conversation, or set DEFAULT_MODEL.",
        )
    return model


@router.post(
    "/{conversation_id}/chat",
    response_class=NDJSONStreamingResponse,
    responses={200: {"content": {"application/x-ndjson": {}}, "description": "Reply events"}},
)
async def chat(
    conversation_id: uuid.UUID,
    payload: ChatRequest,
    session: AsyncSession = Depends(get_session),
    session_factory: async_sessionmaker[AsyncSession] = Depends(get_session_factory),
    ollama: OllamaClient = Depends(get_ollama),
    settings: Settings = Depends(get_settings),
) -> NDJSONStreamingResponse:
    """Store a user message and stream the model's reply (see app/chat.py for the events)."""
    conversation = await _get_conversation(session, conversation_id)
    model = _pick_model(payload.model, conversation, settings)

    user_message = Message(conversation_id=conversation.id, role=Role.USER, content=payload.content)
    session.add(user_message)
    conversation.model = model
    conversation.updated_at = func.now()
    await session.commit()
    await session.refresh(user_message)

    history = history_for_model(await _load_messages(session, conversation.id))
    return NDJSONStreamingResponse(
        stream_reply(
            session_factory=session_factory,
            ollama=ollama,
            conversation_id=conversation.id,
            model=model,
            history=history,
            user_message=user_message,
        )
    )


@router.post(
    "/{conversation_id}/regenerate",
    response_class=NDJSONStreamingResponse,
    responses={200: {"content": {"application/x-ndjson": {}}, "description": "Reply events"}},
)
async def regenerate(
    conversation_id: uuid.UUID,
    payload: RegenerateRequest,
    session: AsyncSession = Depends(get_session),
    session_factory: async_sessionmaker[AsyncSession] = Depends(get_session_factory),
    ollama: OllamaClient = Depends(get_ollama),
    settings: Settings = Depends(get_settings),
) -> NDJSONStreamingResponse:
    """Replace the reply to the latest user message with a new one."""
    conversation = await _get_conversation(session, conversation_id)
    model = _pick_model(payload.model, conversation, settings)

    messages = await _load_messages(session, conversation.id)
    last_user = next((i for i in range(len(messages) - 1, -1, -1) if messages[i].role == Role.USER), None)
    if last_user is None:
        raise HTTPException(status_code=400, detail="There is no user message to reply to.")

    for message in messages[last_user + 1 :]:
        await session.delete(message)
    conversation.model = model
    await session.commit()

    return NDJSONStreamingResponse(
        stream_reply(
            session_factory=session_factory,
            ollama=ollama,
            conversation_id=conversation.id,
            model=model,
            history=history_for_model(messages[: last_user + 1]),
            user_message=None,
        )
    )
