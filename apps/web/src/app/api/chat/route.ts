import { OLLAMA_URL, ollamaUnavailable } from "@/lib/ollama";

interface ChatRequest {
  model: string;
  messages: { role: "system" | "user" | "assistant"; content: string }[];
}

/**
 * Streams a reply from Ollama's /api/chat. The response body is Ollama's own
 * newline-delimited JSON, passed through unchanged: one object per line with
 * `message.content` (and `message.thinking` for reasoning models), the last one
 * having `done: true`.
 */
export async function POST(request: Request) {
  let body: ChatRequest;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON" }, { status: 400 });
  }
  if (!body.model || !Array.isArray(body.messages) || body.messages.length === 0) {
    return Response.json({ error: "model and messages are required" }, { status: 400 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: body.model, messages: body.messages, stream: true }),
      // Stop generating in Ollama when the browser presses Stop or navigates away.
      signal: request.signal,
    });
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return ollamaUnavailable(err);
  }

  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text().catch(() => "");
    let message = `Ollama returned ${upstream.status}`;
    try {
      message = JSON.parse(text).error ?? message;
    } catch {
      if (text) message = text;
    }
    return Response.json({ error: message }, { status: 502 });
  }

  return new Response(upstream.body, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
