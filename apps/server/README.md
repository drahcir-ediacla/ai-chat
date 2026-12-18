# Chatbot Server

FastAPI + PostgreSQL backend for an experimental chatbot. It stores conversations and messages.
LLM integration (Ollama) is not wired in yet.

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
| POST | `/api/v1/conversations/{id}/messages` | Store a message (`role`: system/user/assistant, `content`) |

## Project layout

```
app/
  main.py            app factory, CORS, routers
  config.py          settings from environment / .env
  database.py        async engine, session dependency, Base
  models.py          Conversation, Message
  schemas.py         request/response models
  api/health.py
  api/conversations.py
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

## Next step: Ollama

`POST /api/v1/conversations/{id}/messages` is where a reply will be generated: load the conversation
history, send it to Ollama's `/api/chat` with the conversation's `model`, and store the assistant reply
(optionally streaming it back). The `model` column on conversations is already there for this.
