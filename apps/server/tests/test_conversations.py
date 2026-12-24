import uuid

API = "/api/v1/conversations"


async def test_create_and_get_conversation(client):
    response = await client.post(API, json={"title": "Hello", "model": "llama3.2"})
    assert response.status_code == 201
    created = response.json()
    assert created["title"] == "Hello"
    assert created["model"] == "llama3.2"

    response = await client.get(f"{API}/{created['id']}")
    assert response.status_code == 200
    assert response.json()["messages"] == []


async def test_create_conversation_uses_defaults(client):
    response = await client.post(API, json={})
    assert response.status_code == 201
    assert response.json()["title"] == "New conversation"
    assert response.json()["model"] is None


async def test_list_conversations_most_recent_activity_first(client):
    first = (await client.post(API, json={"title": "first"})).json()
    await client.post(API, json={"title": "second"})

    titles = [c["title"] for c in (await client.get(API)).json()]
    assert titles == ["second", "first"]

    # A new message in the older conversation moves it to the top
    await client.post(f"{API}/{first['id']}/messages", json={"content": "bump"})
    titles = [c["title"] for c in (await client.get(API)).json()]
    assert titles == ["first", "second"]


async def test_list_conversations_pagination(client):
    for i in range(3):
        await client.post(API, json={"title": f"c{i}"})
    response = await client.get(API, params={"limit": 2, "offset": 2})
    assert len(response.json()) == 1


async def test_update_conversation(client):
    conv = (await client.post(API, json={"title": "old"})).json()
    response = await client.patch(f"{API}/{conv['id']}", json={"title": "new"})
    assert response.status_code == 200
    assert response.json()["title"] == "new"


async def test_delete_conversation_removes_messages(client):
    conv = (await client.post(API, json={})).json()
    await client.post(f"{API}/{conv['id']}/messages", json={"content": "hi"})

    assert (await client.delete(f"{API}/{conv['id']}")).status_code == 204
    assert (await client.get(f"{API}/{conv['id']}")).status_code == 404
    assert (await client.get(f"{API}/{conv['id']}/messages")).status_code == 404


async def test_messages_are_stored_in_order(client):
    conv = (await client.post(API, json={})).json()
    url = f"{API}/{conv['id']}/messages"

    await client.post(url, json={"role": "system", "content": "You are helpful."})
    await client.post(url, json={"content": "Hi!"})
    await client.post(url, json={"role": "assistant", "content": "Hello!"})

    messages = (await client.get(url)).json()
    assert [(m["role"], m["content"]) for m in messages] == [
        ("system", "You are helpful."),
        ("user", "Hi!"),
        ("assistant", "Hello!"),
    ]


async def test_invalid_role_rejected(client):
    conv = (await client.post(API, json={})).json()
    response = await client.post(
        f"{API}/{conv['id']}/messages", json={"role": "robot", "content": "x"}
    )
    assert response.status_code == 422


async def test_empty_message_rejected(client):
    conv = (await client.post(API, json={})).json()
    response = await client.post(f"{API}/{conv['id']}/messages", json={"content": ""})
    assert response.status_code == 422


async def test_unknown_conversation_returns_404(client):
    missing = uuid.uuid4()
    assert (await client.get(f"{API}/{missing}")).status_code == 404
    assert (await client.patch(f"{API}/{missing}", json={"title": "x"})).status_code == 404
    assert (await client.delete(f"{API}/{missing}")).status_code == 404
    response = await client.post(f"{API}/{missing}/messages", json={"content": "x"})
    assert response.status_code == 404
