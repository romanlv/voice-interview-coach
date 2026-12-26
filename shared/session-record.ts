import { type SessionSummary, toSessionSummary } from "./output.ts";
import { MODES, type Mode } from "./session-params.ts";
import { parseTranscriptHeader } from "./transcript.ts";

/** "too_short": the call had too little to judge, so there will never be a score */
export type ScoreStatus = "scoring" | "done" | "failed" | "too_short";
export type NotesStatus = "updating" | "done" | "failed";

/** What is saved about a session's score, and about the update of the coach's notes after it */
export interface Feedback {
  /** Null when nothing is recorded */
  scoreStatus: ScoreStatus | null;
  /** Null until the score is done */
  notesStatus: NotesStatus | null;
  summary: SessionSummary | null;
}

export const NO_FEEDBACK: Feedback = { scoreStatus: null, notesStatus: null, summary: null };

/**
 * Reads the JSON file next to a transcript. Unless the work is still `running`, a leftover
 * "scoring" or "updating" means the server stopped halfway, so it counts as failed.
 */
export function parseFeedback(raw: unknown, running: boolean): Feedback {
  if (typeof raw !== "object" || raw === null) return NO_FEEDBACK;
  const { scoreStatus, notesStatus } = raw as Record<string, unknown>;
  let summary: SessionSummary | null = null;
  try {
    summary = toSessionSummary(raw);
  } catch {
    // No usable feedback in it
  }
  if (scoreStatus === undefined) {
    // From before statuses were saved
    return summary ? { scoreStatus: "done", notesStatus: "done", summary } : NO_FEEDBACK;
  }
  if (scoreStatus === "too_short") return { ...NO_FEEDBACK, scoreStatus };
  if (scoreStatus !== "done" || !summary) {
    const scoring = scoreStatus === "scoring" && running;
    return { ...NO_FEEDBACK, scoreStatus: scoring ? "scoring" : "failed" };
  }
  const updating = notesStatus === "updating" && running;
  return {
    scoreStatus: "done",
    notesStatus: updating ? "updating" : notesStatus === "done" ? "done" : "failed",
    summary,
  };
}

/** The JSON file's content: the statuses, then the feedback's own fields. */
export const formatFeedback = ({ summary, ...statuses }: Feedback): string =>
  `${JSON.stringify({ ...statuses, ...summary }, null, 2)}\n`;

/** One past session in a list */
export interface SessionListItem {
  /** YYYY-MM-DD-HHmm[-N] */
  name: string;
  /** ISO start time; null if the transcript doesn't say */
  date: string | null;
  interviewer: string | null;
  /** The saved job's id; null without one, or for a pasted description */
  position: string | null;
  mode: Mode | null;
  scoreStatus: ScoreStatus | null;
  notesStatus: NotesStatus | null;
  /** Null when the session has no saved feedback */
  score: number | null;
  /** The feedback's short overall assessment */
  summaryText: string | null;
}

/** One past session, opened */
export interface SessionRecord extends SessionListItem {
  /** Markdown with frontmatter, as saved */
  transcript: string;
  summary: SessionSummary | null;
  /** Something failed and can be tried again: online once per session, locally any number of times */
  canRetry: boolean;
}

/** Strict, because the local server builds a file path from it */
export const isSessionName = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}-\d{4}(-\d{1,3})?$/.test(s);

export function toSessionRecord(
  name: string,
  transcript: string,
  { scoreStatus, notesStatus, summary }: Feedback,
): SessionRecord {
  const { date, interviewer, position, mode } = parseTranscriptHeader(transcript);
  return {
    name,
    date: date && !Number.isNaN(Date.parse(date)) ? date : null,
    interviewer: interviewer || null,
    position: position || null,
    mode: MODES.find((m) => m === mode) ?? null,
    scoreStatus,
    notesStatus,
    score: summary?.score ?? null,
    summaryText: summary?.summary || null,
    transcript,
    summary,
    canRetry: canRetry({ scoreStatus, notesStatus }),
  };
}

export const canRetry = (s: Pick<SessionListItem, "scoreStatus" | "notesStatus">): boolean =>
  s.scoreStatus === "failed" || s.notesStatus === "failed";

/** The record without its long texts */
export function toListItem(record: SessionRecord): SessionListItem {
  const { transcript: _transcript, summary: _summary, canRetry: _, ...item } = record;
  return item;
}
