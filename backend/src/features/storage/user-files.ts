import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { DocumentStatus } from "../../../../shared/documents.ts";
import { setFacts } from "../../../../shared/facts.ts";
import type { ArchivableFile, ReadableFile, UserFile } from "../../../../shared/file-params.ts";
import { writeAtomic } from "./atomic-write.ts";
import { CANDIDATES_DIR, INTERVIEWERS_DIR, POSITIONS_DIR } from "./paths.ts";

// Names are validated in shared/file-params.ts, so these can't leave data/
function toPath(file: ReadableFile): string {
  if (file.kind === "position") return resolve(POSITIONS_DIR, `${file.position}.md`);
  if (file.kind === "interviewer") return resolve(INTERVIEWERS_DIR, `${file.interviewer}.md`);
  return resolve(CANDIDATES_DIR, file.candidate, `${file.kind}.md`);
}

export async function readUserFile(file: ReadableFile): Promise<string | null> {
  const f = Bun.file(toPath(file));
  return (await f.exists()) ? f.text() : null;
}

/** Returns false, leaving the file alone, if it exists and `overwrite` is off. */
export async function writeUserFile(
  file: UserFile,
  content: string,
  { overwrite }: { overwrite: boolean },
): Promise<boolean> {
  const path = toPath(file);
  await mkdir(dirname(path), { recursive: true });
  try {
    await writeFile(path, content, { flag: overwrite ? "w" : "wx" });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  }
}

/** Changes only the status line of a file; false if the file doesn't exist. */
export async function setFileStatus(
  file: ArchivableFile,
  status: DocumentStatus,
): Promise<boolean> {
  const path = toPath(file);
  const bytes = await readFile(path).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (!bytes) return false;
  // Strict, so that text in another encoding is refused rather than damaged
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  await writeAtomic(path, setFacts(text, { status }));
  return true;
}

/** Replaces the coach's notes and keeps the version before as a hidden file. */
export async function saveProfile(candidate: string, content: string): Promise<void> {
  const path = toPath({ kind: "profile", candidate });
  const previous = Bun.file(path);
  if (await previous.exists()) {
    await writeAtomic(resolve(dirname(path), ".profile.previous.md"), await previous.text());
  }
  await writeAtomic(path, content);
}
