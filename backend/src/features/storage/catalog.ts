import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  type InterviewerItem,
  type PositionItem,
  type TextFile,
  toInterviewerItems,
  toPositionItem,
} from "../../../../shared/documents.ts";
import type { SessionParams } from "../../../../shared/session-params.ts";
import { CANDIDATES_DIR, INTERVIEWERS_DIR, POSITIONS_DIR } from "./paths.ts";

// data/ is user-supplied and positions are optional, so a missing folder just means "none yet"
const emptyIfMissing = (err: NodeJS.ErrnoException): never[] => {
  if (err.code === "ENOENT") return [];
  throw err;
};

async function listSubdirs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(emptyIfMissing);
  return entries.filter((e) => e.isDirectory()).map((e) => e.name);
}

async function listMarkdownSlugs(dir: string): Promise<string[]> {
  const files = await readdir(dir).catch(emptyIfMissing);
  return files
    .filter((f) => f.endsWith(".md") && !f.startsWith("."))
    .map((f) => f.slice(0, -".md".length));
}

async function readMarkdownFiles(dir: string): Promise<TextFile[]> {
  const ids = await listMarkdownSlugs(dir);
  return Promise.all(
    ids.map(async (id) => ({
      id,
      // One unreadable file shouldn't hide the others
      content: await Bun.file(resolve(dir, `${id}.md`))
        .text()
        .catch(() => ""),
    })),
  );
}

export const listCandidates = () => listSubdirs(CANDIDATES_DIR);

export async function listPositions(): Promise<PositionItem[]> {
  const items = (await readMarkdownFiles(POSITIONS_DIR)).map(toPositionItem);
  return items.toSorted((a, b) => a.title.localeCompare(b.title));
}

export async function listInterviewers(): Promise<InterviewerItem[]> {
  const [files, positions] = await Promise.all([
    readMarkdownFiles(INTERVIEWERS_DIR),
    listPositions(),
  ]);
  return toInterviewerItems(files, positions);
}

/** Whether the request names a real candidate, interviewer and (optional) position. */
export async function catalogHas(
  params: Pick<SessionParams, "candidate" | "interviewer" | "position">,
): Promise<boolean> {
  const [candidates, interviewers, positions] = await Promise.all([
    listCandidates(),
    listMarkdownSlugs(INTERVIEWERS_DIR),
    listMarkdownSlugs(POSITIONS_DIR),
  ]);
  return (
    candidates.includes(params.candidate) &&
    interviewers.includes(params.interviewer) &&
    (!params.position || positions.includes(params.position))
  );
}
