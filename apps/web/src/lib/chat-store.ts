import type { Conversation } from "./types";
import { loadConversations, saveConversations } from "./storage";

/**
 * A tiny external store for conversations, read with React's useSyncExternalStore.
 * On the server (and during hydration) it reports SERVER_SNAPSHOT, so the UI can
 * tell "not loaded yet" apart from "no conversations".
 */
export const SERVER_SNAPSHOT: Conversation[] = [];

let state: Conversation[] | null = null;
const listeners = new Set<() => void>();

function current(): Conversation[] {
  if (state === null) state = loadConversations();
  return state;
}

function emit() {
  for (const listener of listeners) listener();
}

export const chatStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    // Keep tabs in sync: another tab saved, so reload.
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key.startsWith("chatbot.conversations")) {
        state = loadConversations();
        emit();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  },

  getSnapshot: current,

  getServerSnapshot: () => SERVER_SNAPSHOT,

  get(id: string): Conversation | undefined {
    return current().find((c) => c.id === id);
  },

  /**
   * Apply a change. Pass persist=false for high-frequency updates (streaming tokens)
   * and call persist() once at the end.
   */
  update(fn: (conversations: Conversation[]) => Conversation[], persist = true) {
    state = fn(current());
    if (persist) saveConversations(state);
    emit();
  },

  persist() {
    saveConversations(current());
  },
};
