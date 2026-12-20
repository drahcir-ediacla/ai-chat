"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Square } from "lucide-react";

interface ComposerProps {
  /** Resolves to false if the message couldn't be sent, which puts the text back. */
  onSend: (text: string) => Promise<boolean>;
  onStop: () => void;
  streaming: boolean;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
}

export function Composer({ onSend, onStop, streaming, disabled, placeholder, autoFocus }: ComposerProps) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  // Grow with the content up to a limit, then scroll.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const canSend = text.trim().length > 0 && !streaming && !disabled;

  async function submit() {
    if (!canSend) return;
    const sent = text;
    setText(""); // clear straight away; restore if sending fails
    if (!(await onSend(sent))) setText(sent);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex items-end gap-2 rounded-[28px] bg-surface p-2.5 pl-5 shadow-[0_0_0_1px_var(--line)] focus-within:shadow-[0_0_0_1px_color-mix(in_srgb,var(--fg)_25%,transparent)]"
    >
      <textarea
        ref={ref}
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter sends, Shift+Enter adds a line. Ignore Enter while an IME is composing.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        placeholder={placeholder ?? "Ask anything"}
        aria-label="Message"
        className="max-h-[220px] flex-1 resize-none self-center bg-transparent py-1.5 text-base leading-6 outline-none placeholder:text-muted focus-visible:outline-none"
      />
      {streaming ? (
        <button
          type="button"
          onClick={onStop}
          className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-fg"
          aria-label="Stop generating"
          title="Stop generating"
        >
          <Square size={14} fill="currentColor" />
        </button>
      ) : (
        <button
          type="submit"
          disabled={!canSend}
          className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-fg transition-opacity disabled:opacity-30"
          aria-label="Send message"
          title="Send message"
        >
          <ArrowUp size={20} strokeWidth={2.25} />
        </button>
      )}
    </form>
  );
}
