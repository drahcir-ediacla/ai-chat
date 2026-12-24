/**
 * Client for the FastAPI server in apps/server. The browser calls it directly
 * (the server allows this origin through CORS).
 */
import type { Conversation, Message, ModelInfo } from "./types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");
const BASE = `${API_URL}/api/v1`;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

// ----- wire formats (snake_case, as the server sends them) -----

interface MessageWire {
  id: string;
  role: Message["role"];
  content: string;
  model: string | null;
  thinking: string | null;
  status: "complete" | "stopped" | "error";
  error: string | null;
  created_at: string;
}

interface ConversationWire {
  id: string;
  title: string;
  model: string | null;
  created_at: string;
  updated_at: string;
  messages?: MessageWire[];
}

export function toMessage(m: MessageWire): Message {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    thinking: m.thinking ?? undefined,
    model: m.model ?? undefined,
    status: m.status,
    error: m.error ?? undefined,
    createdAt: m.created_at,
  };
}

function toConversation(c: ConversationWire): Conversation {
  return {
    id: c.id,
    title: c.title,
    model: c.model,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    messages: c.messages?.map(toMessage),
  };
}

// ----- requests -----

async function request(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch (err) {
    if (init?.signal?.aborted) throw err;
    throw new ApiError(`Can't reach the chat server at ${API_URL}. Is it running?`);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const detail = typeof body?.detail === "string" ? body.detail : `Request failed (${res.status})`;
    throw new ApiError(detail, res.status);
  }
  return res;
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json() as Promise<T>;
}

export const api = {
  async listConversations(): Promise<Conversation[]> {
    const list = await json<ConversationWire[]>("/conversations?limit=200");
    return list.map(toConversation);
  },

  async getConversation(id: string): Promise<Conversation> {
    return toConversation(await json<ConversationWire>(`/conversations/${id}`));
  },

  async createConversation(body: { title: string; model: string | null }): Promise<Conversation> {
    const c = await json<ConversationWire>("/conversations", { method: "POST", body: JSON.stringify(body) });
    return { ...toConversation(c), messages: [] };
  },

  async updateConversation(id: string, body: { title?: string; model?: string }): Promise<void> {
    await request(`/conversations/${id}`, { method: "PATCH", body: JSON.stringify(body) });
  },

  async deleteConversation(id: string): Promise<void> {
    await request(`/conversations/${id}`, { method: "DELETE" });
  },

  async listModels(): Promise<ModelInfo[]> {
    const data = await json<{ models: { name: string; parameter_size: string | null; capabilities: string[] }[] }>(
      "/models",
    );
    return data.models.map((m) => ({
      name: m.name,
      parameterSize: m.parameter_size ?? undefined,
      capabilities: m.capabilities,
    }));
  },

  /** Sends a message and streams the reply. See apps/server/app/chat.py for the events. */
  chat(id: string, body: { content: string; model: string }, signal: AbortSignal) {
    return streamEvents(`/conversations/${id}/chat`, body, signal);
  },

  regenerate(id: string, body: { model: string }, signal: AbortSignal) {
    return streamEvents(`/conversations/${id}/regenerate`, body, signal);
  },
};

// ----- streaming -----

export type ReplyEvent =
  | { type: "start"; user_message: MessageWire | null; assistant_message_id: string }
  | { type: "delta"; content?: string; thinking?: string }
  | { type: "done"; message: MessageWire | null }
  | { type: "error"; error: string; message: MessageWire | null };

async function* streamEvents(path: string, body: unknown, signal: AbortSignal): AsyncGenerator<ReplyEvent> {
  const res = await request(path, { method: "POST", body: JSON.stringify(body), signal });
  if (!res.body) throw new ApiError("The server sent an empty response");

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) yield JSON.parse(line) as ReplyEvent;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
