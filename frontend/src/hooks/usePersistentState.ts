import { useCallback, useState } from "react";

/** useState mirrored to localStorage under `key`, stored as serialize(value). */
export function usePersistentState<T>(
  key: string,
  defaultValue: T,
  parse: (raw: string) => T,
  serialize: (value: T) => string = String,
) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? defaultValue : parse(raw);
    } catch {
      // Storage blocked (privacy mode, sandboxed iframe)
      return defaultValue;
    }
  });

  const set = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, serialize(next));
      } catch {
        // Not persisted, but still works for this page load
      }
    },
    [key, serialize],
  );

  return [value, set] as const;
}
