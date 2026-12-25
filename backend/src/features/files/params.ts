import { isSlug } from "../session/params.ts";

// Request rules for /api/files. No file-system or Bun calls here, so any server can reuse them.

/** The files a user writes. The profile and sessions are the app's own and can't be set here. */
export type UserFile =
  | { kind: "resume"; candidate: string }
  | { kind: "position"; position: string };

export const MAX_FILE_CHARS = 100_000;
const MAX_NAME_CHARS = 80;

const isName = (s: string | undefined): s is string =>
  isSlug(s) && s.length <= MAX_NAME_CHARS && s === s.trim();

/** "candidates/{name}/resume.md" or "positions/{name}.md", URL-encoded; null for anything else. */
export function parseFilePath(encodedPath: string): UserFile | null {
  let parts: string[];
  try {
    parts = encodedPath.split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  const [dir, name, file] = parts;
  if (dir === "candidates" && parts.length === 3 && file === "resume.md" && isName(name)) {
    return { kind: "resume", candidate: name };
  }
  if (dir === "positions" && parts.length === 2 && name?.endsWith(".md")) {
    const position = name.slice(0, -".md".length);
    if (isName(position)) return { kind: "position", position };
  }
  return null;
}

/** The text to save, or why it can't be saved. */
export function parseFileContent(body: unknown): { content: string } | { error: string } {
  const content = (body as { content?: unknown } | null)?.content;
  if (typeof content !== "string" || !content.trim()) return { error: "The text is empty" };
  if (content.length > MAX_FILE_CHARS) {
    return { error: `The text is over ${MAX_FILE_CHARS.toLocaleString("en-US")} characters` };
  }
  return { content: `${content.trim()}\n` };
}
