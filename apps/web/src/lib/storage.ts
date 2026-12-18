import type { Conversation } from "./types";

/**
 * Where conversations live. Today this is the browser's localStorage; replace this
 * module with calls to the FastAPI backend (/api/v1/conversations) when it's ready.
 */
const KEY = "chatbot.conversations.v1";
const MODEL_KEY = "chatbot.model";

export function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(conversations));
  } catch (err) {
    console.error("Could not save conversations", err);
  }
}

export function loadSelectedModel(): string | null {
  try {
    return localStorage.getItem(MODEL_KEY);
  } catch {
    return null;
  }
}

export function saveSelectedModel(model: string): void {
  try {
    localStorage.setItem(MODEL_KEY, model);
  } catch {
    // ignore
  }
}
