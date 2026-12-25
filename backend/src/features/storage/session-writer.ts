import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import type { SessionSummary } from "../llm/output.ts";
import type { SessionEndRequest } from "../session/params.ts";
import { CANDIDATES_DIR } from "./paths.ts";

const pad = (n: number) => String(n).padStart(2, "0");

// Filenames are YYYY-MM-DD-HHmm[-N].md. Compare without ".md" so a same-minute "-N" suffix
// sorts after its base name.
const stem = (name: string) => name.slice(0, -".md".length);
export const compareSessionFiles = (a: string, b: string) => (stem(a) < stem(b) ? -1 : 1);

/** Writes the transcript as markdown with YAML frontmatter; returns the file path. */
export async function saveSession(data: SessionEndRequest): Promise<string> {
  const dir = resolve(CANDIDATES_DIR, data.candidate, "sessions");
  await mkdir(dir, { recursive: true });

  const date = new Date(data.startTime);
  const base = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;

  const elapsed = Math.round((Date.now() - data.startTime) / 1000);
  const elapsedMin = Math.floor(elapsed / 60);
  const elapsedSec = elapsed % 60;

  // Values are validated slugs/enums (see params.ts), so they can't inject extra YAML keys
  const frontmatter = [
    "---",
    `interviewer: ${data.interviewer}`,
    `candidate: ${data.candidate}`,
    data.position ? `position: ${data.position}` : null,
    `mode: ${data.mode}`,
    `date: ${date.toISOString()}`,
    `duration: ${elapsedMin}m ${elapsedSec}s`,
    data.durationMinutes ? `time_limit: ${data.durationMinutes}m` : null,
    `end_reason: ${data.endReason}`,
    "---",
  ]
    .filter(Boolean)
    .join("\n");

  // Merge consecutive messages from the same role (voice transcription sends fragments)
  const merged: { role: string; lines: string[] }[] = [];
  for (const m of data.history) {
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
  const pastedPosition = data.positionDescription
    ? `<session-position>\n${data.positionDescription.trim()}\n</session-position>\n\n`
    : "";
  const content = `${frontmatter}\n\n${pastedPosition}${transcript}\n`;
  // Two sessions started in the same minute must not overwrite each other
  let path = resolve(dir, `${base}.md`);
  // oxlint-disable-next-line no-await-in-loop -- each probe depends on the previous one
  for (let n = 2; await Bun.file(path).exists(); n++) {
    path = resolve(dir, `${base}-${n}.md`);
  }
  await Bun.write(path, content);
  return path;
}

/** Writes the feedback next to its transcript, as the same name with .json. */
export async function saveSummary(sessionFile: string, summary: SessionSummary): Promise<void> {
  await Bun.write(`${stem(sessionFile)}.json`, `${JSON.stringify(summary, null, 2)}\n`);
}
