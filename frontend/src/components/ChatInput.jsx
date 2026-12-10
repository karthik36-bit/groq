import { useEffect, useRef, useState } from "react";
import { ArrowUp, Square } from "lucide-react";

const MAX_HEIGHT = 200;

/** Auto-growing prompt box. Enter = send, Shift+Enter = newline. */
export default function ChatInput({ onSend, onStop, isStreaming, disabled, focusKey }) {
  const [value, setValue] = useState("");
  const ref = useRef(null);

  // Grow with content up to MAX_HEIGHT, then scroll.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  // Refocus when switching chats.
  useEffect(() => {
    ref.current?.focus();
  }, [focusKey]);

  const canSend = value.trim().length > 0 && !isStreaming && !disabled;

  const submit = () => {
    if (!canSend) return;
    onSend(value);
    setValue("");
  };

  const handleKeyDown = (e) => {
    // isComposing: don't send while an IME (e.g. Hindi/Japanese input) is composing.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex items-end gap-2 rounded-[28px] border border-line bg-elevated p-2 pl-5 shadow-sm focus-within:border-muted/60"
      >
        <textarea
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Message Groq Chat"
          aria-label="Message"
          className="max-h-[200px] flex-1 resize-none bg-transparent py-2 leading-6 outline-none placeholder:text-muted"
        />
        {isStreaming ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop generating"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fg text-app transition hover:opacity-80"
          >
            <Square size={14} fill="currentColor" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fg text-app transition hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ArrowUp size={18} strokeWidth={2.5} />
          </button>
        )}
      </form>
      <p className="mt-2 text-center text-xs text-muted">AI can make mistakes. Check important info.</p>
    </div>
  );
}
