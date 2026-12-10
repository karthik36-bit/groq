import { useCallback, useEffect, useRef, useState } from "react";

/** Copy text to the clipboard and expose a temporary `copied` flag for UI feedback. */
export function useCopy(resetMs = 1500) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(
    async (text) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), resetMs);
      } catch {
        /* clipboard blocked (e.g. non-HTTPS origin) */
      }
    },
    [resetMs]
  );

  return { copied, copy };
}
