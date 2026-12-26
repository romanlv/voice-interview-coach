import { useEffect, useState } from "react";
import { useApp } from "./useApp";

export interface Draft {
  /** Something was typed that isn't saved */
  dirty: boolean;
  /** It was typed earlier, before leaving the page */
  restored: boolean;
  clear: () => void;
}

/**
 * What is typed in a form, kept until it is saved or discarded. The form is part of the page, so
 * Back or a link can close it at any time; opening it again brings the text back.
 */
export function useDraft<T>(key: string, saved: () => T) {
  const { drafts } = useApp();
  const [initial] = useState(saved);
  const [restored] = useState(() => drafts.has(key));
  const [value, setValue] = useState(() => (drafts.get(key) as T | undefined) ?? initial);
  const dirty = JSON.stringify(value) !== JSON.stringify(initial);
  useEffect(() => {
    if (dirty) drafts.set(key, value);
    else drafts.delete(key);
  }, [drafts, key, value, dirty]);
  const draft: Draft = { dirty, restored: restored && dirty, clear: () => drafts.delete(key) };
  return [value, setValue, draft] as const;
}
