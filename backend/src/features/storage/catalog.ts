import { readdir } from "node:fs/promises";
import type { SessionParams } from "../session/params.ts";
import { CANDIDATES_DIR, INTERVIEWERS_DIR, POSITIONS_DIR } from "./paths.ts";

async function listSubdirs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory()).map((e) => e.name);
}

async function listMarkdownSlugs(dir: string): Promise<string[]> {
  const files = await readdir(dir);
  return files.filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -".md".length));
}

export const listCandidates = () => listSubdirs(CANDIDATES_DIR);
export const listInterviewers = () => listMarkdownSlugs(INTERVIEWERS_DIR);
export const listPositions = () => listMarkdownSlugs(POSITIONS_DIR);

/** Whether the request names a real candidate, interviewer and (optional) position. */
export async function catalogHas(
  params: Pick<SessionParams, "candidate" | "interviewer" | "position">,
): Promise<boolean> {
  const [candidates, interviewers, positions] = await Promise.all([
    listCandidates(),
    listInterviewers(),
    listPositions(),
  ]);
  return (
    candidates.includes(params.candidate) &&
    interviewers.includes(params.interviewer) &&
    (!params.position || positions.includes(params.position))
  );
}
