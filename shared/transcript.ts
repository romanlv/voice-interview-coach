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

/** The transcript as markdown with YAML frontmatter. */
export function formatTranscript(
  session: Omit<SessionEndRequest, "startTime">,
  { startedAt, endedAt }: { startedAt: number; endedAt: number },
): string {
  const elapsed = Math.round((endedAt - startedAt) / 1000);

  const frontmatter = [
    "---",
    `interviewer: ${oneLine(session.interviewer)}`,
    `candidate: ${oneLine(session.candidate)}`,
    session.position ? `position: ${oneLine(session.position)}` : null,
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
  const pastedPosition = session.positionDescription
    ? `<session-position>\n${session.positionDescription.trim()}\n</session-position>\n\n`
    : "";
  return `${frontmatter}\n\n${pastedPosition}${transcript}\n`;
}

/** The frontmatter of a saved transcript as key-value pairs; empty if there is none. */
export function parseTranscriptHeader(transcript: string): Partial<Record<string, string>> {
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(transcript)?.[1] ?? "";
  const pairs: [string, string][] = [];
  for (const line of header.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) pairs.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return Object.fromEntries(pairs);
}
