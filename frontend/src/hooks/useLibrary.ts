import { useCallback, useEffect, useRef, useState } from "react";
import {
  type CandidateRecord,
  fetchCandidate,
  fetchLibrary,
  type InterviewerItem,
  type PositionItem,
} from "../features/api/library.ts";
import { usePersistentState } from "./usePersistentState";

const POLL_MS = 4000;

interface Lists {
  candidates: string[];
  interviewers: InterviewerItem[];
  positions: PositionItem[];
}
const EMPTY: Lists = { candidates: [], interviewers: [], positions: [] };

/** Everything saved: the lists, the chosen profile and its past sessions. */
export function useLibrary() {
  const [lists, setLists] = useState(EMPTY);
  // Tells "nothing saved yet" apart from "still loading"
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setCandidate] = usePersistentState("candidate", "", String);
  const [loadedRecord, setRecord] = useState<{ candidate: string; data: CandidateRecord } | null>(
    null,
  );

  // The remembered profile may have been renamed or removed since
  const candidate = lists.candidates.includes(chosen) ? chosen : (lists.candidates[0] ?? "");
  const record = loadedRecord?.candidate === candidate ? loadedRecord.data : null;

  const fail = useCallback((err: Error) => setError(err.message), []);
  const reload = useCallback(
    () =>
      fetchLibrary().then((data) => {
        setLists(data);
        setLoaded(true);
        setError(null);
      }),
    [],
  );

  // Answers can arrive out of order when profiles are switched quickly
  const wanted = useRef(candidate);
  const reloadRecord = useCallback(async () => {
    wanted.current = candidate;
    if (!candidate) return null;
    const data = await fetchCandidate(candidate);
    if (wanted.current === candidate) setRecord({ candidate, data });
    return data;
  }, [candidate]);

  useEffect(() => {
    reload().catch(fail);
  }, [reload, fail]);
  useEffect(() => {
    reloadRecord().catch(fail);
  }, [reloadRecord, fail]);

  const unfinished = record?.sessions.some(
    (s) => s.scoreStatus === "scoring" || s.notesStatus === "updating",
  );
  useEffect(() => {
    if (!unfinished) return;
    // A failed refresh is tried again at the next tick
    const timer = setInterval(() => void reloadRecord().catch(() => {}), POLL_MS);
    return () => clearInterval(timer);
  }, [unfinished, reloadRecord]);

  const retry = useCallback(() => {
    setError(null);
    Promise.all([reload(), reloadRecord()]).catch(fail);
  }, [reload, reloadRecord, fail]);

  return {
    ...lists,
    loaded,
    error,
    retry,
    reload,
    reloadRecord,
    candidate,
    setCandidate,
    /** Null while loading */
    record,
    sessions: record?.sessions ?? [],
  };
}

export type Library = ReturnType<typeof useLibrary>;
