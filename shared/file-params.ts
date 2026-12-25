import { isSlug } from "./session-params.ts";

// Request rules for /api/files

/** The files a user writes */
export type UserFile =
  | { kind: "resume"; candidate: string }
  | { kind: "position"; position: string };

/** The files that can be read. The profile is the app's own, so it can't be written. */
export type ReadableFile = UserFile | { kind: "profile"; candidate: string };

export const MAX_FILE_CHARS = 100_000;
const MAX_NAME_CHARS = 80;

const isName = (s: string | undefined): s is string =>
  isSlug(s) && s.length <= MAX_NAME_CHARS && s === s.trim();

/**
 * "candidates/{name}/resume.md", "candidates/{name}/profile.md" or "positions/{name}.md",
 * URL-encoded; null for anything else.
 */
export function parseFilePath(encodedPath: string): ReadableFile | null {
  let parts: string[];
  try {
    parts = encodedPath.split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  const [dir, name, file] = parts;
  if (dir === "candidates" && parts.length === 3 && isName(name)) {
    if (file === "resume.md") return { kind: "resume", candidate: name };
    if (file === "profile.md") return { kind: "profile", candidate: name };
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
