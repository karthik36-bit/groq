import { Check, Copy } from "lucide-react";
import { useCopy } from "../hooks/useCopy.js";

/** Code block with a language label and a copy button (ChatGPT style). */
export default function CodeBlock({ language, raw, children }) {
  const { copied, copy } = useCopy();

  return (
    <div className="not-prose my-4 overflow-hidden rounded-xl border border-line bg-[#0d0d0d]">
      <div className="flex items-center justify-between bg-[#2f2f2f] px-4 py-2 text-xs text-[#b4b4b4]">
        <span className="font-mono">{language}</span>
        <button
          type="button"
          onClick={() => copy(raw)}
          className="flex items-center gap-1.5 rounded px-1.5 py-0.5 transition hover:bg-white/10 hover:text-white"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-[13px] leading-6 text-[#e6e6e6]">{children}</pre>
    </div>
  );
}
