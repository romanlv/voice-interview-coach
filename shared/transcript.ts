import { type Facts, parseFacts } from "./facts.ts";
import type { SessionEndRequest } from "./session-params.ts";

/** YYYY-MM-DD-HHmm in the given IANA time zone, e.g. "Europe/Berlin" */
export function sessionName(startedAt: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(startedAt);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}-${get("hour")}${get("minute")}`;
}

// Names can be free text, and a line break in one would add its own frontmatter key
const oneLine = (s: string) => s.replace(/[\r\n\x85\p{Zl}\p{Zp}]+/gu, " ").trim();

const jobBlock = (text: string) => `<session-position>\n${text}\n</session-position>`;

export const hasJobText = (transcript: string) => transcript.includes("<session-position>\n");

/** Shortens a past transcript for a task that already includes the same job text. */
export const dropRepeatedJob = (transcript: string, currentJob: string) =>
  transcript.replace(jobBlock(currentJob.trim()), () => jobBlock("(the same job as now)"));

/** The transcript as markdown with YAML frontmatter. */
export function formatTranscript(
  session: Omit<SessionEndRequest, "startTime">,
  {
    startedAt,
    endedAt,
    savedJob,
  }: {
    startedAt: number;
    endedAt: number;
    /** Text of the saved position, copied so that later edits don't change old sessions */
    savedJob?: string | null;
  },
): string {
  const elapsed = Math.round((endedAt - startedAt) / 1000);

  const frontmatter = [
    "---",
    `interviewer: ${oneLine(session.interviewer)}`,
    `candidate: ${oneLine(session.candidate)}`,
    // A pasted description replaces the saved position
    session.position && !session.positionDescription
      ? `position: ${oneLine(session.position)}`
      : null,
    `mode: ${session.mode}`,
    `date: ${new Date(startedAt).toISOString()}`,
    `duration: ${Math.floor(elapsed / 60)}m ${elapsed % 60}s`,
    session.durationMinutes ? `time_limit: ${session.durationMinutes}m` : null,
    `end_reason: ${session.endReason}`,
    "---",
  ]
    .filter(Boolean)
    .join("\n");

  // Merge consecutive messages from the same role (voice transcription sends fragments)
  const merged: { role: string; lines: string[] }[] = [];
  for (const m of session.history) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) {
      last.lines.push(m.content);
    } else {
      merged.push({ role: m.role, lines: [m.content] });
    }
  }

  const transcript = merged
    .map((m) => {
      const label =
        m.role === "user" ? "Candidate" : m.role === "system" ? "System" : "Interviewer";
      return `${label}:\n${m.lines.join("\n")}`;
    })
    .join("\n\n");

  // Free text, so it stays out of the frontmatter
  const job = (session.positionDescription ?? savedJob)?.trim();
  return `${frontmatter}\n\n${job ? `${jobBlock(job)}\n\n` : ""}${transcript}\n`;
}

/** The frontmatter of a saved transcript as key-value pairs; empty if there is none. */
export const parseTranscriptHeader = (transcript: string): Facts => parseFacts(transcript).facts;
