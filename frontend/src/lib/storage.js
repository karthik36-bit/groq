// Conversation persistence in localStorage (per browser).
const KEY = "groq-chat:conversations:v1";

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export function createConversation() {
  const now = Date.now();
  return { id: uid(), title: "New chat", messages: [], createdAt: now, updatedAt: now };
}

export function loadConversations() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    // A reload mid-stream leaves messages marked "streaming"; mark them stopped.
    return parsed.map((c) => ({
      ...c,
      messages: c.messages.map((m) => (m.status === "streaming" ? { ...m, status: "stopped" } : m)),
    }));
  } catch {
    return [];
  }
}

export function saveConversations(conversations) {
  try {
    localStorage.setItem(KEY, JSON.stringify(conversations));
  } catch {
    /* quota exceeded or storage blocked: the app keeps working in memory */
  }
}

/** First user message, trimmed, becomes the sidebar title. */
export function titleFrom(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 40 ? `${clean.slice(0, 40)}…` : clean || "New chat";
}
