import { readdir, realpath } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { DATA_DIR } from "../storage/paths.ts";
import { compareSessionFiles } from "../storage/session-writer.ts";

// Agents see data/ as "/" — these helpers translate between the two views

export const toVirtualPath = (absolutePath: string) =>
  "/" + relative(DATA_DIR, absolutePath).split("\\").join("/");

const isInside = (root: string, path: string) => path === root || path.startsWith(root + sep);

/** Maps "/x/y" to data/x/y; anything that would land outside data/ (e.g. "/../..") is rejected. */
function toRealPath(virtualPath: string): string {
  const real = resolve(DATA_DIR, `.${virtualPath.startsWith("/") ? "" : "/"}${virtualPath}`);
  if (!isInside(DATA_DIR, real)) throw new Error(`Path outside the data directory: ${virtualPath}`);
  return real;
}

/** Like toRealPath, but also refuses symlinks leading out of data/; null if the path is missing. */
async function toAgentPath(virtualPath: string): Promise<string | null> {
  const target = await realpath(toRealPath(virtualPath)).catch(() => null);
  if (target && !isInside(await realpath(DATA_DIR), target)) {
    throw new Error(`Path outside the data directory: ${virtualPath}`);
  }
  return target;
}

/** A file wrapped in a <file> tag for the task message, so the agent needn't fetch it with a tool. */
export async function fileSection(virtualPath: string): Promise<string> {
  const file = Bun.file(toRealPath(virtualPath));
  if (!(await file.exists())) return `<file path="${virtualPath}" missing="true" />`;
  return `<file path="${virtualPath}">\n${(await file.text()).trim()}\n</file>`;
}

/** File contents, or null if missing. For agent file tools. */
export async function readVirtualFile(virtualPath: string): Promise<string | null> {
  const path = await toAgentPath(virtualPath);
  if (!path) return null;
  const file = Bun.file(path);
  return (await file.exists()) ? file.text() : null;
}

/** Directory entries, directories suffixed with "/", or null if the directory is missing. */
export async function listVirtualDir(virtualPath: string): Promise<string[] | null> {
  const path = await toAgentPath(virtualPath);
  if (!path) return null;
  const entries = await readdir(path, { withFileTypes: true }).catch(() => null);
  if (!entries) return null;
  return entries
    .filter((e) => !e.name.startsWith("."))
    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
    .toSorted();
}

/** Session filenames, oldest first. */
export async function listSessions(virtualDir: string): Promise<string[]> {
  const names = await readdir(toRealPath(virtualDir)).catch(() => []);
  return names.filter((n) => n.endsWith(".md")).toSorted(compareSessionFiles);
}

export async function writeFile(virtualPath: string, content: string): Promise<void> {
  await Bun.write(toRealPath(virtualPath), content);
}
