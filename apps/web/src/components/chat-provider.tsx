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
import { chatStore, SERVER_SNAPSHOT } from "@/lib/chat-store";
import { loadSelectedModel, saveSelectedModel } from "@/lib/storage";
import type { Conversation, Message, ModelInfo } from "@/lib/types";

interface ChatContextValue {
  /** Most recently active first. */
  conversations: Conversation[];
  /** False until conversations have been read from storage. */
  ready: boolean;

  models: ModelInfo[];
  modelsError: string | null;
  modelsLoading: boolean;
  refreshModels: () => void;
  model: string | null;
  setModel: (name: string) => void;

  /** Id of the conversation currently receiving a reply, if any. */
  streamingId: string | null;
  /** Sends a user message (creating a conversation when id is null) and returns its id. */
  sendMessage: (conversationId: string | null, text: string) => string | null;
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

function patchMessage(conversationId: string, messageId: string, patch: Partial<Message>) {
  chatStore.update(
    (cs) =>
      cs.map((c) =>
        c.id !== conversationId
          ? c
          : { ...c, messages: c.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m)) },
      ),
    false,
  );
}

export function ChatProvider({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(
    chatStore.subscribe,
    chatStore.getSnapshot,
    chatStore.getServerSnapshot,
  );
  const ready = snapshot !== SERVER_SNAPSHOT;
  const conversations = useMemo(
    () => [...snapshot].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [snapshot],
  );

  // ----- models -----
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelsLoading, setModelsLoading] = useState(true);
  const savedModel = useSyncExternalStore(noopSubscribe, loadSelectedModel, () => null);
  const [chosenModel, setChosenModel] = useState<string | null>(null);

  // Only sets state from promise callbacks, so it's safe to call from an effect.
  const loadModels = useCallback(() => {
    fetch("/api/models")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
        setModels(data.models);
        setModelsError(data.models.length ? null : 'No models installed. Run "ollama pull gemma3" to get one.');
      })
      .catch((err: Error) => setModelsError(err.message))
      .finally(() => setModelsLoading(false));
  }, []);

  const refreshModels = useCallback(() => {
    setModelsLoading(true);
    loadModels();
  }, [loadModels]);

  useEffect(() => {
    loadModels();
  }, [loadModels]);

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

  const generate = useCallback(async (conversationId: string, modelName: string) => {
    const conversation = chatStore.get(conversationId);
    if (!conversation) return;

    // Failed replies with no text are left out of the history sent to the model.
    const history = conversation.messages
      .filter((m) => m.content.trim() !== "")
      .map(({ role, content }) => ({ role, content }));

    const assistant: Message = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
      createdAt: new Date().toISOString(),
    };
    chatStore.update((cs) =>
      cs.map((c) => (c.id === conversationId ? { ...c, messages: [...c.messages, assistant] } : c)),
    );

    const controller = new AbortController();
    abortRef.current = controller;
    setStreamingId(conversationId);

    let content = "";
    let thinking = "";
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: modelName, messages: history }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? `Request failed (${res.status})`);
      }

      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        let newline: number;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          if (!line) continue;
          const chunk = JSON.parse(line);
          if (chunk.error) throw new Error(chunk.error);
          content += chunk.message?.content ?? "";
          thinking += chunk.message?.thinking ?? "";
        }
        patchMessage(conversationId, assistant.id, { content, thinking: thinking || undefined });
      }
    } catch (err) {
      if (controller.signal.aborted) {
        patchMessage(conversationId, assistant.id, { stopped: true });
      } else {
        patchMessage(conversationId, assistant.id, {
          content,
          error: err instanceof Error ? err.message : "Something went wrong",
        });
      }
    } finally {
      abortRef.current = null;
      setStreamingId(null);
      chatStore.update(
        (cs) =>
          cs.map((c) => (c.id === conversationId ? { ...c, updatedAt: new Date().toISOString() } : c)),
      );
    }
  }, []);

  const sendMessage = useCallback(
    (conversationId: string | null, text: string): string | null => {
      const trimmed = text.trim();
      if (!trimmed || !model || abortRef.current) return null;

      const now = new Date().toISOString();
      const userMessage: Message = { id: crypto.randomUUID(), role: "user", content: trimmed, createdAt: now };
      let id = conversationId;

      if (id && chatStore.get(id)) {
        chatStore.update((cs) =>
          cs.map((c) =>
            c.id === id ? { ...c, model, updatedAt: now, messages: [...c.messages, userMessage] } : c,
          ),
        );
      } else {
        id = crypto.randomUUID();
        const conversation: Conversation = {
          id,
          title: titleFrom(trimmed),
          model,
          messages: [userMessage],
          createdAt: now,
          updatedAt: now,
        };
        chatStore.update((cs) => [conversation, ...cs]);
      }

      void generate(id, model);
      return id;
    },
    [model, generate],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const regenerate = useCallback(
    (conversationId: string) => {
      const conversation = chatStore.get(conversationId);
      if (!conversation || !model || abortRef.current) return;
      const lastUser = conversation.messages.findLastIndex((m) => m.role === "user");
      if (lastUser < 0) return;
      chatStore.update((cs) =>
        cs.map((c) =>
          c.id === conversationId ? { ...c, model, messages: c.messages.slice(0, lastUser + 1) } : c,
        ),
      );
      void generate(conversationId, model);
    },
    [model, generate],
  );

  const renameConversation = useCallback((id: string, title: string) => {
    const clean = title.trim();
    if (!clean) return;
    chatStore.update((cs) => cs.map((c) => (c.id === id ? { ...c, title: clean.slice(0, 200) } : c)));
  }, []);

  const deleteConversation = useCallback(
    (id: string) => {
      if (streamingId === id) abortRef.current?.abort();
      chatStore.update((cs) => cs.filter((c) => c.id !== id));
    },
    [streamingId],
  );

  // ----- layout -----
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const value: ChatContextValue = {
    conversations,
    ready,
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
