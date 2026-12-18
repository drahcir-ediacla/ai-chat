# Chatbot Web

A ChatGPT-style chat UI (Next.js 16, React 19, Tailwind 4) for open-weight models running locally in [Ollama](https://ollama.com).

## Run it

```powershell
ollama serve                 # if Ollama isn't already running (default http://localhost:11434)
ollama pull gemma4:e4b       # or any chat model
npm install
npm run dev                  # http://localhost:3000
```

Set `OLLAMA_URL` in `.env.local` if Ollama runs somewhere else (see `.env.example`).

## What it does

- Sidebar of chats grouped by date, with rename and delete, plus a slide-out drawer on mobile
- Model picker that lists the models installed in Ollama
- Replies stream in token by token, with a Stop button
- Markdown, tables, highlighted code blocks with Copy, and LaTeX math
- A collapsible "Thought process" for reasoning models
- Copy and Regenerate on replies
- Light and dark themes that follow the system setting

## How it works

```
Browser ──► /api/models ──► Ollama GET  /api/tags
        ──► /api/chat   ──► Ollama POST /api/chat (stream: true)
            ◄── newline-delimited JSON, passed straight through
```

The browser never talks to Ollama directly. The two route handlers in `src/app/api/` proxy to it,
which keeps Ollama off the public network and avoids CORS. Pressing Stop aborts the fetch, and the
abort is forwarded so Ollama stops generating too.

**Chats are stored in the browser's localStorage for now.** All storage goes through
`src/lib/storage.ts` and `src/lib/chat-store.ts`, and the types in `src/lib/types.ts` mirror the
FastAPI backend in `../server`. To switch to the backend later, replace that storage module with
calls to `/api/v1/conversations`, and move reply generation into the backend's
`POST /conversations/{id}/messages` endpoint.

## Layout

```
src/
  app/
    layout.tsx            shell: provider, sidebar, main
    page.tsx              new chat
    c/[id]/page.tsx       an existing chat
    api/chat/route.ts     streams a reply from Ollama
    api/models/route.ts   lists installed models
  components/
    chat-provider.tsx     state: chats, models, sending, streaming, stop and regenerate
    chat-view.tsx         header, message list, empty state, scrolling
    message-item.tsx      one message: markdown, code blocks, thinking, actions
    composer.tsx          auto-growing prompt box (Enter sends, Shift+Enter for a new line)
    model-picker.tsx
    sidebar.tsx
  lib/                    types, storage, server-side Ollama config
```

> This project has `cacheComponents` on. Reading route params or calling navigation hooks must
> happen inside `<Suspense>`, which is why the `/c/[id]` page wraps its content.
