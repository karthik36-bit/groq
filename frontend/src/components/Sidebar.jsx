import { MessageSquare, Moon, PanelLeftClose, SquarePen, Sun, Trash2 } from "lucide-react";

const DAY = 86_400_000;

/** Bucket chats into ChatGPT-style date groups. */
function groupByDate(conversations) {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const groups = { Today: [], Yesterday: [], "Previous 7 days": [], Older: [] };
  for (const c of conversations) {
    if (c.updatedAt >= startOfToday) groups.Today.push(c);
    else if (c.updatedAt >= startOfToday - DAY) groups.Yesterday.push(c);
    else if (c.updatedAt >= startOfToday - 7 * DAY) groups["Previous 7 days"].push(c);
    else groups.Older.push(c);
  }
  return Object.entries(groups).filter(([, items]) => items.length > 0);
}

export default function Sidebar({ open, onClose, conversations, activeId, onNewChat, onSelect, onDelete, theme, onToggleTheme }) {
  return (
    <>
      {/* Mobile backdrop */}
      {open && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={onClose} aria-hidden="true" />}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col bg-surface transition-transform duration-200 md:static md:z-auto ${
          open ? "translate-x-0" : "-translate-x-full md:hidden"
        }`}
      >
        <div className="flex items-center justify-between p-2">
          <button type="button" onClick={onClose} aria-label="Close sidebar" className="rounded-lg p-2 text-muted hover:bg-hover hover:text-fg">
            <PanelLeftClose size={20} />
          </button>
          <button type="button" onClick={onNewChat} aria-label="New chat" className="rounded-lg p-2 text-muted hover:bg-hover hover:text-fg">
            <SquarePen size={20} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-2 pb-2">
          {conversations.length === 0 && <p className="px-3 py-6 text-sm text-muted">No conversations yet.</p>}

          {groupByDate(conversations).map(([label, items]) => (
            <div key={label} className="mb-4">
              <h3 className="px-3 pb-1 pt-2 text-xs font-medium text-muted">{label}</h3>
              <ul>
                {items.map((c) => (
                  <li key={c.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => onSelect(c.id)}
                      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 pr-9 text-left text-sm transition ${
                        c.id === activeId ? "bg-hover" : "hover:bg-hover"
                      }`}
                    >
                      <MessageSquare size={15} className="shrink-0 text-muted" />
                      <span className="truncate">{c.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(c.id)}
                      aria-label={`Delete ${c.title}`}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted opacity-0 transition hover:text-red-400 focus:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-line p-2">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-hover"
          >
            {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            {theme === "dark" ? "Light mode" : "Dark mode"}
          </button>
        </div>
      </aside>
    </>
  );
}
