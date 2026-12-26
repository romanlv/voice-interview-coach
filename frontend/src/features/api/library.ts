import type {
  DocumentStatus,
  InterviewerItem,
  PositionItem,
} from "../../../../shared/documents.ts";
import type { SessionListItem, SessionRecord } from "../../../../shared/session-record.ts";
import { ApiError, requestJson, sendJson } from "./request.ts";

// Everything saved for the user: profiles, positions, interviewers, notes and past sessions

const TIMEOUT_MS = 15_000;

export type { InterviewerItem, PositionItem };

export type SessionItem = SessionListItem;
export type SavedSession = SessionRecord;

export interface CandidateRecord {
  hasResume: boolean;
  hasProfile: boolean;
  /** Newest first */
  sessions: SessionItem[];
}

const get = <T>(path: string, action: string) =>
  requestJson<T>(`api/${path}`, {}, TIMEOUT_MS, action);
const id = encodeURIComponent;

export async function fetchLibrary() {
  const [candidates, interviewers, positions] = await Promise.all([
    get<string[]>("candidates", "Loading profiles"),
    get<InterviewerItem[]>("interviewers", "Loading interviewers"),
    get<PositionItem[]>("positions", "Loading positions"),
  ]);
  return { candidates, interviewers, positions };
}

export const fetchCandidate = (candidate: string) =>
  get<CandidateRecord>(`candidates/${id(candidate)}`, "Loading your sessions");

export const fetchSession = (candidate: string, name: string) =>
  get<SavedSession>(`candidates/${id(candidate)}/sessions/${id(name)}`, "Opening the session");

/** Scores a session again, or updates the notes from it, whichever failed. */
export const retrySession = (candidate: string, name: string) =>
  sendJson(
    "POST",
    `api/candidates/${id(candidate)}/sessions/${id(name)}/retry`,
    {},
    TIMEOUT_MS,
    "Trying again",
  );

/** A saved text file */
export type Doc =
  | { kind: "resume" | "notes"; candidate: string }
  | { kind: "position" | "interviewer"; id: string };

const docPath = (doc: Doc) => {
  switch (doc.kind) {
    case "resume":
      return `files/candidates/${id(doc.candidate)}/resume.md`;
    case "notes":
      return `files/candidates/${id(doc.candidate)}/profile.md`;
    case "position":
      return `files/positions/${id(doc.id)}.md`;
    case "interviewer":
      return `files/interviewers/${id(doc.id)}.md`;
  }
};

export const readDoc = async (doc: Doc) =>
  (await get<{ content: string }>(docPath(doc), "Opening the file")).content;

/** Creates the file; false if the name is taken. */
export async function createDoc(doc: Doc, content: string): Promise<boolean> {
  try {
    await sendJson("POST", `api/${docPath(doc)}`, { content }, TIMEOUT_MS, "Saving");
    return true;
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) return false;
    throw err;
  }
}

export const replaceDoc = (doc: Doc, content: string) =>
  sendJson("PUT", `api/${docPath(doc)}`, { content }, TIMEOUT_MS, "Saving");

export const setStatus = (
  kind: "positions" | "interviewers",
  itemId: string,
  status: DocumentStatus,
) =>
  sendJson(
    "PATCH",
    `api/${kind}/${id(itemId)}`,
    { status },
    TIMEOUT_MS,
    status === "archived" ? "Archiving" : "Restoring",
  );
