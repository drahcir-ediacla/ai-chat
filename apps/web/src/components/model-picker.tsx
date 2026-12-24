"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, RotateCw } from "lucide-react";
import { useChat } from "./chat-provider";

export function ModelPicker() {
  const { models, model, setModel, modelsError, modelsLoading, refreshModels } = useChat();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const label = model ?? (modelsLoading ? "Loading models…" : "No model");

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          if (!open) refreshModels();
          setOpen(!open);
        }}
        className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-lg font-medium hover:bg-hover"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="max-w-[50vw] truncate">{label}</span>
        <ChevronDown size={16} className="text-muted" />
      </button>

      {open && (
        <div className="absolute top-full left-0 z-50 mt-1 w-72 rounded-2xl border border-line bg-app p-2 shadow-lg">
          <p className="px-3 pt-1 pb-2 text-xs text-muted">Installed in Ollama</p>
          {modelsError ? (
            <div className="px-3 pb-2 text-sm">
              <p className="text-danger">{modelsError}</p>
              <button
                type="button"
                onClick={refreshModels}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-muted hover:bg-hover hover:text-fg"
              >
                <RotateCw size={14} /> Try again
              </button>
            </div>
          ) : (
            <ul role="listbox" aria-label="Model">
              {models.map((m) => (
                <li key={m.name}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={m.name === model}
                    onClick={() => {
                      setModel(m.name);
                      setOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-hover"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{m.name}</span>
                      <span className="block text-xs text-muted">
                        {[m.parameterSize, m.capabilities.includes("vision") && "vision", m.capabilities.includes("thinking") && "reasoning"]
                          .filter(Boolean)
                          .join(", ")}
                      </span>
                    </span>
                    {m.name === model && <Check size={16} className="shrink-0" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
