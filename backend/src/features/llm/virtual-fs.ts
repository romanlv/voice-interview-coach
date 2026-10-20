import { readdir } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { DATA_DIR } from "../storage/paths.ts";
import { compareSessionFiles } from "../storage/session-writer.ts";

// Agents see data/ as "/" — these helpers translate between the two views

export const toVirtualPath = (absolutePath: string) =>
  "/" + relative(DATA_DIR, absolutePath).split("\\").join("/");

const toRealPath = (virtualPath: string) => resolve(DATA_DIR, `.${virtualPath}`);

/** A file wrapped in a <file> tag for the task message, so the agent needn't fetch it with a tool. */
export async function fileSection(virtualPath: string): Promise<string> {
  const file = Bun.file(toRealPath(virtualPath));
  if (!(await file.exists())) return `<file path="${virtualPath}" missing="true" />`;
  return `<file path="${virtualPath}">\n${(await file.text()).trim()}\n</file>`;
}

/** Session filenames, oldest first. */
export async function listSessions(virtualDir: string): Promise<string[]> {
  const names = await readdir(toRealPath(virtualDir)).catch(() => []);
  return names.filter((n) => n.endsWith(".md")).toSorted(compareSessionFiles);
}

export async function writeFile(virtualPath: string, content: string): Promise<void> {
  await Bun.write(toRealPath(virtualPath), content);
}
