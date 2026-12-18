import { OLLAMA_URL, ollamaUnavailable } from "@/lib/ollama";
import type { ModelInfo } from "@/lib/types";

interface OllamaTag {
  name: string;
  details?: { parameter_size?: string };
  capabilities?: string[];
}

/** Lists the models installed in the local Ollama. */
export async function GET() {
  let res: Response;
  try {
    res = await fetch(`${OLLAMA_URL}/api/tags`, { cache: "no-store" });
  } catch (err) {
    return ollamaUnavailable(err);
  }
  if (!res.ok) {
    return Response.json({ error: `Ollama returned ${res.status}` }, { status: 502 });
  }

  const data = (await res.json()) as { models?: OllamaTag[] };
  const models: ModelInfo[] = (data.models ?? [])
    .map((m) => ({
      name: m.name,
      parameterSize: m.details?.parameter_size,
      capabilities: m.capabilities ?? [],
    }))
    // Embedding-only models can't chat.
    .filter((m) => m.capabilities.length === 0 || m.capabilities.includes("completion"))
    .sort((a, b) => a.name.localeCompare(b.name));

  return Response.json({ models });
}
