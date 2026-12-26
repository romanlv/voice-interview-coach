import { fetchSpace } from "../features/api/space.ts";
import { allowance } from "../lib/allowance";
import { useApp } from "./useApp";
import { useLoad } from "./useLoad";

/** What is left to use online; null in the local version. Asked again after every call. */
export function useAllowance() {
  const { online, library } = useApp();
  const space = useLoad(
    () => (online ? fetchSpace() : Promise.resolve(null)),
    String(library.sessions.length),
  );
  return allowance(space.data ?? null);
}
