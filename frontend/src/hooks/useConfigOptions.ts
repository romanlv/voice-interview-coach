import { useCallback, useEffect, useState } from "react";
import { type Catalog, fetchCatalog } from "../features/api/client";

const EMPTY: Catalog = { candidates: [], interviewers: [], positions: [] };

export function useConfigOptions() {
  const [catalog, setCatalog] = useState(EMPTY);
  // Tells "nothing saved yet" apart from "still loading"
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onLoaded = useCallback((next: Catalog) => {
    setCatalog(next);
    setLoaded(true);
    setError(null);
  }, []);
  const onFailed = useCallback((err: Error) => setError(err.message), []);

  useEffect(() => {
    fetchCatalog().then(onLoaded).catch(onFailed);
  }, [onLoaded, onFailed]);

  const reload = useCallback(
    () => fetchCatalog().then(onLoaded).catch(onFailed),
    [onLoaded, onFailed],
  );

  return { ...catalog, loaded, error, reload };
}
