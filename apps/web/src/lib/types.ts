// Shapes mirror the FastAPI backend (apps/server/app/schemas.py) so the storage
// layer can later be swapped from localStorage to the API without touching the UI.

export type Role = "system" | "user" | "assistant";

export interface Message {
  id: string;
  role: Role;
  content: string;
  /** Reasoning text streamed by models that "think" before answering. */
  thinking?: string;
  /** Set when generation failed; shown in place of (or after) the content. */
  error?: string;
  /** The user pressed Stop before the reply finished. */
  stopped?: boolean;
  createdAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  model: string | null;
  messages: Message[];
  createdAt: string;
  updatedAt: string;
}

export interface ModelInfo {
  name: string;
  parameterSize?: string;
  capabilities: string[];
}
