// Server-only helpers for talking to Ollama. Used by the route handlers in app/api.
export const OLLAMA_URL = (process.env.OLLAMA_URL ?? "http://localhost:11434").replace(/\/$/, "");

export function ollamaUnavailable(err: unknown): Response {
  const detail = err instanceof Error ? err.message : String(err);
  return Response.json(
    {
      error: `Can't reach Ollama at ${OLLAMA_URL}. Start it with "ollama serve" and try again.`,
      detail,
    },
    { status: 502 },
  );
}
