import {
  DEFAULT_INTERVIEWER,
  interviewerLabel,
  isInterviewerAvailable,
} from "../../../shared/documents.ts";
import type { InterviewerItem, PositionItem, SessionItem } from "../features/api/library.ts";

/** "alex-rivera" → "Alex Rivera"; names that already have capitals are left alone */
export function humanize(id: string): string {
  const words = id.replace(/[-_]+/g, " ").trim();
  return words === words.toLowerCase() ? words.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : words;
}

/** Company first, job title second. Without a title in the file, the server sends the file name. */
export function positionLabel({
  id,
  title,
  company,
}: Pick<PositionItem, "id" | "title" | "company">) {
  // Online, a job without a title of its own gets the company's name as its title
  const hasTitle = title !== id && title !== company;
  const name = hasTitle ? title : humanize(id);
  return company
    ? { primary: company, secondary: hasTitle ? name : null }
    : { primary: name, secondary: null };
}

/** What stands for a position in its tile: orbs are only for interviewers */
export const positionLetter = (item: Pick<PositionItem, "id" | "title" | "company">) =>
  positionLabel(item)
    .primary.toUpperCase()
    .match(/[\p{L}\p{N}]/u)?.[0] ?? "";

/** Positions can be gone too, and practice has none */
export function positionName(positions: PositionItem[], id: string | null): string {
  if (!id) return "No position";
  const found = positions.find((p) => p.id === id);
  return found ? positionLabel(found).primary : humanize(id);
}

/** Name and title, for lists: "Dana Kim, Director of Platform" */
export const fullName = (item: Pick<InterviewerItem, "id" | "name" | "title">) => {
  const text = interviewerLabel(item);
  return text === item.id ? humanize(item.id) : text;
};

/** Only the name, or the title without one, for sentences and tight places */
export const shortName = ({ id, name, title }: InterviewerItem) =>
  fullName({ id, name: name ?? title, title: null });

/** Made from a built-in one and still called the same, so it needs telling apart */
export const isOwnVersion = (item: InterviewerItem, interviewers: InterviewerItem[]) =>
  item.kind === "specific" &&
  !item.name &&
  interviewers.some((i) => i.kind === "generic" && shortName(i) === shortName(item));

/** The same points in any order: the order means nothing for the score */
export function samePoints(a: string[], b: string[]): boolean {
  const clean = (list: string[]) => [...new Set(list.map((p) => p.trim()).filter(Boolean))].sort();
  return JSON.stringify(clean(a)) === JSON.stringify(clean(b));
}

/** Interviewers can be gone from the list while old sessions still name them */
export function interviewerName(interviewers: InterviewerItem[], id: string | null): string {
  if (!id) return "Interviewer";
  const found = interviewers.find((i) => i.id === id);
  return found ? shortName(found) : humanize(id);
}

/** Who can interview for a position: the generic ones, then people for it or for no position. */
export const interviewersFor = (
  interviewers: InterviewerItem[],
  positions: PositionItem[],
  position: string | null,
) =>
  interviewers
    .filter((i) => isInterviewerAvailable(i, positions))
    .filter((i) => i.position === null || i.position === position);

/** Sessions come newest first, so the first one with a score is the latest */
export const latestScore = (sessions: SessionItem[], interviewer?: string) =>
  sessions.find((s) => s.score !== null && (!interviewer || s.interviewer === interviewer))
    ?.score ?? null;

/** A call too short to judge doesn't count as having practiced with someone */
export const hasPracticed = (sessions: SessionItem[], interviewer: string) =>
  sessions.some((s) => s.interviewer === interviewer && s.scoreStatus !== "too_short");

/** The default to start with; then someone not tried yet, in list order; then the lowest score. */
export function suggestInterviewer(
  available: InterviewerItem[],
  sessions: SessionItem[],
): InterviewerItem | null {
  if (!available.some((i) => hasPracticed(sessions, i.id))) {
    return available.find((i) => i.id === DEFAULT_INTERVIEWER) ?? available[0] ?? null;
  }
  const next = available.find((i) => !hasPracticed(sessions, i.id));
  if (next) return next;
  const score = (i: InterviewerItem) => latestScore(sessions, i.id) ?? 0;
  return available.toSorted((a, b) => score(a) - score(b))[0] ?? null;
}

/** The position practiced last, if it is still active; otherwise the first active one. */
export function upNext(positions: PositionItem[], sessions: SessionItem[]): PositionItem | null {
  const active = positions.filter((p) => p.status === "active");
  for (const s of sessions) {
    const match = active.find((p) => p.id === s.position);
    if (match) return match;
  }
  return active[0] ?? null;
}

/** From here the scoring scale says "would move forward". Lower scores are shown without praise. */
export const GOOD_SCORE = 7;

/**
 * What a new score means next to earlier ones with the same interviewer and position.
 * `earlier` is newest first and doesn't include the new one.
 */
export function compareScore(score: number, earlier: SessionItem[]) {
  const scores = earlier.flatMap((s) => (s.score === null ? [] : [s.score]));
  if (scores.length === 0) return { title: "Your first score here", detail: null };
  const [last] = scores;
  const best = Math.max(...scores);
  if (score > best && score >= GOOD_SCORE) {
    return {
      title: "Your best score yet",
      detail: `Up from ${best} to ${score} out of 10`,
    };
  }
  if (score > last) {
    return { title: `Better than last time`, detail: `Up from ${last} to ${score} out of 10` };
  }
  if (score === last) return { title: "Same as last time", detail: `Your best is ${best}` };
  return { title: "Your score", detail: `Last time ${last}, your best is ${best}` };
}

const TINTS = [
  "bg-tint-coral text-on-tint-coral",
  "bg-tint-mint text-on-tint-mint",
  "bg-tint-violet text-on-tint-violet",
  "bg-tint-sand text-on-tint-sand",
  "bg-tint-sky text-on-tint-sky",
  "bg-tint-rose text-on-tint-rose",
];

/** A position's color comes from its id alone, so other positions never change it. */
export function tintFor(id: string): string {
  let hash = 0;
  for (const c of id) hash = (hash * 31 + (c.codePointAt(0) ?? 0)) >>> 0;
  return TINTS[hash % TINTS.length];
}
export const NO_TINT = "bg-panel";

/** A file name from what someone typed: "Ölwerk / C++" → "olwerk-c". Empty if nothing is usable. */
export const toFileId = (...names: string[]) =>
  names
    .join(" ")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");

/** The server's rule for names that are also folder names */
export const isProfileName = (s: string) =>
  /^\w[\w .-]*$/.test(s) && !s.includes("..") && s.length <= 80;
