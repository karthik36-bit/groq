import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { streamChat } from "../api/chatApi";
import { createConversation, loadConversations, saveConversations, titleFrom, uid } from "../lib/storage";

/* ------------------------------------------------------------------ *
 * State shape: { conversations: Conversation[], activeId: string|null }
 * Conversation: { id, title, messages: Message[], createdAt, updatedAt }
 * Message: { id, role: "user"|"assistant", content, status?, model?, usage?, error? }
 * ------------------------------------------------------------------ */

function init() {
  const conversations = loadConversations();
  return { conversations, activeId: conversations[0]?.id ?? null };
}

/** Apply `fn` to one conversation, leaving the rest untouched. */
const mapConv = (state, id, fn) => ({
  ...state,
  conversations: state.conversations.map((c) => (c.id === id ? fn(c) : c)),
});

/** Apply `fn` to one message inside one conversation. */
const mapMsg = (state, convId, msgId, fn) =>
  mapConv(state, convId, (c) => ({
    ...c,
    messages: c.messages.map((m) => (m.id === msgId ? fn(m) : m)),
  }));

function reducer(state, action) {
  switch (action.type) {
    case "NEW":
      return { conversations: [action.conversation, ...state.conversations], activeId: action.conversation.id };

    case "SELECT":
      return { ...state, activeId: action.id };

    case "DELETE": {
      const conversations = state.conversations.filter((c) => c.id !== action.id);
      const activeId = state.activeId === action.id ? conversations[0]?.id ?? null : state.activeId;
      return { conversations, activeId };
    }

    case "ADD_MESSAGES":
      return mapConv(state, action.convId, (c) => ({
        ...c,
        title: c.messages.length === 0 ? titleFrom(action.messages[0].content) : c.title,
        messages: [...c.messages, ...action.messages],
        updatedAt: Date.now(),
      }));

    case "APPEND": // streaming tokens
      return mapMsg(state, action.convId, action.msgId, (m) => ({ ...m, content: m.content + action.text }));

    case "PATCH": // status, usage, model, error ...
      return mapMsg(state, action.convId, action.msgId, (m) => ({ ...m, ...action.patch }));

    case "TRUNCATE_FROM": // remove a message and everything after it
      return mapConv(state, action.convId, (c) => {
        const idx = c.messages.findIndex((m) => m.id === action.msgId);
        return idx === -1 ? c : { ...c, messages: c.messages.slice(0, idx) };
      });

    default:
      return state;
  }
}

/** Only well-formed turns are sent to the API (drop failed/empty assistant replies). */
const toHistory = (messages) =>
  messages
    .filter((m) => m.content.trim() && m.status !== "error")
    .map(({ role, content }) => ({ role, content }));

export function useChat({ model } = {}) {
  const [state, dispatch] = useReducer(reducer, undefined, init);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState(null);

  const abortRef = useRef(null); // AbortController of the in-flight request
  const stateRef = useRef(state); // latest state for event handlers
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Persist (debounced: during streaming this effectively saves when the reply ends).
  useEffect(() => {
    const t = setTimeout(() => saveConversations(state.conversations), 400);
    return () => clearTimeout(t);
  }, [state.conversations]);

  // Save immediately if the tab is closed mid-stream.
  useEffect(() => {
    const onHide = () => saveConversations(stateRef.current.conversations);
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  /** Create an empty assistant message and stream the reply into it. */
  const runCompletion = useCallback(
    async (convId, history) => {
      const msgId = uid();
      dispatch({
        type: "ADD_MESSAGES",
        convId,
        messages: [{ id: msgId, role: "assistant", content: "", status: "streaming", createdAt: Date.now() }],
      });

      const controller = new AbortController();
      abortRef.current = controller;
      setIsStreaming(true);
      setError(null);

      // Batch tokens into one state update per animation frame (smooth + cheap).
      let pending = "";
      let frame = null;
      const flush = () => {
        frame = null;
        if (!pending) return;
        const text = pending;
        pending = "";
        dispatch({ type: "APPEND", convId, msgId, text });
      };
      const flushNow = () => {
        if (frame !== null) cancelAnimationFrame(frame);
        flush();
      };

      let usage = null;
      try {
        for await (const event of streamChat({ messages: history, model: model || undefined }, controller.signal)) {
          if (event.type === "start") {
            dispatch({ type: "PATCH", convId, msgId, patch: { model: event.model } });
          } else if (event.type === "token") {
            pending += event.content;
            if (frame === null) frame = requestAnimationFrame(flush);
          } else if (event.type === "done") {
            usage = event.usage;
          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
        flushNow();
        dispatch({ type: "PATCH", convId, msgId, patch: { status: "done", usage } });
      } catch (err) {
        flushNow();
        if (err.name === "AbortError") {
          dispatch({ type: "PATCH", convId, msgId, patch: { status: "stopped" } });
        } else {
          const message = err.message || "Something went wrong.";
          dispatch({ type: "PATCH", convId, msgId, patch: { status: "error", error: message } });
          setError(message);
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setIsStreaming(false);
      }
    },
    [model]
  );

  const getActive = () => stateRef.current.conversations.find((c) => c.id === stateRef.current.activeId);

  const sendMessage = useCallback(
    (text) => {
      const content = text.trim();
      if (!content || abortRef.current) return;

      let conv = getActive();
      if (!conv) {
        conv = createConversation();
        dispatch({ type: "NEW", conversation: conv });
      }
      const userMsg = { id: uid(), role: "user", content, createdAt: Date.now() };
      dispatch({ type: "ADD_MESSAGES", convId: conv.id, messages: [userMsg] });
      runCompletion(conv.id, [...toHistory(conv.messages), { role: "user", content }]);
    },
    [runCompletion]
  );

  /** Drop the last assistant reply and ask again with the same history. */
  const regenerate = useCallback(() => {
    const conv = getActive();
    if (!conv || abortRef.current) return;
    const lastUserIdx = conv.messages.findLastIndex((m) => m.role === "user");
    if (lastUserIdx === -1) return;
    const next = conv.messages[lastUserIdx + 1];
    if (next) dispatch({ type: "TRUNCATE_FROM", convId: conv.id, msgId: next.id });
    runCompletion(conv.id, toHistory(conv.messages.slice(0, lastUserIdx + 1)));
  }, [runCompletion]);

  /** ChatGPT-style edit: replace a user message, discard everything after it, re-ask. */
  const editMessage = useCallback(
    (msgId, newText) => {
      const content = newText.trim();
      const conv = getActive();
      if (!conv || !content || abortRef.current) return;
      const idx = conv.messages.findIndex((m) => m.id === msgId);
      if (idx === -1) return;
      dispatch({ type: "TRUNCATE_FROM", convId: conv.id, msgId });
      dispatch({ type: "ADD_MESSAGES", convId: conv.id, messages: [{ id: uid(), role: "user", content, createdAt: Date.now() }] });
      runCompletion(conv.id, [...toHistory(conv.messages.slice(0, idx)), { role: "user", content }]);
    },
    [runCompletion]
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const newChat = useCallback(() => {
    const active = getActive();
    if (active && active.messages.length === 0) return; // reuse the empty chat
    abortRef.current?.abort();
    dispatch({ type: "NEW", conversation: createConversation() });
  }, []);

  const selectChat = useCallback((id) => {
    if (id === stateRef.current.activeId) return;
    abortRef.current?.abort();
    dispatch({ type: "SELECT", id });
  }, []);

  const deleteChat = useCallback((id) => {
    if (id === stateRef.current.activeId) abortRef.current?.abort();
    dispatch({ type: "DELETE", id });
  }, []);

  const conversations = useMemo(
    () => [...state.conversations].sort((a, b) => b.updatedAt - a.updatedAt),
    [state.conversations]
  );
  const activeConversation = state.conversations.find((c) => c.id === state.activeId) ?? null;

  return {
    conversations,
    activeConversation,
    activeId: state.activeId,
    isStreaming,
    error,
    clearError: () => setError(null),
    sendMessage,
    regenerate,
    editMessage,
    stop,
    newChat,
    selectChat,
    deleteChat,
  };
}
