// Small UI preferences kept in this browser. Chats themselves live on the server.
const MODEL_KEY = "chatbot.model";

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
    // Storage can be unavailable (private mode); the choice just won't be remembered.
  }
}
