"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Ellipsis, PanelLeftClose, Pencil, SquarePen, Trash2 } from "lucide-react";
import { useChat } from "./chat-provider";
import type { Conversation } from "@/lib/types";

const DAY = 24 * 60 * 60 * 1000;

function groupByAge(conversations: Conversation[]): { label: string; items: Conversation[] }[] {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const today = startOfToday.getTime();
  const buckets: { label: string; since: number; items: Conversation[] }[] = [
    { label: "Today", since: today, items: [] },
    { label: "Yesterday", since: today - DAY, items: [] },
    { label: "Previous 7 days", since: today - 7 * DAY, items: [] },
    { label: "Previous 30 days", since: today - 30 * DAY, items: [] },
    { label: "Older", since: -Infinity, items: [] },
  ];
  for (const c of conversations) {
    const t = new Date(c.updatedAt).getTime();
    buckets.find((b) => t >= b.since)!.items.push(c);
  }
  return buckets.filter((b) => b.items.length > 0);
}

function SidebarFrame({ children, hidden }: { children: React.ReactNode; hidden?: boolean }) {
  const { mobileSidebarOpen, setMobileSidebarOpen } = useChat();
  return (
    <>
      {/* Mobile backdrop */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden
        />
      )}
      <aside
        className={[
          "z-40 flex h-full w-65 shrink-0 flex-col bg-sidebar",
          "fixed inset-y-0 left-0 transition-transform duration-200 md:static md:translate-x-0",
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full",
          hidden ? "md:hidden" : "",
        ].join(" ")}
        aria-label="Chat history"
      >
        {children}
      </aside>
    </>
  );
}

export function SidebarFallback() {
  return (
    <aside className="hidden h-full w-65 shrink-0 bg-sidebar md:block" aria-label="Chat history" />
  );
}

export function Sidebar() {
  const {
    conversations,
    status,
    reload,
    sidebarCollapsed,
    setSidebarCollapsed,
    setMobileSidebarOpen,
  } = useChat();
  const pathname = usePathname();
  const activeId = pathname.startsWith("/c/") ? pathname.slice(3) : null;

  // Close the mobile drawer whenever the route changes.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current !== pathname) {
      lastPath.current = pathname;
      setMobileSidebarOpen(false);
    }
  }, [pathname, setMobileSidebarOpen]);

  const ready = status === "ready";
  const groups = ready && conversations.length > 0 ? groupByAge(conversations) : [];

  return (
    <SidebarFrame hidden={sidebarCollapsed}>
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <button
          type="button"
          onClick={() => {
            setSidebarCollapsed(true);
            setMobileSidebarOpen(false);
          }}
          className="rounded-lg p-2 text-muted hover:bg-hover hover:text-fg"
          aria-label="Close sidebar"
          title="Close sidebar"
        >
          <PanelLeftClose size={20} />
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

      <div className="px-3 pb-2">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium hover:bg-hover"
        >
          <SquarePen size={16} />
          New chat
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {status === "error" && (
          <div className="px-2.5 py-3 text-sm text-muted">
            <p>Couldn&apos;t load your chats.</p>
            <button type="button" onClick={reload} className="mt-1 font-medium text-fg underline underline-offset-2">
              Try again
            </button>
          </div>
        )}
        {ready && conversations.length === 0 && (
          <p className="px-2.5 py-3 text-sm text-muted">Your chats will show up here.</p>
        )}
        {groups.map((group) => (
          <section key={group.label} className="mt-4 first:mt-1">
            <h2 className="px-2.5 pb-1 text-xs font-medium text-muted">{group.label}</h2>
            <ul>
              {group.items.map((c) => (
                <ConversationItem key={c.id} conversation={c} active={c.id === activeId} />
              ))}
            </ul>
          </section>
        ))}
      </nav>
    </SidebarFrame>
  );
}

function ConversationItem({ conversation, active }: { conversation: Conversation; active: boolean }) {
  const { renameConversation, deleteConversation, streamingId } = useChat();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(conversation.title);
  const menuRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => {
      setMenuOpen(false);
      setConfirmDelete(false);
    };
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  function closeMenu() {
    // Same as the effect's close(), for the menu's own buttons.
    setMenuOpen(false);
    setConfirmDelete(false);
  }

  function commitRename() {
    if (draft.trim() && draft.trim() !== conversation.title) renameConversation(conversation.id, draft);
    setEditing(false);
  }

  if (editing) {
    return (
      <li className="px-1 py-0.5">
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitRename();
            if (e.key === "Escape") {
              setDraft(conversation.title);
              setEditing(false);
            }
          }}
          aria-label="Chat name"
          className="w-full rounded-lg border border-line bg-app px-2 py-1.5 text-sm outline-none"
        />
      </li>
    );
  }

  return (
    <li className="group relative" ref={menuRef}>
      <Link
        href={`/c/${conversation.id}`}
        className={[
          "flex items-center rounded-lg py-2 pr-9 pl-2.5 text-sm",
          active ? "bg-surface-strong/70 font-medium" : "hover:bg-hover",
        ].join(" ")}
        aria-current={active ? "page" : undefined}
        title={conversation.title}
      >
        <span className="truncate">{conversation.title}</span>
        {streamingId === conversation.id && (
          <span className="typing-dot ml-auto size-2! shrink-0" aria-label="Replying" />
        )}
      </Link>

      <button
        type="button"
        onClick={() => (menuOpen ? closeMenu() : setMenuOpen(true))}
        className={[
          "absolute top-1/2 right-1 -translate-y-1/2 rounded-md p-1 text-muted hover:text-fg",
          menuOpen || active ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        ].join(" ")}
        aria-label={`Options for ${conversation.title}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
      >
        <Ellipsis size={16} />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute top-full right-0 z-50 mt-1 w-44 rounded-xl border border-line bg-app p-1.5 shadow-lg"
        >
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              closeMenu();
              setDraft(conversation.title);
              setEditing(true);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm hover:bg-hover"
          >
            <Pencil size={15} />
            Rename
          </button>
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              if (!confirmDelete) return setConfirmDelete(true);
              closeMenu();
              deleteConversation(conversation.id);
              if (active) router.push("/");
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-danger hover:bg-hover"
          >
            <Trash2 size={15} />
            {confirmDelete ? "Click again to delete" : "Delete"}
          </button>
        </div>
      )}
    </li>
  );
}
