# Chatbot Web

A ChatGPT-style chat UI (Next.js 16, React 19, Tailwind 4) for open-weight models running locally in [Ollama](https://ollama.com).

## Run it

The UI needs the API server in `../server` (which talks to Ollama) to be running.

```powershell
npm install
npm run dev                  # http://localhost:3000
```

Set `NEXT_PUBLIC_API_URL` in `.env.local` if the API server isn't on `http://localhost:8000`
(see `.env.example`).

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
Browser ──► FastAPI server (apps/server) ──► Ollama
            /api/v1/conversations…           /api/chat (streamed)
            /api/v1/models                   /api/tags
```

The browser calls the API server directly; the server allows this origin through CORS. Chats are
stored in Postgres by the server, so they're the same in any browser. A reply streams back as
newline-delimited JSON, and the server saves it when it finishes, fails or is stopped. Pressing
Stop aborts the request, and the server then stops Ollama and keeps the partial reply.

- `src/lib/api.ts` is the typed API client: requests, snake_case to camelCase, and the event stream.
- `src/lib/chat-store.ts` caches what the server returned, so a reply keeps streaming if you
  switch chats.
- `src/components/chat-provider.tsx` holds the actions: send, stop, regenerate, rename and delete.
  Rename and delete update the screen first, then reload from the server if the request fails.

## Layout

```
src/
  app/
    layout.tsx            shell: provider, sidebar, main
    page.tsx              new chat
    c/[id]/page.tsx       an existing chat
  components/
    chat-provider.tsx     state and actions: chats, models, send, stop, regenerate
    chat-view.tsx         header, message list, empty state, scrolling
    message-item.tsx      one message: markdown, code blocks, thinking, actions
    composer.tsx          auto-growing prompt box (Enter sends, Shift+Enter for a new line)
    model-picker.tsx
    sidebar.tsx
  lib/                    API client, cache, types, preferences
```

> This project has `cacheComponents` on. Reading route params or calling navigation hooks must
> happen inside `<Suspense>`, which is why the `/c/[id]` page wraps its content.
