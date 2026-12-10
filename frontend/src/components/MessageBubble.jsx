import { memo, useState } from "react";
import { AlertCircle, Check, Copy, Pencil, RotateCcw, Sparkles } from "lucide-react";
import Markdown from "./Markdown.jsx";
import { useCopy } from "../hooks/useCopy.js";

function IconButton({ label, onClick, children }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="rounded-lg p-1.5 text-muted transition hover:bg-hover hover:text-fg"
    >
      {children}
    </button>
  );
}

function TypingDots() {
  return (
    <div className="flex h-7 items-center gap-1" aria-label="Assistant is typing">
      {[0, 150, 300].map((d) => (
        <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${d}ms` }} />
      ))}
    </div>
  );
}

function UserMessage({ message, onEdit, canEdit }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const { copied, copy } = useCopy();

  if (editing) {
    const submit = () => {
      setEditing(false);
      if (draft.trim() && draft.trim() !== message.content) onEdit(message.id, draft);
    };
    return (
      <div className="ml-auto w-full max-w-[85%] rounded-3xl bg-elevated p-3">
        <textarea
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
            if (e.key === "Escape") setEditing(false);
          }}
          rows={Math.min(8, draft.split("\n").length + 1)}
          className="w-full resize-none bg-transparent px-2 py-1 outline-none"
        />
        <div className="mt-2 flex justify-end gap-2">
          <button onClick={() => setEditing(false)} className="rounded-full px-4 py-1.5 text-sm hover:bg-hover">
            Cancel
          </button>
          <button onClick={submit} className="rounded-full bg-fg px-4 py-1.5 text-sm font-medium text-app hover:opacity-90">
            Send
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="group flex flex-col items-end">
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-3xl bg-elevated px-5 py-2.5 leading-7">
        {message.content}
      </div>
      <div className="mt-1 flex gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
        <IconButton label="Copy" onClick={() => copy(message.content)}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </IconButton>
        {canEdit && (
          <IconButton
            label="Edit"
            onClick={() => {
              setDraft(message.content);
              setEditing(true);
            }}
          >
            <Pencil size={15} />
          </IconButton>
        )}
      </div>
    </div>
  );
}

function AssistantMessage({ message, isLast, canRegenerate, onRegenerate }) {
  const { copied, copy } = useCopy();
  const streaming = message.status === "streaming";

  return (
    <div className="group flex gap-4">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line">
        <Sparkles size={16} className="text-accent" />
      </div>

      <div className="min-w-0 flex-1">
        {streaming && !message.content ? (
          <TypingDots />
        ) : (
          <div className={streaming ? "streaming-caret" : undefined}>
            <Markdown content={message.content} />
          </div>
        )}

        {message.status === "stopped" && <p className="mt-2 text-xs text-muted">Generation stopped.</p>}

        {message.status === "error" && (
          <div className="mt-2 flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-400">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>{message.error}</span>
          </div>
        )}

        {!streaming && (
          <div
            className={`mt-2 flex items-center gap-0.5 transition ${
              isLast ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            }`}
          >
            {message.content && (
              <IconButton label="Copy" onClick={() => copy(message.content)}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
              </IconButton>
            )}
            {isLast && canRegenerate && (
              <IconButton label="Regenerate" onClick={onRegenerate}>
                <RotateCcw size={15} />
              </IconButton>
            )}
            {(message.model || message.usage) && (
              <span className="ml-2 text-xs text-muted">
                {message.model}
                {message.usage && ` · ${message.usage.completion_tokens} tokens`}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function MessageBubble({ message, ...rest }) {
  return message.role === "user" ? (
    <UserMessage message={message} onEdit={rest.onEdit} canEdit={rest.canEdit} />
  ) : (
    <AssistantMessage message={message} {...rest} />
  );
}

export default memo(MessageBubble);
