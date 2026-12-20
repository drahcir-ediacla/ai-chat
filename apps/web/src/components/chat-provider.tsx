"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { api, ApiError, toMessage, type ReplyEvent } from "@/lib/api";
import { chatStore } from "@/lib/chat-store";
import { loadSelectedModel, saveSelectedModel } from "@/lib/preferences";
import type { Conversation, Message, ModelInfo } from "@/lib/types";

interface ChatContextValue {
  /** Most recently active first. */
  conversations: Conversation[];
  /** "loading" until the conversation list has been fetched from the server. */
  status: "loading" | "ready" | "error";
  error?: string;
  reload: () => void;
  /** Fetches a conversation's messages if they haven't been loaded yet. */
  openConversation: (id: string) => void;
  isMissing: (id: string) => boolean;

  models: ModelInfo[];
  modelsError: string | null;
  modelsLoading: boolean;
  refreshModels: () => void;
  model: string | null;
  setModel: (name: string) => void;

  /** Id of the conversation currently receiving a reply, if any. */
  streamingId: string | null;
  /** Sends a user message, creating a conversation when id is null. Resolves to its id. */
  sendMessage: (conversationId: string | null, text: string) => Promise<string | null>;
  stop: () => void;
  regenerate: (conversationId: string) => void;
  renameConversation: (id: string, title: string) => void;
  deleteConversation: (id: string) => void;

  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  mobileSidebarOpen: boolean;
  setMobileSidebarOpen: (v: boolean) => void;
}

const ChatContext = createContext<ChatContextValue | null>(null);

export function useChat(): ChatContextValue {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChat must be used inside <ChatProvider>");
  return ctx;
}

const noopSubscribe = () => () => {};

function titleFrom(text: string): string {
  const firstLine = text.trim().split("\n")[0].replace(/\s+/g, " ");
  return firstLine.length > 60 ? `${firstLine.slice(0, 57).trimEnd()}…` : firstLine || "New chat";
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong";
}

function placeholderReply(): Message {
  return {
    id: `pending-${crypto.randomUUID()}`,
    role: "assistant",
    content: "",
    status: "streaming",
    createdAt: new Date().toISOString(),
  };
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(chatStore.subscribe, chatStore.getSnapshot, chatStore.getServerSnapshot);
  const conversations = useMemo(
    () => [...state.conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [state.conversations],
  );

  // ----- loading -----
  const loadList = useCallback(() => {
    api
      .listConversations()
      .then((list) => {
        // Keep messages already loaded (and any reply that is streaming right now).
        const loaded = new Map(chatStore.getSnapshot().conversations.map((c) => [c.id, c.messages]));
        chatStore.set({
          status: "ready",
          error: undefined,
          conversations: list.map((c) => ({ ...c, messages: loaded.get(c.id) })),
        });
      })
      .catch((err) => chatStore.set({ status: "error", error: errorText(err) }));
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const opening = useRef(new Set<string>());
  const openConversation = useCallback((id: string) => {
    if (chatStore.get(id)?.messages || opening.current.has(id) || chatStore.getSnapshot().missing.has(id)) return;
    opening.current.add(id);
    api
      .getConversation(id)
      .then((c) => chatStore.upsert(c))
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 404 || err.status === 422)) chatStore.markMissing(id);
        else chatStore.set({ status: "error", error: errorText(err) });
      })
      .finally(() => opening.current.delete(id));
  }, []);

  const isMissing = useCallback((id: string) => state.missing.has(id), [state.missing]);

  // ----- models -----
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelsLoading, setModelsLoading] = useState(true);
  const savedModel = useSyncExternalStore(noopSubscribe, loadSelectedModel, () => null);
  const [chosenModel, setChosenModel] = useState<string | null>(null);

  // Only sets state from promise callbacks, so it's safe to call from an effect.
  const loadModels = useCallback(() => {
    api
      .listModels()
      .then((list) => {
        setModels(list);
        setModelsError(list.length ? null : 'No models installed. Run "ollama pull gemma4:e4b" to get one.');
      })
      .catch((err) => setModelsError(errorText(err)))
      .finally(() => setModelsLoading(false));
  }, []);

  const refreshModels = useCallback(() => {
    setModelsLoading(true);
    loadModels();
  }, [loadModels]);

  useEffect(() => {
    loadModels();
  }, [loadModels]);

  /** Retry after the server was unreachable: reload chats and models. */
  const reload = useCallback(() => {
    chatStore.set({ status: "loading", error: undefined });
    loadList();
    refreshModels();
  }, [loadList, refreshModels]);

  const preferred = chosenModel ?? savedModel;
  const model =
    preferred && (models.length === 0 || models.some((m) => m.name === preferred))
      ? preferred
      : (models[0]?.name ?? null);

  const setModel = useCallback((name: string) => {
    setChosenModel(name);
    saveSelectedModel(name);
  }, []);

  // ----- generation -----
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  /**
   * Shows a reply arriving. `pendingUserId` is the temporary id of the optimistic user
   * message (chat only), swapped for the stored one when the server confirms it.
   */
  const receive = useCallback(
    async (
      conversationId: string,
      start: (signal: AbortSignal) => AsyncGenerator<ReplyEvent>,
      pendingUserId: string | null,
    ) => {
      const reply = placeholderReply();
      let replyId = reply.id;
      chatStore.patchMessages(conversationId, (ms) => [...ms, reply]);

      const patchReply = (patch: Partial<Message> | ((m: Message) => Message)) =>
        chatStore.patchMessages(conversationId, (ms) =>
          ms.map((m) => (m.id !== replyId ? m : typeof patch === "function" ? patch(m) : { ...m, ...patch })),
        );

      const controller = new AbortController();
      abortRef.current = controller;
      setStreamingId(conversationId);

      try {
        for await (const event of start(controller.signal)) {
          if (event.type === "start") {
            if (event.user_message && pendingUserId) {
              const stored = toMessage(event.user_message);
              chatStore.patchMessages(conversationId, (ms) => ms.map((m) => (m.id === pendingUserId ? stored : m)));
            }
            patchReply({ id: event.assistant_message_id });
            replyId = event.assistant_message_id;
          } else if (event.type === "delta") {
            patchReply((m) => ({
              ...m,
              content: m.content + (event.content ?? ""),
              thinking: event.thinking ? (m.thinking ?? "") + event.thinking : m.thinking,
            }));
          } else if (event.message) {
            patchReply(toMessage(event.message));
          } else if (event.type === "error") {
            patchReply({ status: "error", error: event.error });
          } else {
            patchReply({ status: "complete" });
          }
        }
      } catch (err) {
        if (controller.signal.aborted) patchReply({ status: "stopped" });
        else patchReply({ status: "error", error: errorText(err) });
      } finally {
        abortRef.current = null;
        setStreamingId(null);
        chatStore.patchConversation(conversationId, (c) => ({ ...c, updatedAt: new Date().toISOString() }));
      }
    },
    [],
  );

  const sendMessage = useCallback(
    async (conversationId: string | null, text: string): Promise<string | null> => {
      const content = text.trim();
      if (!content || !model || abortRef.current) return null;

      let id = conversationId;
      if (!id) {
        try {
          const created = await api.createConversation({ title: titleFrom(content), model });
          chatStore.upsert(created);
          id = created.id;
        } catch (err) {
          chatStore.set({ status: "error", error: errorText(err) });
          return null;
        }
      }

      const pending: Message = {
        id: `pending-${crypto.randomUUID()}`,
        role: "user",
        content,
        status: "complete",
        createdAt: new Date().toISOString(),
      };
      const conversationIdFinal = id;
      chatStore.patchConversation(id, (c) => ({
        ...c,
        model,
        updatedAt: pending.createdAt,
        messages: [...(c.messages ?? []), pending],
      }));
      void receive(conversationIdFinal, (signal) => api.chat(conversationIdFinal, { content, model }, signal), pending.id);
      return id;
    },
    [model, receive],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const regenerate = useCallback(
    (conversationId: string) => {
      const messages = chatStore.get(conversationId)?.messages;
      if (!messages || !model || abortRef.current) return;
      const lastUser = messages.findLastIndex((m) => m.role === "user");
      if (lastUser < 0) return;
      chatStore.patchConversation(conversationId, (c) => ({ ...c, model, messages: messages.slice(0, lastUser + 1) }));
      void receive(conversationId, (signal) => api.regenerate(conversationId, { model }, signal), null);
    },
    [model, receive],
  );

  const renameConversation = useCallback(
    (id: string, title: string) => {
      const clean = title.trim().slice(0, 200);
      if (!clean) return;
      chatStore.patchConversation(id, (c) => ({ ...c, title: clean }));
      api.updateConversation(id, { title: clean }).catch(loadList);
    },
    [loadList],
  );

  const deleteConversation = useCallback(
    (id: string) => {
      if (streamingId === id) abortRef.current?.abort();
      chatStore.remove(id);
      api.deleteConversation(id).catch(loadList);
    },
    [streamingId, loadList],
  );

  // ----- layout -----
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const value: ChatContextValue = {
    conversations,
    status: state.status,
    error: state.error,
    reload,
    openConversation,
    isMissing,
    models,
    modelsError,
    modelsLoading,
    refreshModels,
    model,
    setModel,
    streamingId,
    sendMessage,
    stop,
    regenerate,
    renameConversation,
    deleteConversation,
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileSidebarOpen,
    setMobileSidebarOpen,
  };

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
