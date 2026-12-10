// All network calls to the FastAPI backend live here.
const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "";

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Turn a non-2xx Response into an ApiError with the backend's `detail` text. */
async function toApiError(res) {
  let message = `Request failed (${res.status})`;
  try {
    const body = await res.json();
    if (typeof body.detail === "string") message = body.detail;
    else if (Array.isArray(body.detail) && body.detail[0]?.msg) message = body.detail[0].msg; // 422
  } catch {
    /* body was not JSON */
  }
  return new ApiError(message, res.status);
}

export async function fetchModels() {
  const res = await fetch(`${API_BASE}/api/models`);
  if (!res.ok) throw await toApiError(res);
  return res.json(); // { models: [{id, label}], default }
}

/**
 * POST to the SSE endpoint and yield parsed events as they arrive.
 * EventSource only supports GET, so we read the fetch body stream manually.
 *
 * @param {{messages: {role:string, content:string}[], model?: string}} payload
 * @param {AbortSignal} signal  abort to stop generation
 */
export async function* streamChat(payload, signal) {
  const res = await fetch(`${API_BASE}/api/chat/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) throw await toApiError(res);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";

  const parseFrame = (frame) => {
    const data = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    return data ? JSON.parse(data) : null;
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value.replace(/\r\n/g, "\n");

    // SSE frames are separated by a blank line. A network chunk may hold
    // several frames or half of one, so keep the remainder in `buffer`.
    let boundary;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const parsed = parseFrame(frame);
      if (parsed) yield parsed;
    }
  }

  // Flush any trailing frame if the stream closed without a final blank line.
  if (buffer.trim()) {
    const parsed = parseFrame(buffer.trim());
    if (parsed) yield parsed;
  }
}
