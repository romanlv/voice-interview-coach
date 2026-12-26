import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  isSessionName,
  type SessionListItem,
  type SessionRecord,
  toListItem,
  toSessionRecord,
} from "../../../../shared/session-record.ts";
import { readFeedback } from "./feedback.ts";
import { CANDIDATES_DIR } from "./paths.ts";
import { compareSessionFiles } from "./session-writer.ts";

/** One session from a folder of transcripts, or null if missing. `name` must be a session name. */
export async function readSessionIn(dir: string, name: string): Promise<SessionRecord | null> {
  const path = resolve(dir, `${name}.md`);
  const file = Bun.file(path);
  if (!(await file.exists())) return null;
  const [transcript, feedback] = await Promise.all([file.text(), readFeedback(path)]);
  return toSessionRecord(name, transcript, feedback);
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

export const sessionPath = (candidate: string, name: string) =>
  resolve(sessionsDir(candidate), `${name}.md`);

export const readSession = (candidate: string, name: string) =>
  readSessionIn(sessionsDir(candidate), name);

/** Newest first */
export const readSessions = (candidate: string) => readSessionsIn(sessionsDir(candidate));

export const listSessionItems = async (candidate: string): Promise<SessionListItem[]> =>
  (await readSessions(candidate)).map(toListItem);
