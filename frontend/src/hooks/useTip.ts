import { fetchSession, type SessionItem } from "../features/api/library.ts";
import { useApp } from "./useApp";
import { useLoad } from "./useLoad";

/** What to work on: the first next step from the latest scored one of these sessions */
export function useTip(sessions: SessionItem[]): string | null {
  const { candidate } = useApp().library;
  const latest = sessions.find((s) => s.score !== null)?.name;
  const session = useLoad(
    () => (latest ? fetchSession(candidate, latest) : Promise.resolve(null)),
    `${candidate}/${latest}`,
  );
  return session.data?.summary?.nextSteps[0] ?? null;
}
