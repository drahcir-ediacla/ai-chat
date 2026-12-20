"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, Menu, PanelLeftOpen, RotateCw, SquarePen } from "lucide-react";
import { useChat } from "./chat-provider";
import { Composer } from "./composer";
import { MessageItem } from "./message-item";
import { ModelPicker } from "./model-picker";

export function ChatView({ conversationId }: { conversationId: string | null }) {
  const {
    conversations,
    status,
    error,
    reload,
    openConversation,
    isMissing,
    model,
    modelsError,
    streamingId,
    sendMessage,
    stop,
    regenerate,
    sidebarCollapsed,
    setSidebarCollapsed,
    setMobileSidebarOpen,
  } = useChat();
  const router = useRouter();

  const conversation = conversationId ? conversations.find((c) => c.id === conversationId) : undefined;
  const messages = conversation?.messages ?? [];
  const isStreaming = streamingId !== null && streamingId === conversationId;
  const busy = streamingId !== null;

  // Fetch this chat's messages the first time it's opened.
  useEffect(() => {
    if (conversationId && status === "ready") openConversation(conversationId);
  }, [conversationId, status, openConversation]);

  const handleSend = useCallback(
    async (text: string) => {
      const id = await sendMessage(conversationId, text);
      if (!id) return false;
      if (id !== conversationId) router.push(`/c/${id}`);
      return true;
    },
    [conversationId, router, sendMessage],
  );

  // ----- scrolling: follow the reply while the user is at the bottom -----
  const scrollRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const stick = useRef(true);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stick.current = near;
    setAtBottom(near);
  };

  const scrollToBottom = (behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  };

  const lastMessage = messages.at(-1);
  useLayoutEffect(() => {
    if (stick.current) scrollToBottom();
  }, [lastMessage?.content, lastMessage?.thinking, lastMessage?.status, messages.length]);

  // Opening a chat (and its messages arriving) always starts at the latest message.
  const messagesLoaded = conversation?.messages !== undefined;
  useEffect(() => {
    stick.current = true;
    scrollToBottom();
  }, [conversationId, messagesLoaded]);

  const notFound = conversationId !== null && isMissing(conversationId);
  const loadingMessages = conversationId !== null && !notFound && conversation?.messages === undefined;
  const empty = messages.length === 0;
  const lastUserIndex = messages.findLastIndex((m) => m.role === "user");

  let body: React.ReactNode;
  if (status === "error") {
    body = (
      <CenteredNotice title="Can't load your chats" detail={error}>
        <button
          type="button"
          onClick={reload}
          className="mt-2 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-fg"
        >
          <RotateCw size={15} /> Try again
        </button>
      </CenteredNotice>
    );
  } else if (notFound) {
    body = (
      <CenteredNotice title="This chat isn't here" detail="It may have been deleted.">
        <Link href="/" className="mt-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-fg">
          Start a new chat
        </Link>
      </CenteredNotice>
    );
  } else if (status === "loading" || loadingMessages) {
    body = <div className="flex-1" aria-busy="true" />;
  } else if (empty) {
    body = (
      <div className="flex flex-1 flex-col items-center justify-center px-4 pb-[12vh]">
        <div className="w-full max-w-3xl">
          <h1 className="mb-7 text-center text-[28px] font-medium tracking-tight">What can I help with?</h1>
          <Composer onSend={handleSend} onStop={stop} streaming={false} disabled={!model || busy} autoFocus />
          <StatusLine model={model} error={modelsError} />
        </div>
      </div>
    );
  } else {
    body = (
      <>
        <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pt-4 pb-10">
            {messages.map((m, i) => (
              <MessageItem
                key={m.id}
                message={m}
                isLast={m.role === "assistant" && i === messages.length - 1 && i > lastUserIndex}
                canRegenerate={!busy && !!model}
                onRegenerate={() => conversationId && regenerate(conversationId)}
              />
            ))}
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-3xl px-4 pb-3">
          {!atBottom && (
            <button
              type="button"
              onClick={() => scrollToBottom("smooth")}
              className="absolute -top-12 left-1/2 grid size-9 -translate-x-1/2 place-items-center rounded-full border border-line bg-app shadow-md"
              aria-label="Scroll to latest message"
            >
              <ArrowDown size={18} />
            </button>
          )}
          <Composer
            onSend={handleSend}
            onStop={stop}
            streaming={isStreaming}
            disabled={!model || (busy && !isStreaming)}
            autoFocus
          />
          <StatusLine model={model} error={modelsError} />
        </div>
      </>
    );
  }

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-1 px-2">
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(true)}
          className="rounded-lg p-2 text-muted hover:bg-hover hover:text-fg md:hidden"
          aria-label="Open sidebar"
        >
          <Menu size={20} />
        </button>
        {sidebarCollapsed && (
          <div className="hidden items-center md:flex">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="rounded-lg p-2 text-muted hover:bg-hover hover:text-fg"
              aria-label="Open sidebar"
              title="Open sidebar"
            >
              <PanelLeftOpen size={20} />
            </button>
            <Link
              href="/"
              className="rounded-lg p-2 text-muted hover:bg-hover hover:text-fg"
              aria-label="New chat"
              title="New chat"
            >
              <SquarePen size={20} />
            </Link>
          </div>
        )}
        <ModelPicker />
      </header>
      {body}
    </>
  );
}

function CenteredNotice({ title, detail, children }: { title: string; detail?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 pb-[12vh] text-center">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {detail && <p className="max-w-md text-muted">{detail}</p>}
      {children}
    </div>
  );
}

function StatusLine({ model, error }: { model: string | null; error: string | null }) {
  return (
    <p className={`mt-2 text-center text-xs ${error ? "text-danger" : "text-muted"}`}>
      {error ?? (model ? `Running ${model} locally. Answers can be wrong, so check anything important.` : "\u00a0")}
    </p>
  );
}
