# Groq Chat — Production-Quality ChatGPT-Style AI Chatbot

**Stack:** React 19 + Vite 6 + Tailwind CSS v4 (frontend) · Python FastAPI + `AsyncGroq` + Pydantic v2 (backend) · Groq API (LLM inference)

Features: token-by-token streaming over Server-Sent Events (SSE), stop generation (`AbortController` + server-side disconnect detection), regenerate reply, ChatGPT-style edit-and-resend, multi-conversation `localStorage` persistence grouped by date, server-enforced model allowlist & picker, GFM Markdown with syntax-highlighted code blocks and copy buttons, dark/light theme with zero-flash initial paint, mobile-responsive overlay sidebar, per-IP sliding-window rate limiting, and user-safe Groq exception mapping.

```
groq-chatbot/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example              # template for secrets & tunables (copy to .env)
│   ├── requirements.txt
│   └── app/
│       ├── __init__.py
│       ├── main.py               # create_app(), lifespan, CORS, timing middleware
│       ├── config.py             # pydantic-settings Settings & @lru_cache get_settings()
│       ├── schemas.py            # Pydantic v2 request/response contracts
│       ├── dependencies.py       # get_groq_service() & SlidingWindowRateLimiter
│       ├── routers/
│       │   ├── __init__.py
│       │   ├── health.py         # GET /health
│       │   └── chat.py           # GET /api/models, POST /api/chat, POST /api/chat/stream
│       └── services/
│           ├── __init__.py
│           └── groq_service.py   # AsyncGroq wrapper (model resolution, completion, SSE stream)
└── frontend/
    ├── .env.example
    ├── index.html                # root document + pre-paint theme script
    ├── package.json
    ├── vite.config.js            # React + Tailwind v4 plugins, /api proxy
    ├── public/
    │   └── favicon.svg
    └── src/
        ├── main.jsx              # React 19 entry (StrictMode)
        ├── App.jsx               # top-level layout shell & hook wiring
        ├── index.css             # Tailwind v4 @theme inline tokens & streaming caret
        ├── api/
        │   └── chatApi.js        # fetchModels(), streamChat() SSE parser, ApiError
        ├── lib/
        │   └── storage.js        # localStorage persistence, uid(), createConversation(), titleFrom()
        ├── hooks/
        │   ├── useChat.js        # useReducer state machine + rAF token batching
        │   ├── useModels.js      # allowlist loader & persisted selection
        │   ├── useTheme.js       # dark/light theme state & <html> class toggle
        │   └── useCopy.js        # clipboard helper with timed copied flag
        └── components/
            ├── Sidebar.jsx       # date-grouped chat list, delete on hover, theme toggle
            ├── ModelSelector.jsx # accessible header model dropdown
            ├── ChatWindow.jsx    # smart auto-scroll + jump-to-bottom button
            ├── MessageBubble.jsx # memoized user/assistant bubbles, edit, regenerate, dots
            ├── Markdown.jsx      # XSS-safe react-markdown + remark-gfm + rehype-highlight
            ├── CodeBlock.jsx     # dark code header bar, language label, Copy code button
            ├── EmptyState.jsx    # "What can I help with?" + 4 suggestion cards
            └── ChatInput.jsx     # auto-growing textarea, IME-safe Enter, Stop button
```

---

## Step-by-Step Setup

### 1. Prerequisites

- **Python 3.10+**
- **Node.js 20+** and `npm`
- A **Groq API key** from https://console.groq.com/keys (stored **only** in `backend/.env`, never in the frontend)

### 2. Run the Backend

#### Windows PowerShell

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit .env and set GROQ_API_KEY=gsk_...
uvicorn app.main:app --reload --port 8000
```

> If PowerShell blocks script activation, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or invoke `.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000` directly.

Verify the SSE stream in PowerShell (use `curl.exe` because PowerShell aliases `curl` to `Invoke-WebRequest`):

```powershell
curl.exe -N -X POST http://localhost:8000/api/chat/stream `
  -H "Content-Type: application/json" `
  -d '{"messages":[{"role":"user","content":"Say hi in 5 words"}]}'
```

Or check the health endpoint with `Invoke-RestMethod`:

```powershell
Invoke-RestMethod http://localhost:8000/health
```

#### macOS / Linux (Bash)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env and set GROQ_API_KEY=gsk_...
uvicorn app.main:app --reload --port 8000
```

Test in Bash:

```bash
curl -N -X POST http://localhost:8000/api/chat/stream \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"role":"user","content":"Say hi in 5 words"}]}'
```

Swagger UI is available at http://localhost:8000/docs in non-production environments.

### 3. Run the Frontend

#### Windows PowerShell & Bash

```powershell
cd frontend
Copy-Item .env.example .env       # Bash: cp .env.example .env
npm install
npm run dev                       # http://localhost:5173
```

In development, `vite.config.js` proxies `/api/*` requests to `http://localhost:8000`, so the browser sees a single origin without CORS friction.

---

## Architecture & Data Flow

```
ChatInput ──onSend──▶ useChat.sendMessage(text)
                        ├─ dispatch(ADD_MESSAGES) [user message]
                        └─ runCompletion(convId, history)
                             ├─ dispatch(ADD_MESSAGES) [assistant message, status: "streaming"]
                             └─ for await (event of streamChat(payload, signal))   [chatApi.js]
                                    │
                                    │ POST /api/chat/stream (fetch + ReadableStream)
                                    ▼
                                routers/chat.py::chat_stream()
                                    ├─ rate_limit() dependency [429 + Retry-After]
                                    ├─ service.resolve_model() [pre-stream 400 validation]
                                    └─ StreamingResponse(event_generator())
                                         └─ GroqService.stream()
                                              └─ AsyncGroq.chat.completions.create(stream=True)
                                    │
                                    │ SSE frames: data: {"type":"...", ...}\n\n
                                    ▼
                                TextDecoderStream -> split("\n\n") -> JSON.parse()
                                tokens buffered in `pending` -> 1 dispatch(APPEND) / animation frame
                             └─ dispatch(PATCH) { status: "done", usage }
```

### SSE Event Protocol

Each frame is transmitted as `data: <json>\n\n`:

| Event `type` | Payload fields                      | When emitted                                      |
|--------------|-------------------------------------|---------------------------------------------------|
| `start`      | `model` (`string`)                  | Immediately before upstream streaming begins      |
| `token`      | `content` (`string`)                | For each non-empty `choices[0].delta.content`     |
| `done`       | `usage` (`Usage \| null`)           | After upstream stream completes (`x_groq.usage`)  |
| `error`      | `status` (`int`), `message` (`str`) | On upstream exception after HTTP 200 has started  |

---

## Root & Backend Reference (Every File & Function/Method)

### `.gitignore`
Ignores Python bytecode/virtualenvs (`__pycache__/`, `*.pyc`, `.venv/`, `venv/`), backend `.env`, Node artifacts (`node_modules/`, `dist/`, `frontend/.env`, `frontend/.env.local`), and OS/IDE folders (`.DS_Store`, `.vscode/`, `.idea/`).

### `backend/requirements.txt`
Pins the backend runtime dependencies: `fastapi`, `uvicorn[standard]`, `groq` (`AsyncGroq`), `pydantic` (v2), `pydantic-settings`, and `python-dotenv`.

### `backend/.env.example`
Template documenting `GROQ_API_KEY`, `APP_NAME`, `ENVIRONMENT`, `ALLOWED_MODELS`, `DEFAULT_MODEL`, `TEMPERATURE`, `MAX_TOKENS`, `MAX_HISTORY_MESSAGES`, `SYSTEM_PROMPT`, `CORS_ORIGINS`, and `RATE_LIMIT_PER_MINUTE`. `ALLOWED_MODELS` enforces a server-side allowlist so clients cannot request unapproved models.

### `backend/app/__init__.py`
Marks `app` as a Python package.

### `backend/app/config.py`
- **`Settings(BaseSettings)`**: Reads `.env` (from `backend/.env` and current working directory) case-insensitively and validates types/bounds at startup.
  - **`must_have_allowed_models(cls, value)`** (`@field_validator`): Ensures `ALLOWED_MODELS` contains at least one non-empty model ID.
  - **`allowed_models`** (`@property`): Splits `allowed_models_raw` on commas into a trimmed `list[str]`.
  - **`resolved_default_model`** (`@property`): Returns `default_model` if it is in `allowed_models`, otherwise falls back to `allowed_models[0]`.
  - **`cors_origins`** (`@property`): Splits `cors_origins_raw` into a trimmed `list[str]`.
- **`get_settings()`**: Cached with `@lru_cache` so `.env` is parsed once per process; also injectable via `Depends(get_settings)` for test overrides.

### `backend/app/schemas.py`
- **`ChatMessage(BaseModel)`**: Restricts `role` to `Literal["user", "assistant"]` (preventing client-injected `system` prompts) and constrains `content` to 1–32,000 characters.
- **`ChatRequest(BaseModel)`**: Accepts `messages` (1–200 items), optional `model`, `temperature` (0.0–2.0), `max_tokens` (1–32,768), and `system_prompt` (up to 4,000 chars).
  - **`last_message_must_be_user(cls, messages)`** (`@field_validator`): Rejects histories whose final message is not from `"user"` (HTTP 422).
- **`Usage(BaseModel)`**: `prompt_tokens`, `completion_tokens`, and `total_tokens` (defaulting to `0`).
- **`ChatResponse(BaseModel)`**: Non-streaming response shape (`id`, `model`, `content`, `usage`).
- **`ModelInfo(BaseModel)`** & **`ModelsResponse(BaseModel)`**: Model list (`{id, label}`) and server `default` ID.
- **`HealthResponse(BaseModel)`**: Liveness payload (`status: "ok"`, `app`, `environment`).

### `backend/app/services/__init__.py`
Marks `app.services` as a Python package.

### `backend/app/services/groq_service.py`
Isolates all Groq SDK interactions behind a single service abstraction:
- **`MODEL_LABELS`**: Maps Groq model IDs (`llama-3.3-70b-versatile`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `llama-3.1-8b-instant`) to UI-friendly names.
- **`ModelNotAllowedError(ValueError)`**: Domain exception raised when a requested model is outside `ALLOWED_MODELS`.
- **`GroqService`**:
  - **`__init__(self, settings)`**: Initializes a single `AsyncGroq` client with connection pooling, `timeout=60.0`, and `max_retries=2`.
  - **`list_models(self)`**: Returns `[{"id": m, "label": ...}]` for every model in `settings.allowed_models`.
  - **`resolve_model(self, requested)`**: Returns `resolved_default_model` if `requested` is falsy, or validates membership in `settings.allowed_models` (raising `ModelNotAllowedError` otherwise).
  - **`build_messages(self, req)`**: Prepends the server or request `system_prompt` and slices the trailing `settings.max_history_messages` turns.
  - **`_params(self, req)`**: Assembles the common kwargs dict (`model`, `messages`, `temperature`, `max_tokens`) for both completion paths.
  - **`_to_usage(raw)`** (`@staticmethod`): Normalizes an SDK usage object into a `Usage` instance, handling `None` values safely.
  - **`complete(self, req)`**: Executes a non-streaming `client.chat.completions.create(**params)` call and returns `ChatResponse`.
  - **`stream(self, req)`**: Async generator yielding `start`, `token` deltas, and `done` (reading token counts from `chunk.x_groq.usage` or `chunk.usage`). Its `finally` block closes the underlying SDK stream immediately if iteration is cancelled early.
  - **`close(self)`**: Closes the `AsyncGroq` HTTP client during application shutdown.

### `backend/app/dependencies.py`
- **`get_groq_service(request)`**: Retrieves the singleton `GroqService` stored on `request.app.state.groq_service`.
- **`SlidingWindowRateLimiter`**:
  - **`__init__(self, window_seconds=60)`**: Initializes per-key timestamp `deque`s and an `asyncio.Lock`.
  - **`check(self, key, limit)`**: Evicts timestamps older than `window_seconds`, raises HTTP `429` with a `Retry-After` header when `len(bucket) >= limit`, records the current monotonic timestamp, and prunes stale buckets when the key map exceeds 1,024 entries.
- **`rate_limit(request, settings)`**: FastAPI dependency extracting `request.client.host` and enforcing `settings.rate_limit_per_minute`.

### `backend/app/routers/__init__.py`
Marks `app.routers` as a Python package.

### `backend/app/routers/health.py`
- **`health(settings)`**: `GET /health` liveness endpoint returning `HealthResponse`.

### `backend/app/routers/chat.py`
- **`map_groq_error(exc)`**: Maps `ModelNotAllowedError` and Groq SDK exceptions (`AuthenticationError`, `RateLimitError`, `BadRequestError`, `APITimeoutError`, `APIConnectionError`, `APIStatusError`) to `(status_code, safe_message)` tuples without exposing secrets or raw stack traces.
- **`log_error(code, message)`**: Logs 5xx errors with full tracebacks (`logger.exception`) and 4xx errors as warnings (`logger.warning`).
- **`sse(data)`**: Serializes a dict into an SSE frame (`f"data: {json.dumps(data, ensure_ascii=False)}\n\n"`).
- **`list_models(service, settings)`**: `GET /api/models` returning `ModelsResponse`.
- **`chat(req, service)`**: `POST /api/chat` rate-limited non-streaming completion endpoint.
- **`chat_stream(req, request, service)`**: `POST /api/chat/stream` rate-limited SSE endpoint.
  - Validates the requested model **before** opening the stream so invalid models return HTTP `400`.
  - **`event_generator()`**: Iterates `service.stream(req)`, aborts early if `await request.is_disconnected()`, and converts mid-stream exceptions into `{"type": "error", "status": code, "message": message}` SSE frames.
  - Sends `Cache-Control: no-cache`, `Connection: keep-alive`, and `X-Accel-Buffering: no`.

### `backend/app/main.py`
- **`lifespan(app)`**: Async context manager creating `app.state.groq_service` on startup and calling `await app.state.groq_service.close()` on shutdown.
- **`create_app()`**: Builds the `FastAPI` instance (disabling `/docs`, `/redoc`, and `/openapi.json` when `ENVIRONMENT=production`), attaches `CORSMiddleware`, registers the `log_requests` HTTP timing middleware, and mounts the `health` and `chat` routers.
  - **`log_requests(request, call_next)`**: Measures request latency with `time.perf_counter()` and logs method, path, status code, and elapsed milliseconds.
- **`app`**: Module-level ASGI app produced by `create_app()`.

---

## Frontend Reference (Every File & Function/Method)

### `frontend/package.json`
Declares React 19, `react-markdown`, `remark-gfm`, `rehype-highlight`, `highlight.js`, `lucide-react`, Vite 6, `@vitejs/plugin-react`, Tailwind CSS v4 (`tailwindcss`, `@tailwindcss/vite`), and `@tailwindcss/typography`.

### `frontend/vite.config.js`
Configures Vite 6 with `@vitejs/plugin-react`, `@tailwindcss/vite` (zero `tailwind.config.js`), dev server on port `5173`, and a proxy forwarding `/api` to `http://localhost:8000`.

### `frontend/index.html`
Mounts `<div id="root">`, links `public/favicon.svg`, and runs an inline pre-paint script that checks `localStorage.getItem("theme") === "light"` and adds `.light` to `<html>` before first paint to prevent a dark-to-light flash.

### `frontend/.env.example`
Defines `VITE_API_BASE_URL` (empty in dev when Vite proxies `/api`; set to the deployed backend origin in production builds).

### `frontend/public/favicon.svg`
Minimal brand SVG icon served at `/favicon.svg`.

### `frontend/src/index.css`
Imports Tailwind CSS v4, `highlight.js/styles/github-dark.css`, and `@tailwindcss/typography`. Defines semantic theme variables on `:root` (dark default) and `:root.light`, registers them via `@theme inline` (`--color-app`, `--color-surface`, `--color-elevated`, `--color-hover`, `--color-fg`, `--color-muted`, `--color-line`, `--color-accent`), styles scrollbars, and defines the `.streaming-caret::after` blink animation.

### `frontend/src/main.jsx`
Renders `<StrictMode><App /></StrictMode>` into `#root` via `createRoot`.

### `frontend/src/App.jsx`
- **`isMobile()`**: Checks `window.innerWidth < 768`.
- **`App()`**: Wires `useTheme`, `useModels`, and `useChat({ model })`; manages responsive `sidebarOpen` state and **`closeOnMobile()`**; renders `Sidebar`, the header with sidebar/new-chat controls and `ModelSelector`, a backend-unreachable error banner when `loadError` is present, `ChatWindow`, and `ChatInput`.

### `frontend/src/api/chatApi.js`
- **`ApiError`**: `Error` subclass carrying HTTP `status`.
- **`toApiError(res)`**: Extracts FastAPI's `detail` field (either a string from `HTTPException` or `detail[0].msg` from a `422` validation array).
- **`fetchModels()`**: `GET ${API_BASE}/api/models` returning `{ models, default }`.
- **`streamChat(payload, signal)`**: Async generator that `POST`s to `${API_BASE}/api/chat/stream`, pipes `res.body` through `TextDecoderStream`, normalizes `\r\n` to `\n`, splits on `\n\n` while preserving partial frames in `buffer`, parses `data:` lines via **`parseFrame(frame)`**, yields parsed JSON objects, and flushes any trailing buffered frame on stream end.

### `frontend/src/lib/storage.js`
- **`uid()`**: Generates a UUID via `crypto.randomUUID()` with a timestamp/random fallback.
- **`createConversation()`**: Returns a fresh `{ id, title: "New chat", messages: [], createdAt, updatedAt }` object.
- **`loadConversations()`**: Safely parses `localStorage` JSON and converts any leftover `"streaming"` messages (e.g. from a page refresh) to `"stopped"`.
- **`saveConversations(conversations)`**: Persists the array under `"groq-chat:conversations:v1"` inside a `try/catch` so quota/private-mode errors never break in-memory state.
- **`titleFrom(text)`**: Collapses whitespace and truncates the first user prompt at 40 characters for the sidebar title.

### `frontend/src/hooks/useChat.js`
- **`init()`**: Reducer initializer loading persisted conversations and selecting the first chat.
- **`mapConv(state, id, fn)`** & **`mapMsg(state, convId, msgId, fn)`**: Immutable update helpers for a single conversation or message.
- **`reducer(state, action)`**: Handles `NEW`, `SELECT`, `DELETE`, `ADD_MESSAGES`, `APPEND`, `PATCH`, and `TRUNCATE_FROM`.
- **`toHistory(messages)`**: Filters out empty or `"error"` messages and strips UI-only fields before sending turns to `/api/chat/stream`.
- **`useChat({ model })`**:
  - Uses `stateRef` for fresh reads in callbacks, debounces `saveConversations` by `400ms`, and flushes immediately on `pagehide`.
  - **`runCompletion(convId, history)`**: Appends a `"streaming"` assistant placeholder, opens an `AbortController`, buffers incoming tokens in `pending`, and flushes at most once per `requestAnimationFrame` (**`flush()`** / **`flushNow()`**). Sets final status to `"done"` (with `usage`), `"stopped"` (on `AbortError`), or `"error"` (with error message).
  - **`getActive()`**: Returns the active conversation from `stateRef.current`.
  - **`sendMessage(text)`**: Creates a conversation if needed, appends the user message, and starts `runCompletion`.
  - **`regenerate()`**: Finds the last user turn, truncates any reply after it, and re-runs `runCompletion`.
  - **`editMessage(msgId, newText)`**: Truncates from the edited user message onward, inserts the updated user message, and re-runs `runCompletion` with prior history.
  - **`stop()`**: Aborts the active `AbortController`.
  - **`newChat()`**: Reuses the current conversation if empty; otherwise aborts any active stream and creates a new chat.
  - **`selectChat(id)`** & **`deleteChat(id)`**: Abort active streams when leaving or deleting the active chat.
  - **`clearError()`**: Resets hook-level `error`.

### `frontend/src/hooks/useModels.js`
- **`useModels()`**: Fetches `/api/models` on mount (with an unmount cancellation flag), restores `"groq-chat:model"` from `localStorage` only if still in the allowlist, falls back to server `default`, and exposes **`setModel(id)`** which updates state and `localStorage`.

### `frontend/src/hooks/useTheme.js`
- **`useTheme()`**: Reads initial `"light"` vs `"dark"` state from `document.documentElement.classList`, syncs `.light` and `localStorage.setItem("theme", theme)` on change, and exposes **`toggleTheme()`**.

### `frontend/src/hooks/useCopy.js`
- **`useCopy(resetMs = 1500)`**: Exposes `copied` and **`copy(text)`**, writing to `navigator.clipboard`, setting a timeout to clear `copied`, and cleaning up the timer on unmount.

### `frontend/src/components/Sidebar.jsx`
- **`groupByDate(conversations)`**: Buckets conversations into `Today`, `Yesterday`, `Previous 7 days`, and `Older` based on `updatedAt`, omitting empty groups.
- **`Sidebar(...)`**: Fixed slide-over drawer with mobile backdrop under `md` (`<768px`) and static left rail on desktop, with close/new-chat buttons, hover/focus delete buttons, and theme toggle.

### `frontend/src/components/ModelSelector.jsx`
- **`ModelSelector({ models, value, onChange, disabled })`**: Custom accessible listbox dropdown (`aria-haspopup="listbox"`, `role="option"`, outside `mousedown` and `Escape` listeners cleaned up on unmount), disabled while streaming.

### `frontend/src/components/ChatWindow.jsx`
- **`ChatWindow({ conversation, isStreaming, onRegenerate, onEdit, onSuggestion })`**:
  - **`scrollToBottom(behavior)`**: Scrolls the message container to `scrollHeight`.
  - **`handleScroll()`**: Checks if scroll distance from bottom is `< 80px` (`STICK_THRESHOLD`) to update `stickRef` and `showJump`.
  - Resets `stickRef` and `showJump` when switching chats (`useEffect`), follows streaming updates via `useLayoutEffect` only when stuck, renders `EmptyState` when empty, and renders a floating scroll-to-bottom button when scrolled up.

### `frontend/src/components/MessageBubble.jsx`
- **`IconButton({ label, onClick, children })`**: Accessible toolbar icon button.
- **`TypingDots()`**: Three staggered bouncing dots shown before the first streamed token arrives.
- **`UserMessage({ message, onEdit, canEdit })`**: Right-aligned rounded bubble with hover Copy/Edit controls and inline edit textarea (`Enter` submits, `Shift+Enter` adds newline, `Escape` cancels).
- **`AssistantMessage({ message, isLast, canRegenerate, onRegenerate })`**: Full-width row with avatar, `Markdown` body, blinking `.streaming-caret` while streaming, `"Generation stopped."` notice, inline error banner, Copy, Regenerate (last reply only), and model + completion token count metadata.
- **`MessageBubble`**: Dispatches by `role` and is wrapped in `React.memo` so non-streaming bubbles avoid re-rendering on each token.

### `frontend/src/components/Markdown.jsx`
- **`nodeToText(node)`**: Recursively extracts plain text from nested React elements produced by `rehype-highlight` for `CodeBlock`'s Copy button.
- **`components`**: Custom renderers for `pre` (delegates to `CodeBlock`), inline `code` pills, `a` (`target="_blank" rel="noopener noreferrer"`), and horizontally scrollable `table` wrappers.
- **`Markdown({ content })`**: Memoized `ReactMarkdown` wrapper using `remarkGfm` and `rehypeHighlight` (`{ detect: true }`) without `rehype-raw`, keeping model output XSS-safe.

### `frontend/src/components/CodeBlock.jsx`
- **`CodeBlock({ language, raw, children })`**: Renders a dark header bar displaying the detected language and a `Copy code` button wired to `useCopy`, above an `overflow-x-auto` `<pre>`.

### `frontend/src/components/EmptyState.jsx`
- **`EmptyState({ onPick })`**: Displays `"What can I help with?"` and four clickable suggestion cards (`Write code`, `Brainstorm`, `Explain`, `Draft`) that trigger `onPick(prompt)`.

### `frontend/src/components/ChatInput.jsx`
- **`ChatInput({ onSend, onStop, isStreaming, disabled, focusKey })`**:
  - Auto-sizes the `<textarea>` height up to `200px` (`MAX_HEIGHT`) and refocuses when `focusKey` changes.
  - **`submit()`**: Sends trimmed text when `canSend` is true and clears the input.
  - **`handleKeyDown(e)`**: Sends on `Enter` without `Shift` while ignoring IME composition (`e.nativeEvent.isComposing`).
  - Swaps the round Send button for a Stop button during streaming.

---

## Production Deployment Notes

1. **Frontend build:** Set `VITE_API_BASE_URL` (e.g. `https://api.example.com`) in `frontend/.env.production`, run `npm run build`, and serve `frontend/dist/` from a CDN or static host (Nginx, Cloudflare Pages, S3+CloudFront).
2. **Backend runtime:** Set `ENVIRONMENT=production` (disables `/docs`, `/redoc`, and `/openapi.json`) and set `CORS_ORIGINS` to your exact frontend origin(s). Run multiple workers:
   ```bash
   uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 2
   ```
3. **Nginx reverse proxy for SSE:** Disable response buffering on `/api/chat/stream` (the backend also sends `X-Accel-Buffering: no`):
   ```nginx
   location /api/chat/stream {
       proxy_pass http://127.0.0.1:8000;
       proxy_http_version 1.1;
       proxy_set_header Connection "";
       proxy_buffering off;
       proxy_cache off;
       proxy_read_timeout 300s;
   }
   ```
4. **Horizontal scaling:** Because `SlidingWindowRateLimiter` is in-memory per worker and conversations live in browser `localStorage`, multi-worker / multi-user production deployments should move rate limiting to **Redis** (e.g., Lua sliding-window counter), persist conversations in **Postgres** (SQLAlchemy async), and add user authentication (JWT / OAuth2).

---

## Ideas for Extending It

- **Server-side persistence & auth:** JWT authentication + PostgreSQL conversation storage with pagination.
- **Token-accurate context windowing:** Replace `MAX_HISTORY_MESSAGES` count slicing with `tiktoken`/model-aware token budgeting.
- **Tool calling & RAG:** Expose Groq OpenAI-compatible `tools` (web search, code execution, document retrieval) as structured SSE event types (`tool_call`, `tool_result`).
- **Per-chat system prompt & sampling drawer:** Surface `system_prompt`, `temperature`, and `max_tokens` controls in a UI settings popover (already supported by `ChatRequest`).
- **Automated test suite:** Add `pytest` + `httpx.AsyncClient` tests overriding `get_groq_service` and `get_settings`, plus Vitest + React Testing Library tests for `useChat` and `streamChat`.
