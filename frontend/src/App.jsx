import { useState } from "react";
import { AlertCircle, PanelLeft, SquarePen } from "lucide-react";
import Sidebar from "./components/Sidebar.jsx";
import ChatWindow from "./components/ChatWindow.jsx";
import ChatInput from "./components/ChatInput.jsx";
import ModelSelector from "./components/ModelSelector.jsx";
import { useChat } from "./hooks/useChat.js";
import { useModels } from "./hooks/useModels.js";
import { useTheme } from "./hooks/useTheme.js";

const isMobile = () => window.innerWidth < 768;

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const { models, model, setModel, loadError } = useModels();
  const chat = useChat({ model });
  const [sidebarOpen, setSidebarOpen] = useState(() => !isMobile());

  // On phones the sidebar is an overlay, so close it after any navigation.
  const closeOnMobile = () => isMobile() && setSidebarOpen(false);

  return (
    <div className="flex h-full overflow-hidden bg-app text-fg">
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        conversations={chat.conversations}
        activeId={chat.activeId}
        onNewChat={() => {
          chat.newChat();
          closeOnMobile();
        }}
        onSelect={(id) => {
          chat.selectChat(id);
          closeOnMobile();
        }}
        onDelete={chat.deleteChat}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-1 px-2">
          {!sidebarOpen && (
            <>
              <button type="button" onClick={() => setSidebarOpen(true)} aria-label="Open sidebar" className="rounded-lg p-2 text-muted hover:bg-hover hover:text-fg">
                <PanelLeft size={20} />
              </button>
              <button type="button" onClick={chat.newChat} aria-label="New chat" className="rounded-lg p-2 text-muted hover:bg-hover hover:text-fg">
                <SquarePen size={20} />
              </button>
            </>
          )}
          <ModelSelector models={models} value={model} onChange={setModel} disabled={chat.isStreaming} />
        </header>

        {loadError && (
          <div className="mx-auto mt-2 flex w-full max-w-3xl items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-400">
            <AlertCircle size={16} />
            Can't reach the backend ({loadError}). Is FastAPI running on port 8000?
          </div>
        )}

        <ChatWindow
          conversation={chat.activeConversation}
          isStreaming={chat.isStreaming}
          onRegenerate={chat.regenerate}
          onEdit={chat.editMessage}
          onSuggestion={chat.sendMessage}
        />

        <ChatInput
          onSend={chat.sendMessage}
          onStop={chat.stop}
          isStreaming={chat.isStreaming}
          disabled={!model}
          focusKey={chat.activeId}
        />
      </main>
    </div>
  );
}
