import { realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

/** Replaces a file in one step, so a crash can't leave half of it. */
export async function writeAtomic(path: string, content: string): Promise<void> {
  // Follow a symlink instead of replacing it
  const target = await realpath(path).catch(() => path);
  const temp = join(dirname(target), `.${basename(target)}.${crypto.randomUUID()}.tmp`);
  try {
    await writeFile(temp, content);
    await rename(temp, target);
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
  }
}
