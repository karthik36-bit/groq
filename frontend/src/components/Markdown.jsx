import { memo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import CodeBlock from "./CodeBlock.jsx";

/** Recursively collect plain text from React children (highlighted code is nested spans). */
function nodeToText(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join("");
  return nodeToText(node.props?.children);
}

const components = {
  // Fenced blocks render as <pre><code class="language-x">; we replace the <pre>.
  pre({ children }) {
    const code = Array.isArray(children) ? children[0] : children;
    const className = code?.props?.className ?? "";
    const language = /language-([\w+-]+)/.exec(className)?.[1] ?? "text";
    return (
      <CodeBlock language={language} raw={nodeToText(code).replace(/\n$/, "")}>
        {/* Render the highlighted <code> directly so the inline-code styling below never applies. */}
        <code className={className}>{code?.props?.children}</code>
      </CodeBlock>
    );
  },
  // Inline `code` only (block code is rendered by `pre` above).
  code({ children }) {
    return (
      <code className="rounded-md bg-elevated px-1.5 py-0.5 font-mono text-[0.85em] before:content-none after:content-none">
        {children}
      </code>
    );
  },
  a({ children, ...props }) {
    return (
      <a {...props} target="_blank" rel="noopener noreferrer" className="text-accent underline-offset-2 hover:underline">
        {children}
      </a>
    );
  },
  table({ children }) {
    return (
      <div className="my-4 overflow-x-auto rounded-lg border border-line">
        <table className="m-0 w-full">{children}</table>
      </div>
    );
  },
};

function Markdown({ content }) {
  return (
    <div className="prose max-w-none prose-p:leading-7 prose-headings:font-semibold prose-pre:my-0 text-fg [--tw-prose-body:var(--fg)] [--tw-prose-headings:var(--fg)] [--tw-prose-bold:var(--fg)] [--tw-prose-bullets:var(--muted)] [--tw-prose-counters:var(--muted)] [--tw-prose-quotes:var(--fg)] [--tw-prose-code:var(--fg)] [--tw-prose-links:var(--accent)] [--tw-prose-hr:var(--line)] [--tw-prose-th-borders:var(--line)] [--tw-prose-td-borders:var(--line)]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: true }]]}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

// Re-render only when the text actually changes.
export default memo(Markdown);
