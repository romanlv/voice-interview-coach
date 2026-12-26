import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** Loads something when `key` changes. An answer for an earlier key is dropped. */
export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({
    key,
    data: null,
    error: null,
  });
  const loadRef = useRef(load);
  const latest = useRef(0);
  useLayoutEffect(() => {
    loadRef.current = load;
  });

  const run = useCallback(() => {
    const request = ++latest.current;
    loadRef.current().then(
      (data) => request === latest.current && setState({ key, data, error: null }),
      (err: Error) =>
        request === latest.current && setState({ key, data: null, error: err.message }),
    );
  }, [key]);
  useEffect(run, [run]);

  const reload = () => {
    setState({ key, data: null, error: null });
    run();
  };
  const current = state.key === key;
  return { data: current ? state.data : null, error: current ? state.error : null, reload };
}
