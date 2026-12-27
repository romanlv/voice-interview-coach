import { extractTagged, type SessionSummary } from "./output.ts";
import {
  FIRST_MEETING_RULE,
  INTERVIEW_SYSTEM_PROMPT,
  JOB_AD_SYSTEM_PROMPT,
  PRACTICE_SYSTEM_PROMPT,
  PROFILE_UPDATE_SYSTEM_PROMPT,
  RESUME_SYSTEM_PROMPT,
  SESSION_SUMMARY_SYSTEM_PROMPT,
} from "./prompts.ts";
import type { AgentTask, TaskFile } from "./runner.ts";
import type { Mode, PromptRequest, SessionParams } from "./session-params.ts";
import type { SessionRecord } from "./session-record.ts";
import { dropRepeatedJob, hasJobText } from "./transcript.ts";

// Builds the three model tasks from text the server has already loaded. Each file goes in under the
// path it has (or would have) in data/, which is how the system prompts refer to it.

// With the wait for the last notes (up to a minute), this must stay below the page's own limit
const PROMPT_TIMEOUT_MS = 150_000;
const SUMMARY_TIMEOUT_MS = 120_000;
const PROFILE_UPDATE_TIMEOUT_MS = 180_000;
// The page waits twice as long, because a scanned PDF takes two tasks
const RESUME_TIMEOUT_MS = 90_000;
const JOB_AD_TIMEOUT_MS = 90_000;

/** A file's text, or null if it doesn't exist */
type FileText = string | null;

export const profilePath = (candidate: string) => `/candidates/${candidate}/profile.md`;
export const resumePath = (candidate: string) => `/candidates/${candidate}/resume.md`;
export const sessionsPath = (candidate: string) => `/candidates/${candidate}/sessions`;
export const interviewerPath = (interviewer: string) => `/interviewers/${interviewer}.md`;
export const positionPath = (position: string) => `/positions/${position}.md`;

const fileSection = (path: string, text: FileText) =>
  text === null
    ? `<file path="${path}" missing="true" />`
    : `<file path="${path}">\n${text.trim()}\n</file>`;

const RECENT_SESSIONS = 10;

/** Feedback from the last sessions that have some, oldest first. `records` are newest first. */
const datedFeedback = (tag: string, records: SessionRecord[]) => {
  const feedback = records
    .filter((r) => r.summary)
    .slice(0, RECENT_SESSIONS)
    .reverse()
    .map(({ name, interviewer, position, mode, summary }) => ({
      date: name.slice(0, "YYYY-MM-DD".length),
      interviewer,
      position,
      mode,
      ...summary,
    }));
  return `<${tag}>\n${feedback.map((f) => JSON.stringify(f)).join("\n") || "(none yet)"}\n</${tag}>`;
};

/** Copies an uploaded resume as markdown, in <resume> tags after its <name>; NONE if there isn't one. */
export function resumeTask(content: { text: string } | { files: TaskFile[] }): AgentTask {
  const inText = "text" in content;
  return {
    systemPrompt: RESUME_SYSTEM_PROMPT,
    message: inText
      ? `Convert this resume to markdown.\n\n<file>\n${content.text}\n</file>`
      : "Convert the attached resume to markdown. Several images are its pages, in order.",
    ...(!inText && { files: content.files }),
    label: "Reading resume file",
    timeoutMs: RESUME_TIMEOUT_MS,
  };
}

/**
 * Chooses the lines of a web page that are the job ad: their numbers in <lines> tags, after the
 * <company> and <title>; NONE if the page has no ad. `company` and `title` can be "".
 */
export function jobAdTask(page: { company: string; title: string; lines: string[] }): AgentTask {
  const names = [
    page.company && `Employer in the page's data: ${page.company}`,
    page.title && `Job title in the page's data: ${page.title}`,
  ].filter(Boolean);
  return {
    systemPrompt: JOB_AD_SYSTEM_PROMPT,
    message: `Choose the lines to keep.

<page>
${[...names, ...page.lines.map((line, i) => `${i + 1}: ${line}`)].join("\n")}
</page>`,
    label: "Reading job ad",
    timeoutMs: JOB_AD_TIMEOUT_MS,
  };
}

/** Reads the answer to promptTask. */
export function readPrompt(answer: string, mode: Mode): string {
  const prompt = extractTagged(answer, "prompt");
  return mode === "interview" ? `${prompt}\n\n${FIRST_MEETING_RULE}` : prompt;
}

/** Writes the voice agent's prompt; read the answer with readPrompt. */
export function promptTask(
  params: PromptRequest,
  files: {
    profile: FileText;
    resume: FileText;
    /** The interviewer's persona */
    persona: FileText;
    /** The saved position; unused when the request has a pasted description */
    position: FileText;
    /** Past sessions, newest first */
    sessions: SessionRecord[];
  },
): AgentTask {
  const { candidate, interviewer, position, positionDescription, mode, durationMinutes } = params;
  const sessionsDir = sessionsPath(candidate);
  const sessions = files.sessions.filter((s) => s.scoreStatus !== "too_short");
  const [latest] = sessions;
  // Remarks about one interviewer or job stay out of the profile, but matter when it is the same one
  const related = sessions.filter(
    (s) => s.interviewer === interviewer || (position && s.position === position),
  );
  // A session for the same job has a copy of its text
  const job = positionDescription || files.position;
  const context = [
    fileSection(profilePath(candidate), files.profile),
    fileSection(resumePath(candidate), files.resume),
    fileSection(interviewerPath(interviewer), files.persona),
    position && !positionDescription && fileSection(positionPath(position), files.position),
    latest &&
      fileSection(
        `${sessionsDir}/${latest.name}.md`,
        job ? dropRepeatedJob(latest.transcript, job) : latest.transcript,
      ),
    related.some((s) => s.summary) && datedFeedback("earlier-feedback", related),
    positionDescription &&
      `<position-description>\n${positionDescription}\n</position-description>`,
    `<sessions dir="${sessionsDir}">\n${
      sessions
        .map((s) => `${s.name}.md`)
        .reverse()
        .join("\n") || "(none yet)"
    }\n</sessions>`,
  ].filter(Boolean);

  const durationLine = durationMinutes
    ? `${durationMinutes} minutes — pace questions accordingly (aim for roughly one question per 4-5 minutes)`
    : "No fixed limit";

  const message = `Generate a system prompt for the voice agent.

<session-details>
Candidate: ${candidate}
Interviewer: ${interviewer}
Position: ${positionDescription ? "(see position-description)" : position || "(none specified)"}
Session duration: ${durationLine}
</session-details>

<context>
${context.join("\n\n")}
</context>`;

  return {
    systemPrompt: mode === "practice" ? PRACTICE_SYSTEM_PROMPT : INTERVIEW_SYSTEM_PROMPT,
    message,
    label: `Generating ${mode} prompt`,
    timeoutMs: PROMPT_TIMEOUT_MS,
  };
}

const sessionDetails = (
  params: SessionParams,
  sessionPath: string,
  session: FileText,
) => `<session-details>
Candidate: ${params.candidate}
Interviewer: ${params.interviewer}
Position: ${session && hasJobText(session) ? "(see session-position in the session file)" : params.position || "(none specified)"}
Mode: ${params.mode}
Session file: ${sessionPath}
</session-details>`;

/** Scores a finished session; read the answer with toSessionSummary(parseJSON(answer)). */
export function summaryTask(
  params: SessionParams,
  sessionPath: string,
  files: { session: FileText; profile: FileText; resume: FileText; persona: FileText },
): AgentTask {
  const { candidate, interviewer } = params;
  const context = [
    fileSection(sessionPath, files.session),
    fileSection(profilePath(candidate), files.profile),
    fileSection(resumePath(candidate), files.resume),
    fileSection(interviewerPath(interviewer), files.persona),
  ];
  return {
    systemPrompt: SESSION_SUMMARY_SYSTEM_PROMPT,
    message: `Summarize the session that just ended.

${sessionDetails(params, sessionPath, files.session)}

<context>
${context.join("\n\n")}
</context>

The profile predates this session; use it to judge progress.`,
    label: "Summarizing session",
    timeoutMs: SUMMARY_TIMEOUT_MS,
  };
}

/**
 * Folds a scored session into the profile. Read the answer with
 * extractTagged(answer, "profile", { strict: true }): a cut-off reply must never replace a profile.
 */
export function profileTask(
  params: SessionParams,
  sessionPath: string,
  summary: SessionSummary,
  files: {
    profile: FileText;
    resume: FileText;
    session: FileText;
    /** Sessions before this one, newest first */
    earlierSessions: SessionRecord[];
  },
): AgentTask {
  const { candidate } = params;
  const context = [
    datedFeedback("recent-feedback", files.earlierSessions),
    fileSection(profilePath(candidate), files.profile),
    fileSection(resumePath(candidate), files.resume),
    fileSection(sessionPath, files.session),
  ];
  return {
    systemPrompt: PROFILE_UPDATE_SYSTEM_PROMPT,
    message: `Update the candidate's profile with the session that just ended.

${sessionDetails(params, sessionPath, files.session)}

<session-summary>
${JSON.stringify(summary, null, 2)}
</session-summary>

<context>
${context.join("\n\n")}
</context>`,
    label: "Updating profile",
    timeoutMs: PROFILE_UPDATE_TIMEOUT_MS,
  };
}
