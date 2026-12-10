import { Code, Lightbulb, PenLine, GraduationCap } from "lucide-react";

const SUGGESTIONS = [
  { icon: Code, title: "Write code", prompt: "Write a Python function that validates an email address, with tests." },
  { icon: Lightbulb, title: "Brainstorm", prompt: "Give me 5 creative side-project ideas that use an LLM API." },
  { icon: GraduationCap, title: "Explain", prompt: "Explain how Server-Sent Events work, compared with WebSockets." },
  { icon: PenLine, title: "Draft", prompt: "Draft a polite email asking my manager for feedback on my project." },
];

export default function EmptyState({ onPick }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-4 pb-8">
      <h1 className="mb-8 text-center text-2xl font-semibold sm:text-3xl">What can I help with?</h1>
      <div className="grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
        {SUGGESTIONS.map(({ icon: Icon, title, prompt }) => (
          <button
            key={title}
            type="button"
            onClick={() => onPick(prompt)}
            className="flex items-start gap-3 rounded-2xl border border-line p-4 text-left transition hover:bg-hover"
          >
            <Icon size={18} className="mt-0.5 shrink-0 text-accent" />
            <span>
              <span className="block text-sm font-medium">{title}</span>
              <span className="mt-0.5 line-clamp-2 block text-sm text-muted">{prompt}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
