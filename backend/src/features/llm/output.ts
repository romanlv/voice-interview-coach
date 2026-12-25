/** Returned to the frontend after a session (mirrored in frontend/src/features/api). */
export interface SessionSummary {
  score: number;
  strengths: string[];
  needsWork: string[];
  nextSteps: string[];
  summary: string;
}

/**
 * Content of the last <tag>…</tag> block (the model may mention the tag in prose before the real block).
 * Tag case is ignored: some models write <Prompt>. Lenient mode tolerates a missing closing tag or no tags at all — fine for a prompt, not for a file write.
 */
export function extractTagged(text: string, tag: string, { strict = false } = {}): string {
  const open = [...text.matchAll(new RegExp(`<${tag}>`, "gi"))].at(-1)?.index ?? -1;
  const length = open === -1 ? -1 : text.slice(open).search(new RegExp(`</${tag}>`, "i"));
  const close = length === -1 ? -1 : open + length;
  if (strict && close === -1) throw new Error(`Agent output has no complete <${tag}> block`);
  const content = (
    open === -1 ? text : text.slice(open + tag.length + 2, close === -1 ? undefined : close)
  ).trim();
  if (!content) throw new Error(`Agent returned an empty <${tag}>`);
  return content;
}

export function parseJSON(text: string): unknown {
  // The model may wrap JSON in fences or prepend narration — take the outermost object
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end < start)
    throw new Error(`No JSON object in model output: ${text.slice(0, 200)}`);
  return JSON.parse(text.slice(start, end + 1));
}

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export function toSessionSummary(raw: unknown): SessionSummary {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new Error("Session summary is not a JSON object");
  const r = raw as Record<string, unknown>;
  if (typeof r.score !== "number" || !Number.isFinite(r.score))
    throw new Error("Session summary is missing a numeric score");
  return {
    score: Math.min(10, Math.max(1, Math.round(r.score))),
    strengths: stringList(r.strengths),
    needsWork: stringList(r.needsWork),
    nextSteps: stringList(r.nextSteps),
    summary: typeof r.summary === "string" ? r.summary : "",
  };
}
