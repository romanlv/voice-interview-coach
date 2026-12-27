import { joinCriteria, splitCriteria } from "./criteria.ts";
import { parseFacts } from "./facts.ts";
import { findVoice } from "./voices.ts";

// Interviewer and position files: a few facts for the app, then text for the model

/**
 * The interviewers that come with the app, by stage. Each is a file in data/interviewers/, which
 * .gitignore must allow and cloudflare/src/personas.ts must import; tests check all three.
 */
export const GENERIC_INTERVIEWERS = ["recruiter", "hiring-manager", "job-skills", "final-round"];

export const DEFAULT_INTERVIEWER = "hiring-manager";

export type DocumentStatus = "active" | "archived";

export interface TextFile {
  /** File name without .md */
  id: string;
  content: string;
}

export interface PositionItem {
  id: string;
  title: string;
  company: string | null;
  /** Where the job ad is; always http or https, so it is safe to show as a link */
  url: string | null;
  status: DocumentStatus;
}

export interface InterviewerItem {
  id: string;
  /** The person's name, if the interviewer has one */
  name: string | null;
  /** "generic" ones come with the app and can't be changed */
  kind: "generic" | "specific";
  /** One line for the setup screen */
  focus: string | null;
  /** The role */
  title: string | null;
  company: string | null;
  /** The generic interviewer this one builds on */
  basedOn: string | null;
  /** The saved job to preselect */
  position: string | null;
  /** One of the names in voices.ts */
  voice: string | null;
  status: DocumentStatus;
}

/** File names ignore case on macOS and Windows, so "Recruiter" would replace "recruiter" */
export const isGenericInterviewer = (id: string) => GENERIC_INTERVIEWERS.includes(id.toLowerCase());

const statusOf = (status: string | undefined): DocumentStatus =>
  status?.toLowerCase() === "archived" ? "archived" : "active";

/** A typed link as a full address, or null if it isn't one. "jobs.example.com/1" gets https:// */
export function toWebAddress(link: string | undefined): string | null {
  const text = link?.trim();
  if (!text || text.length > 2_000) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    const isWeb = url.protocol === "https:" || url.protocol === "http:";
    return isWeb && url.hostname.includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

export function toPositionItem({ id, content }: TextFile): PositionItem {
  const { title, company, url, status } = parseFacts(content).facts;
  return {
    id,
    title: title || id,
    company: company || null,
    url: toWebAddress(url),
    status: statusOf(status),
  };
}

/** `based_on` comes from a user's file, so it only counts if it names a generic interviewer. */
function basedOn({ id, content }: TextFile): string | null {
  if (isGenericInterviewer(id)) return null;
  return GENERIC_INTERVIEWERS.find((g) => g === parseFacts(content).facts.based_on) ?? null;
}

/** How every screen shows an interviewer: name and title, whichever exist, or else the id. */
export const interviewerLabel = ({
  id,
  name,
  title,
}: Pick<InterviewerItem, "id" | "name" | "title">): string =>
  [name, title].filter(Boolean).join(", ") || id;

/** Generic interviewers first, then the user's own by label. A `position` not in the list is ignored. */
export function toInterviewerItems(
  files: TextFile[],
  positions: Pick<PositionItem, "id">[],
): InterviewerItem[] {
  const rank = (i: InterviewerItem) =>
    i.kind === "generic" ? GENERIC_INTERVIEWERS.indexOf(i.id.toLowerCase()) : Infinity;
  return files
    .map((file): InterviewerItem => {
      const { name, focus, title, company, position, voice, status } = parseFacts(
        file.content,
      ).facts;
      return {
        id: file.id,
        name: name || null,
        kind: isGenericInterviewer(file.id) ? "generic" : "specific",
        focus: focus || null,
        title: title || null,
        company: company || null,
        basedOn: basedOn(file),
        position: positions.find((p) => p.id === position)?.id ?? null,
        voice: findVoice(voice),
        status: statusOf(status),
      };
    })
    .sort((a, b) =>
      rank(a) === rank(b)
        ? interviewerLabel(a).localeCompare(interviewerLabel(b))
        : rank(a) - rank(b),
    );
}

/** Whether the setup screen offers an interviewer: not archived, and neither is its job. */
export const isInterviewerAvailable = (
  { status, position }: InterviewerItem,
  positions: PositionItem[],
): boolean =>
  status === "active" && positions.find((p) => p.id === position)?.status !== "archived";

const factLines = (facts: [label: string, value: string | undefined][]) =>
  facts
    .filter(([, value]) => value)
    .map(([label, value]) => `${label}: ${value}\n`)
    .join("");

const withFacts = (lines: string, text: string) =>
  lines ? `${lines}\n${text.trim()}`.trim() : text.trim();

/** The job as the model sees it: title, company and text, without facts only the app needs. */
export function jobText(content: string): string {
  const { facts, text } = parseFacts(content);
  return withFacts(
    factLines([
      ["Job title", facts.title],
      ["Company", facts.company],
    ]),
    text,
  );
}

/** Marks where a specific person's own details start; the prompts refer to it */
export const PERSON_HEADING = "## The person";

/**
 * The interviewer as the model sees it. A specific one gets the generic text it builds on first,
 * read with `readGeneric`, then its own details. At the end is the one list it scores on: its own,
 * or else the generic one.
 */
export async function personaText(
  file: TextFile,
  readGeneric: (id: string) => Promise<string | null>,
): Promise<string> {
  const { facts, text } = parseFacts(file.content);
  const base = basedOn(file);
  const generic = base ? parseFacts((await readGeneric(base)) ?? "") : null;
  // Generic interviewers have a role but no name, so only the role carries over
  const lines = factLines([
    ["Name", facts.name],
    ["Title", facts.title || generic?.facts.title],
    ["Company", facts.company],
  ]);
  const own = splitCriteria(text);
  const standard = splitCriteria(generic?.text ?? "");
  const about = withFacts(lines, own.description);
  const isPerson = !isGenericInterviewer(file.id) && (generic || lines);
  const person = isPerson ? `${PERSON_HEADING}\n\n${about}` : about;
  return joinCriteria(
    [standard.description, person].filter(Boolean).join("\n\n"),
    own.criteria.length > 0 ? own.criteria : standard.criteria,
  );
}
