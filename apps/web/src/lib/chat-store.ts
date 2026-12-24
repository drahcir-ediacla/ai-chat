import type { Conversation, Message } from "./types";

/**
 * In-memory cache of what the server has told us, read with React's useSyncExternalStore.
 * Streaming updates go through here so they don't depend on component lifetimes
 * (navigating away mid-reply doesn't lose it).
 */
export interface ChatState {
  status: "loading" | "ready" | "error";
  error?: string;
  conversations: Conversation[];
  /** Ids the server said don't exist. */
  missing: ReadonlySet<string>;
}

const INITIAL: ChatState = { status: "loading", conversations: [], missing: new Set() };

let state: ChatState = INITIAL;
const listeners = new Set<() => void>();

export const chatStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getSnapshot: () => state,
  getServerSnapshot: () => INITIAL,

  get(id: string): Conversation | undefined {
    return state.conversations.find((c) => c.id === id);
  },

  set(patch: Partial<ChatState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  },

  updateConversations(fn: (conversations: Conversation[]) => Conversation[]) {
    chatStore.set({ conversations: fn(state.conversations) });
  },

  /** Adds or replaces a conversation, keeping already-loaded messages unless new ones are given. */
  upsert(conversation: Conversation) {
    chatStore.updateConversations((cs) => {
      const existing = cs.find((c) => c.id === conversation.id);
      if (!existing) return [conversation, ...cs];
      return cs.map((c) =>
        c.id === conversation.id ? { ...conversation, messages: conversation.messages ?? c.messages } : c,
      );
    });
  },

  patchConversation(id: string, fn: (c: Conversation) => Conversation) {
    chatStore.updateConversations((cs) => cs.map((c) => (c.id === id ? fn(c) : c)));
  },

  patchMessages(id: string, fn: (messages: Message[]) => Message[]) {
    chatStore.patchConversation(id, (c) => ({ ...c, messages: fn(c.messages ?? []) }));
  },

  remove(id: string) {
    chatStore.updateConversations((cs) => cs.filter((c) => c.id !== id));
  },

  markMissing(id: string) {
    chatStore.set({ missing: new Set([...state.missing, id]) });
  },
};
