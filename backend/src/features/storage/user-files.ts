import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { ReadableFile, UserFile } from "../../../../shared/file-params.ts";
import { CANDIDATES_DIR, POSITIONS_DIR } from "./paths.ts";

// Names are validated in shared/file-params.ts, so these can't leave data/
const toPath = (file: ReadableFile) =>
  file.kind === "position"
    ? resolve(POSITIONS_DIR, `${file.position}.md`)
    : resolve(CANDIDATES_DIR, file.candidate, `${file.kind}.md`);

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
