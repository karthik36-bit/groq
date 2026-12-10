import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import MessageBubble from "./MessageBubble.jsx";
import EmptyState from "./EmptyState.jsx";

const STICK_THRESHOLD = 80; // px from bottom that still counts as "at the bottom"

/** Scrollable message list that follows the stream unless the user scrolls up. */
export default function ChatWindow({ conversation, isStreaming, onRegenerate, onEdit, onSuggestion }) {
  const scrollRef = useRef(null);
  const stickRef = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const messages = conversation?.messages ?? [];

  const scrollToBottom = (behavior = "auto") => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickRef.current = distance < STICK_THRESHOLD;
    setShowJump(!stickRef.current);
  };

  // New chat selected -> jump to bottom.
  useEffect(() => {
    stickRef.current = true;
    setShowJump(false);
    scrollToBottom();
  }, [conversation?.id]);

  // New tokens -> follow only if the user hasn't scrolled away.
  useLayoutEffect(() => {
    if (stickRef.current) scrollToBottom();
  }, [messages]);

  if (messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto">
        <EmptyState onPick={onSuggestion} />
      </div>
    );
  }

  const lastIdx = messages.length - 1;

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scrollRef} onScroll={handleScroll} className="h-full overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-8">
          {messages.map((m, i) => (
            <MessageBubble
              key={m.id}
              message={m}
              isLast={i === lastIdx}
              canRegenerate={!isStreaming}
              canEdit={!isStreaming}
              onRegenerate={onRegenerate}
              onEdit={onEdit}
            />
          ))}
        </div>
      </div>

      {showJump && (
        <button
          type="button"
          aria-label="Scroll to bottom"
          onClick={() => scrollToBottom("smooth")}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-line bg-app p-2 shadow-lg transition hover:bg-hover"
        >
          <ArrowDown size={16} />
        </button>
      )}
    </div>
  );
}
