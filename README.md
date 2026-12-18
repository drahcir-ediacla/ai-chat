# Chatbot

A learning project: a ChatGPT-style chatbot running open-weight models locally with [Ollama](https://ollama.com).

| App | Path | Stack | Status |
|---|---|---|---|
| Web UI | [`apps/web`](apps/web) | Next.js 16, React 19, Tailwind 4 | Working: streams replies from Ollama, saves chats in the browser |
| API server | [`apps/server`](apps/server) | FastAPI, PostgreSQL, SQLAlchemy, Alembic | Stores conversations and messages; Ollama not wired in yet |

## Prerequisites

- [Ollama](https://ollama.com) with at least one chat model (`ollama pull gemma4:e4b`)
- Node.js 20+ for the web app
- Python 3.13 and Docker for the server

## Run

```powershell
# Web UI: http://localhost:3000
cd apps/web
npm install
npm run dev

# API server: http://localhost:8000/docs
cd apps/server
docker compose up -d
.venv\Scripts\activate
alembic upgrade head
fastapi dev app/main.py
```

Each app's README has the details.

## Next

Connect the web UI to the API server: generate and stream replies in the server, store chats in
Postgres, and point the UI's storage module (`apps/web/src/lib/storage.ts`) at the API.
