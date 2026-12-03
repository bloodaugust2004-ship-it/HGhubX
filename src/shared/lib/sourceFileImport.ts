import { useEffect, useState } from "react";

/** A JSON source file read by the Android shell and waiting for UI confirmation. */
export interface PendingSourceFile {
  id: string;
  name: string;
  input: string;
  error: string;
}

declare global {
  interface Window {
    __HG_SOURCE_IMPORT__?: {
      peek: () => string | null;
      ack: (id: string) => void;
    };
  }
}

function readPending(): PendingSourceFile | null {
  try {
    const raw = window.__HG_SOURCE_IMPORT__?.peek();
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const item = value as Record<string, unknown>;
    if (typeof item.id !== "string" || item.id.length === 0) return null;
    if (typeof item.name !== "string" || typeof item.input !== "string" || typeof item.error !== "string") return null;
    return { id: item.id, name: item.name, input: item.input, error: item.error };
  } catch {
    return null;
  }
}

/**
 * Reads the native FIFO without consuming it. The native queue only removes an item after
 * `ack`, so a startup gate, reload, or Activity recreation cannot lose an incoming file.
 */
export function usePendingSourceFile(): [PendingSourceFile | null, (id: string) => void] {
  const [pending, setPending] = useState<PendingSourceFile | null>(null);

  useEffect(() => {
    const refresh = () => {
      const next = readPending();
      setPending(next);
    };
    const onVisible = () => { if (!document.hidden) refresh(); };
    const poll = window.setInterval(refresh, 3000);
    window.addEventListener("hg:source-file", refresh);
    document.addEventListener("visibilitychange", onVisible);
    refresh();
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("hg:source-file", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const acknowledge = (id: string) => {
    try { window.__HG_SOURCE_IMPORT__?.ack(id); } catch { /* bridge may disappear during teardown */ }
    setPending(readPending());
  };

  return [pending, acknowledge];
}
