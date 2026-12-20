import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models import MessageStatus, Role


class ConversationCreate(BaseModel):
    title: str = Field(default="New conversation", min_length=1, max_length=200)
    model: str | None = Field(default=None, max_length=100)


class ConversationUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    model: str | None = Field(default=None, max_length=100)


class MessageCreate(BaseModel):
    role: Role = Role.USER
    content: str = Field(min_length=1)


class MessageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    conversation_id: uuid.UUID
    role: Role
    content: str
    model: str | None = None
    thinking: str | None = None
    status: MessageStatus = MessageStatus.COMPLETE
    error: str | None = None
    created_at: datetime


class ConversationRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    model: str | None
    created_at: datetime
    updated_at: datetime


class ConversationDetail(ConversationRead):
    messages: list[MessageRead]


class ChatRequest(BaseModel):
    """Send a user message and stream the reply."""

    content: str = Field(min_length=1)
    # Overrides (and replaces) the conversation's model.
    model: str | None = Field(default=None, max_length=100)


class RegenerateRequest(BaseModel):
    model: str | None = Field(default=None, max_length=100)


class ModelInfo(BaseModel):
    name: str
    parameter_size: str | None = None
    capabilities: list[str] = []


class ModelList(BaseModel):
    models: list[ModelInfo]
