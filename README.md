# Chatbot

A learning project: a ChatGPT-style chatbot running open-weight models locally with [Ollama](https://ollama.com).

| App | Path | Stack | Status |
|---|---|---|---|
| Web UI | [`apps/web`](apps/web) | Next.js 16, React 19, Tailwind 4 | Chat UI; talks to the API server |
| API server | [`apps/server`](apps/server) | FastAPI, PostgreSQL, SQLAlchemy, Alembic | Stores chats in Postgres, streams replies from Ollama |

## Prerequisites

- [Ollama](https://ollama.com) with at least one chat model (`ollama pull gemma4:e4b`)
- Node.js 20+ for the web app
- Python 3.13 and Docker for the server

## Run

With Ollama running, start everything from the repo root:

```powershell
npm run dev
```

This starts Postgres in Docker (if it isn't already running), then runs the API server
(http://localhost:8000/docs) and the web UI (http://localhost:3000) in one terminal, with
output labelled `[api]` and `[web]`. Ctrl+C stops both. To run just one, use
`npm run dev:api` or `npm run dev:web`.

`dev:api` uses the Windows virtualenv path (`.venv\Scripts\python`). On macOS or Linux,
change it to `.venv/bin/python` in `package.json`.

### First-time setup

```powershell
npm install                          # repo root: installs concurrently
cd apps/web; npm install; cd ../..

cd apps/server                       # see apps/server/README.md for the venv and .env
docker compose up -d
.venv\Scripts\alembic upgrade head
cd ../..
```

Run `alembic upgrade head` again whenever you pull new migrations.

The web UI reads `NEXT_PUBLIC_API_URL`
(default `http://localhost:8000`), and the server must allow `http://localhost:3000` in
`CORS_ORIGINS` (it does in `.env.example`). Each app's README has the details.
