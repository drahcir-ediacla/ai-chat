# Chatbot Server

FastAPI + PostgreSQL backend for the chatbot. It stores conversations and messages, and generates
replies with a local [Ollama](https://ollama.com) model, streaming them to the web UI in `../web`.

## Stack

- **FastAPI** (async) served by Uvicorn
- **PostgreSQL 17** (Docker) accessed via **SQLAlchemy 2 (async) + asyncpg**
- **Alembic** for schema migrations
- **pytest + httpx** for tests against a real test database

## Quick start

```powershell
docker compose up -d                       # Postgres on localhost:5433 (creates chatbot + chatbot_test DBs)
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
copy .env.example .env                     # if you don't have a .env yet
alembic upgrade head                       # create tables
fastapi dev app/main.py                    # http://localhost:8000  (auto-reload)
```

Interactive API docs: http://localhost:8000/docs

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness + DB connectivity check |
| POST | `/api/v1/conversations` | Create a conversation (`title`, optional `model`) |
| GET | `/api/v1/conversations?limit=&offset=` | List, most recently active first |
| GET | `/api/v1/conversations/{id}` | Conversation with all messages |
| PATCH | `/api/v1/conversations/{id}` | Rename / change model |
| DELETE | `/api/v1/conversations/{id}` | Delete (messages cascade) |
| GET | `/api/v1/conversations/{id}/messages` | Messages in order |
| POST | `/api/v1/conversations/{id}/messages` | Store a message without a reply (`role`: system/user/assistant, `content`) |
| POST | `/api/v1/conversations/{id}/chat` | Store a user message and **stream the reply** (`content`, optional `model`) |
| POST | `/api/v1/conversations/{id}/regenerate` | Replace the reply to the latest user message (optional `model`) |
| GET | `/api/v1/models` | Chat models installed in Ollama |

## Project layout

```
app/
  main.py            app factory, CORS, routers
  config.py          settings from environment / .env
  database.py        async engine, session dependency, Base
  models.py          Conversation, Message
  schemas.py         request/response models
  chat.py            streams a reply from Ollama and saves it
  ollama.py          Ollama API client
  api/health.py
  api/conversations.py
  api/models.py
  api/deps.py        shared dependencies (the Ollama client)
alembic/             migrations
tests/               API tests (use TEST_DATABASE_URL, tables recreated per run)
```

## Common tasks

```powershell
pytest                                              # run tests (DB container must be running)
alembic revision --autogenerate -m "describe change"  # after editing app/models.py
alembic upgrade head
docker compose down                                 # stop DB (data kept in the pgdata volume)
docker compose down -v                              # stop DB and delete its data
```

## Using your local PostgreSQL instead of Docker

Create a database and user, then set `DATABASE_URL` (and `TEST_DATABASE_URL`) in `.env`, e.g.
`postgresql+asyncpg://user:password@localhost:5432/chatbot`.

## How replies work

`/chat` and `/regenerate` respond with newline-delimited JSON (`application/x-ndjson`), one event per line:

```
{"type":"start","user_message":{...},"assistant_message_id":"..."}
{"type":"delta","content":"Hel"}                 (repeated; reasoning models also send "thinking")
{"type":"done","message":{...}}                  or {"type":"error","error":"...","message":{...}}
```

The reply is saved when it ends, with a `status`:

- `complete`: it finished normally.
- `error`: Ollama failed. What arrived so far is kept and `error` says why.
- `stopped`: the client disconnected (the user pressed Stop). The partial reply is kept, and the
  request to Ollama is closed so it stops generating.

Messages also record the `model` that wrote them and its `thinking`. Replies with no text are left
out of the history sent to the model. The code is in `app/chat.py` (streaming and saving) and
`app/ollama.py` (the Ollama client). Settings: `OLLAMA_URL`, and optionally `DEFAULT_MODEL` for
requests that don't name one.

> If `fastapi dev` exits straight away without printing anything (for example when it isn't run from
> a terminal), run `python -m uvicorn app.main:app --reload --port 8000` instead.
