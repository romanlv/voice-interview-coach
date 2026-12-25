import type { SessionSummary } from "./output.ts";
import { parseTranscriptHeader } from "./transcript.ts";

/** One past session in a list */
export interface SessionListItem {
  /** YYYY-MM-DD-HHmm[-N] */
  name: string;
  /** ISO start time; null if the transcript doesn't say */
  date: string | null;
  interviewer: string | null;
  /** Null when the session has no saved feedback */
  score: number | null;
}

/** One past session, opened */
export interface SessionRecord extends SessionListItem {
  /** Markdown with frontmatter, as saved */
  transcript: string;
  summary: SessionSummary | null;
}

/** Strict, because the local server builds a file path from it */
export const isSessionName = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}-\d{4}(-\d{1,3})?$/.test(s);

export function toSessionRecord(
  name: string,
  transcript: string,
  summary: SessionSummary | null,
): SessionRecord {
  const { date, interviewer } = parseTranscriptHeader(transcript);
  return {
    name,
    date: date && !Number.isNaN(Date.parse(date)) ? date : null,
    interviewer: interviewer || null,
    score: summary?.score ?? null,
    transcript,
    summary,
  };
}

export const toListItem = ({ name, date, interviewer, score }: SessionRecord): SessionListItem => ({
  name,
  date,
  interviewer,
  score,
});
