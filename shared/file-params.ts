import { type DocumentStatus, isGenericInterviewer } from "./documents.ts";
import { isSlug } from "./session-params.ts";

// Request rules for /api/files

/** The files a user writes */
export type UserFile =
  | { kind: "resume"; candidate: string }
  | { kind: "position"; position: string }
  | { kind: "interviewer"; interviewer: string };

/** The files that can be archived */
export type ArchivableFile = Extract<UserFile, { kind: "position" | "interviewer" }>;

/** The files that can be read. The profile is the app's own, so it can't be written. */
export type ReadableFile = UserFile | { kind: "profile"; candidate: string };

export const MAX_FILE_CHARS = 100_000;
/** An uploaded resume, before it is turned into text */
export const MAX_RESUME_FILE_BYTES = 5_000_000;
const MAX_NAME_CHARS = 80;

const isName = (s: string | undefined): s is string =>
  isSlug(s) && s.length <= MAX_NAME_CHARS && s === s.trim();

/**
 * "candidates/{name}/resume.md", "candidates/{name}/profile.md", "positions/{name}.md" or
 * "interviewers/{name}.md", URL-encoded; null for anything else.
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
  if (parts.length === 2 && name?.endsWith(".md")) {
    const id = name.slice(0, -".md".length);
    if (dir === "positions" && isName(id)) return { kind: "position", position: id };
    if (dir === "interviewers" && isName(id)) return { kind: "interviewer", interviewer: id };
  }
  return null;
}

/** Why a file can't be changed, or null if it can. */
export function readOnlyReason(file: ReadableFile): string | null {
  if (file.kind === "profile") return "The coach's notes can't be edited";
  if (file.kind === "interviewer" && isGenericInterviewer(file.interviewer)) {
    return "The built-in interviewers can't be changed";
  }
  return null;
}

/** The body of a status change; null for anything else. */
export function parseStatus(body: unknown): DocumentStatus | null {
  const status = (body as { status?: unknown } | null)?.status;
  return status === "active" || status === "archived" ? status : null;
}

/** The text to save, or why it can't be saved. */
export function parseFileContent(
  body: unknown,
  maxChars = MAX_FILE_CHARS,
): { content: string } | { error: string; tooLong?: true } {
  const content = (body as { content?: unknown } | null)?.content;
  if (typeof content !== "string" || !content.trim()) return { error: "The text is empty" };
  if (content.trim().length > maxChars) {
    return {
      error: `The text is over ${maxChars.toLocaleString("en-US")} characters`,
      tooLong: true,
    };
  }
  return { content: `${content.trim()}\n` };
}
