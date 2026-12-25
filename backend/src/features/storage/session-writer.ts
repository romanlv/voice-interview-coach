import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import type { SessionSummary } from "../../../../shared/output.ts";
import type { SessionEndRequest } from "../../../../shared/session-params.ts";
import { formatTranscript, sessionName } from "../../../../shared/transcript.ts";
import { CANDIDATES_DIR } from "./paths.ts";

// Filenames are YYYY-MM-DD-HHmm[-N].md. Compare without ".md" so a same-minute "-N" suffix
// sorts after its base name.
const stem = (name: string) => name.slice(0, -".md".length);
export const compareSessionFiles = (a: string, b: string) => (stem(a) < stem(b) ? -1 : 1);

/** Writes the transcript as markdown with YAML frontmatter; returns the file path. */
export async function saveSession(data: SessionEndRequest): Promise<string> {
  const dir = resolve(CANDIDATES_DIR, data.candidate, "sessions");
  await mkdir(dir, { recursive: true });

  const { startTime: startedAt } = data;
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const base = sessionName(startedAt, timeZone);
  const content = formatTranscript(data, { startedAt, endedAt: Date.now() });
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
