import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { type SessionSummary, toSessionSummary } from "../../../../shared/output.ts";
import {
  isSessionName,
  type SessionListItem,
  type SessionRecord,
  toListItem,
  toSessionRecord,
} from "../../../../shared/session-record.ts";
import { CANDIDATES_DIR } from "./paths.ts";
import { compareSessionFiles } from "./session-writer.ts";

/** Null when there is no feedback file, or it can't be used */
async function readSummary(path: string): Promise<SessionSummary | null> {
  try {
    return toSessionSummary(await Bun.file(path).json());
  } catch {
    return null;
  }
}

/** One session from a folder of transcripts, or null if missing. `name` must be a session name. */
export async function readSessionIn(dir: string, name: string): Promise<SessionRecord | null> {
  const file = Bun.file(resolve(dir, `${name}.md`));
  if (!(await file.exists())) return null;
  const [transcript, summary] = await Promise.all([
    file.text(),
    readSummary(resolve(dir, `${name}.json`)),
  ]);
  return toSessionRecord(name, transcript, summary);
}

/** Every session in a folder, newest first. Other files, such as the user's own notes, are left out. */
export async function readSessionsIn(dir: string): Promise<SessionRecord[]> {
  const files = await readdir(dir).catch((err: NodeJS.ErrnoException): string[] => {
    if (err.code === "ENOENT") return [];
    throw err;
  });
  const names = files
    .filter((f) => f.endsWith(".md"))
    .toSorted(compareSessionFiles)
    .toReversed()
    .map((f) => f.slice(0, -".md".length))
    .filter(isSessionName);
  const records = await Promise.all(names.map((name) => readSessionIn(dir, name)));
  return records.filter((r) => r !== null);
}

// The candidate and session names are validated by the caller, so these can't leave data/
const sessionsDir = (candidate: string) => resolve(CANDIDATES_DIR, candidate, "sessions");

export const readSession = (candidate: string, name: string) =>
  readSessionIn(sessionsDir(candidate), name);

export const listSessionItems = async (candidate: string): Promise<SessionListItem[]> =>
  (await readSessionsIn(sessionsDir(candidate))).map(toListItem);
