import { useEffect, useState } from "react";
import { type Catalog, fetchCatalog } from "../features/api/client";

const EMPTY: Catalog = { candidates: [], interviewers: [], positions: [] };

export function useConfigOptions(): Catalog & { error: string | null } {
  const [catalog, setCatalog] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchCatalog()
      .then(setCatalog)
      .catch((err: Error) => setError(err.message));
  }, []);

  return { ...catalog, error };
}
