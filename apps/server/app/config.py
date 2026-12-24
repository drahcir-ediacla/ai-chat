from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict
from typing import Annotated


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Chatbot Server"
    debug: bool = False
    database_url: str = "postgresql+asyncpg://chatbot:chatbot@localhost:5433/chatbot"
    test_database_url: str = "postgresql+asyncpg://chatbot:chatbot@localhost:5433/chatbot_test"
    cors_origins: Annotated[list[str], NoDecode] = []

    ollama_url: str = "http://localhost:11434"
    # Used when neither the request nor the conversation names a model.
    default_model: str | None = None

    @field_validator("cors_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
