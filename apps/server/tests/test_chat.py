import json

import pytest
from sqlalchemy import select

from app.api.deps import get_ollama
from app.chat import stream_reply
from app.config import Settings, get_settings
from app.main import app
from app.models import Conversation, Message
from app.ollama import ChatChunk
from tests.fake_ollama import FakeOllama

API = "/api/v1/conversations"


def use_ollama(fake: FakeOllama) -> FakeOllama:
    app.dependency_overrides[get_ollama] = lambda: fake
    return fake


def events(response) -> list[dict]:
    assert response.headers["content-type"].startswith("application/x-ndjson")
    return [json.loads(line) for line in response.text.splitlines() if line.strip()]


async def new_conversation(client, model: str | None = "test-model") -> dict:
    return (await client.post(API, json={"title": "t", "model": model})).json()


# ----- chat -----


async def test_chat_streams_reply_and_saves_both_messages(client):
    fake = use_ollama(
        FakeOllama(
            [
                ChatChunk(thinking="Greet them."),
                ChatChunk(content="Hello"),
                ChatChunk(content=" there"),
            ]
        )
    )
    conv = await new_conversation(client)

    response = await client.post(f"{API}/{conv['id']}/chat", json={"content": "Hi!"})
    assert response.status_code == 200
    evs = events(response)

    assert evs[0]["type"] == "start"
    assert evs[0]["user_message"]["content"] == "Hi!"
    assert "".join(e.get("content", "") for e in evs if e["type"] == "delta") == "Hello there"
    assert "".join(e.get("thinking", "") for e in evs if e["type"] == "delta") == "Greet them."

    done = evs[-1]
    assert done["type"] == "done"
    assert done["message"]["id"] == evs[0]["assistant_message_id"]
    assert done["message"]["content"] == "Hello there"
    assert done["message"]["thinking"] == "Greet them."
    assert done["message"]["status"] == "complete"
    assert done["message"]["model"] == "test-model"

    stored = (await client.get(f"{API}/{conv['id']}")).json()["messages"]
    assert [(m["role"], m["content"]) for m in stored] == [("user", "Hi!"), ("assistant", "Hello there")]
    assert fake.calls == [{"model": "test-model", "messages": [{"role": "user", "content": "Hi!"}]}]


async def test_chat_sends_history_and_skips_empty_replies(client):
    fake = use_ollama(FakeOllama())
    conv = await new_conversation(client)
    url = f"{API}/{conv['id']}/messages"
    await client.post(url, json={"role": "system", "content": "Be brief."})
    await client.post(url, json={"content": "First"})
    await client.post(url, json={"role": "assistant", "content": "Reply one"})

    await client.post(f"{API}/{conv['id']}/chat", json={"content": "Second"})

    assert fake.calls[0]["messages"] == [
        {"role": "system", "content": "Be brief."},
        {"role": "user", "content": "First"},
        {"role": "assistant", "content": "Reply one"},
        {"role": "user", "content": "Second"},
    ]


async def test_chat_uses_requested_model_and_remembers_it(client):
    fake = use_ollama(FakeOllama())
    conv = await new_conversation(client, model="old-model")

    await client.post(f"{API}/{conv['id']}/chat", json={"content": "Hi", "model": "new-model"})

    assert fake.calls[0]["model"] == "new-model"
    assert (await client.get(f"{API}/{conv['id']}")).json()["model"] == "new-model"


async def test_chat_falls_back_to_default_model(client):
    fake = use_ollama(FakeOllama())
    app.dependency_overrides[get_settings] = lambda: Settings(default_model="fallback")
    conv = await new_conversation(client, model=None)

    response = await client.post(f"{API}/{conv['id']}/chat", json={"content": "Hi"})

    assert response.status_code == 200
    assert fake.calls[0]["model"] == "fallback"


async def test_chat_without_any_model_is_rejected(client):
    use_ollama(FakeOllama())
    app.dependency_overrides[get_settings] = lambda: Settings(default_model=None)
    conv = await new_conversation(client, model=None)

    response = await client.post(f"{API}/{conv['id']}/chat", json={"content": "Hi"})

    assert response.status_code == 400
    # Nothing is stored when the request is rejected
    assert (await client.get(f"{API}/{conv['id']}")).json()["messages"] == []


async def test_chat_validation_and_missing_conversation(client):
    use_ollama(FakeOllama())
    conv = await new_conversation(client)
    assert (await client.post(f"{API}/{conv['id']}/chat", json={"content": ""})).status_code == 422
    missing = "00000000-0000-0000-0000-000000000000"
    assert (await client.post(f"{API}/{missing}/chat", json={"content": "x"})).status_code == 404


async def test_ollama_failure_mid_reply_saves_partial_reply_as_error(client):
    use_ollama(FakeOllama([ChatChunk(content="Half"), ChatChunk(content=" more")], fail_after=1))
    conv = await new_conversation(client)

    evs = events(await client.post(f"{API}/{conv['id']}/chat", json={"content": "Hi"}))

    final = evs[-1]
    assert final["type"] == "error"
    assert final["error"] == "model crashed"
    assert final["message"]["status"] == "error"
    assert final["message"]["content"] == "Half"
    stored = (await client.get(f"{API}/{conv['id']}")).json()["messages"]
    assert stored[-1]["status"] == "error"


async def test_failed_empty_reply_is_left_out_of_history(client):
    conv = await new_conversation(client)
    use_ollama(FakeOllama(unreachable=True))
    await client.post(f"{API}/{conv['id']}/chat", json={"content": "First"})

    fake = use_ollama(FakeOllama())
    await client.post(f"{API}/{conv['id']}/chat", json={"content": "Again"})

    assert fake.calls[0]["messages"] == [
        {"role": "user", "content": "First"},
        {"role": "user", "content": "Again"},
    ]


# ----- regenerate -----


async def test_regenerate_replaces_the_last_reply(client):
    use_ollama(FakeOllama([ChatChunk(content="First answer")]))
    conv = await new_conversation(client)
    await client.post(f"{API}/{conv['id']}/chat", json={"content": "Question"})

    fake = use_ollama(FakeOllama([ChatChunk(content="Second answer")]))
    evs = events(await client.post(f"{API}/{conv['id']}/regenerate", json={}))

    assert evs[0]["type"] == "start"
    assert evs[0]["user_message"] is None
    assert evs[-1]["message"]["content"] == "Second answer"
    assert fake.calls[0]["messages"] == [{"role": "user", "content": "Question"}]
    stored = (await client.get(f"{API}/{conv['id']}")).json()["messages"]
    assert [m["content"] for m in stored] == ["Question", "Second answer"]


async def test_regenerate_needs_a_user_message(client):
    use_ollama(FakeOllama())
    conv = await new_conversation(client)
    assert (await client.post(f"{API}/{conv['id']}/regenerate", json={})).status_code == 400


# ----- stopping -----


async def test_stopping_saves_the_partial_reply(session_factory):
    """Closing the stream early (the browser pressed Stop) keeps what was generated so far."""
    async with session_factory() as session:
        conv = Conversation(title="t", model="m")
        session.add(conv)
        await session.commit()

    fake = FakeOllama([ChatChunk(content="Partial"), ChatChunk(content=" never sent")])
    stream = stream_reply(
        session_factory=session_factory,
        ollama=fake,
        conversation_id=conv.id,
        model="m",
        history=[{"role": "user", "content": "Hi"}],
        user_message=None,
    )
    assert json.loads(await anext(stream))["type"] == "start"
    assert json.loads(await anext(stream))["content"] == "Partial"
    await stream.aclose()

    assert fake.closed  # the request to Ollama was closed too
    async with session_factory() as session:
        [reply] = (await session.scalars(select(Message).where(Message.conversation_id == conv.id))).all()
        assert (reply.role, reply.content, reply.status) == ("assistant", "Partial", "stopped")


# ----- models -----


async def test_models_lists_installed_models(client):
    use_ollama(FakeOllama(models=[{"name": "gemma", "parameter_size": "7B", "capabilities": ["completion"]}]))
    response = await client.get("/api/v1/models")
    assert response.status_code == 200
    assert response.json() == {
        "models": [{"name": "gemma", "parameter_size": "7B", "capabilities": ["completion"]}]
    }


async def test_models_reports_ollama_down(client):
    use_ollama(FakeOllama(unreachable=True))
    response = await client.get("/api/v1/models")
    assert response.status_code == 502
    assert "Ollama" in response.json()["detail"]


@pytest.fixture(autouse=True)
def _clear_overrides():
    yield
    app.dependency_overrides.pop(get_ollama, None)
    app.dependency_overrides.pop(get_settings, None)
