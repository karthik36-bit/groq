import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

/** Header dropdown listing the models the backend allows. */
export default function ModelSelector({ models, value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const current = models.find((m) => m.id === value);

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled || models.length === 0}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-lg font-medium transition hover:bg-hover disabled:opacity-60"
      >
        {current?.label ?? "Loading models…"}
        <ChevronDown size={16} className="text-muted" />
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute left-0 top-full z-50 mt-1 w-64 rounded-2xl border border-line bg-elevated p-1.5 shadow-xl"
        >
          {models.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                role="option"
                aria-selected={m.id === value}
                onClick={() => {
                  onChange(m.id);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm hover:bg-hover"
              >
                <span>
                  <span className="block font-medium">{m.label}</span>
                  <span className="block text-xs text-muted">{m.id}</span>
                </span>
                {m.id === value && <Check size={16} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
