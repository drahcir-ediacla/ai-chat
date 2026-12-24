"use client";

import { memo, useState, type ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { Check, ChevronRight, Copy, RotateCw, TriangleAlert } from "lucide-react";
import type { Message } from "@/lib/types";

function useCopy() {
  const [copied, setCopied] = useState(false);
  return {
    copied,
    copy: async (text: string) => {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    },
  };
}

function textOf(node: unknown): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node) {
    return textOf((node as { props: { children?: unknown } }).props.children);
  }
  return "";
}

function CodeBlock({ children, ...rest }: ComponentPropsWithoutRef<"pre">) {
  const { copied, copy } = useCopy();
  const code = textOf(children).replace(/\n$/, "");
  const className = (children as { props?: { className?: string } })?.props?.className ?? "";
  const language = /language-([\w-]+)/.exec(className)?.[1] ?? "";

  return (
    <div className="my-4 overflow-hidden rounded-xl bg-[#171717] text-[#e6e6e6] dark:shadow-[0_0_0_1px_var(--line)]">
      <div className="flex items-center justify-between bg-[#2a2a2a] px-4 py-1.5 text-xs text-[#b4b4b4]">
        <span>{language || "code"}</span>
        <button
          type="button"
          onClick={() => copy(code)}
          className="flex items-center gap-1.5 rounded px-1 py-0.5 hover:text-white"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre {...rest}>{children}</pre>
    </div>
  );
}

const markdownComponents = {
  pre: CodeBlock,
  a: (props: ComponentPropsWithoutRef<"a">) => <a {...props} target="_blank" rel="noreferrer" />,
};

/** Models often write math as \( … \) or \[ … \]; remark-math only understands $ … $ and $$ … $$. */
function normalizeMath(text: string): string {
  return text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => `$$${m}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => `$${m}$`);
}

const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeKatex, rehypeHighlight]}
      components={markdownComponents}
    >
      {normalizeMath(text)}
    </ReactMarkdown>
  );
});

function ActionButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg p-1.5 text-muted hover:bg-hover hover:text-fg"
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}

interface MessageItemProps {
  message: Message;
  /** The latest reply in the chat: shows its actions without hovering, and can be regenerated. */
  isLast: boolean;
  /** False while another reply is streaming or no model is available. */
  canRegenerate: boolean;
  onRegenerate: () => void;
}

export function MessageItem({ message, isLast, canRegenerate, onRegenerate }: MessageItemProps) {
  const { copied, copy } = useCopy();

  if (message.role === "user") {
    return (
      <div className="group flex flex-col items-end gap-1">
        <div className="max-w-[85%] rounded-3xl bg-surface px-5 py-2.5 leading-7 whitespace-pre-wrap sm:max-w-[70%]">
          {message.content}
        </div>
        <div className="opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <ActionButton label={copied ? "Copied" : "Copy"} onClick={() => copy(message.content)}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
          </ActionButton>
        </div>
      </div>
    );
  }

  const streaming = message.status === "streaming";
  const waiting = streaming && !message.content && !message.thinking;

  return (
    <div className="group">
      {message.thinking && <Thinking text={message.thinking} active={streaming && !message.content} />}

      {waiting ? (
        <span className="typing-dot" aria-label="Thinking" />
      ) : (
        message.content && (
          <div className="markdown">
            <Markdown text={message.content} />
          </div>
        )
      )}

      {message.status === "error" && (
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-danger/40 px-4 py-3 text-sm">
          <TriangleAlert size={16} className="mt-0.5 shrink-0 text-danger" />
          <div className="min-w-0">
            <p>{message.error ?? "The reply couldn't be generated."}</p>
            {isLast && canRegenerate && (
              <button type="button" onClick={onRegenerate} className="mt-1 font-medium underline underline-offset-2">
                Try again
              </button>
            )}
          </div>
        </div>
      )}

      {message.status === "stopped" && <p className="mt-2 text-sm text-muted">Stopped</p>}

      {!streaming && message.status !== "error" && (message.content || isLast) && (
        <div
          className={[
            "mt-1 -ml-1.5 flex gap-0.5 transition-opacity",
            isLast ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
          ].join(" ")}
        >
          {message.content && (
            <ActionButton label={copied ? "Copied" : "Copy"} onClick={() => copy(message.content)}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
            </ActionButton>
          )}
          {isLast && canRegenerate && (
            <ActionButton label="Regenerate" onClick={onRegenerate}>
              <RotateCw size={16} />
            </ActionButton>
          )}
        </div>
      )}
    </div>
  );
}

function Thinking({ text, active }: { text: string; active: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 text-sm text-muted hover:text-fg"
        aria-expanded={open}
      >
        {active ? "Thinking…" : "Thought process"}
        <ChevronRight size={14} className={open ? "rotate-90 transition-transform" : "transition-transform"} />
      </button>
      {open && (
        <div className="mt-2 border-l-2 border-line pl-4 text-sm leading-6 whitespace-pre-wrap text-muted">
          {text}
        </div>
      )}
    </div>
  );
}
