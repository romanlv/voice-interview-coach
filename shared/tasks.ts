import type { SessionSummary } from "./output.ts";
import {
  INTERVIEW_SYSTEM_PROMPT,
  PRACTICE_SYSTEM_PROMPT,
  PROFILE_UPDATE_SYSTEM_PROMPT,
  SESSION_SUMMARY_SYSTEM_PROMPT,
} from "./prompts.ts";
import type { AgentTask } from "./runner.ts";
import type { PromptRequest, SessionParams } from "./session-params.ts";

// Builds the three model tasks from text the server has already loaded. Each file goes in under the
// path it has (or would have) in data/, which is how the system prompts refer to it.

const PROMPT_TIMEOUT_MS = 90_000;
const SUMMARY_TIMEOUT_MS = 120_000;
const PROFILE_UPDATE_TIMEOUT_MS = 180_000;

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

/** Writes the voice agent's prompt; read the answer with extractTagged(answer, "prompt"). */
export function promptTask(
  params: PromptRequest,
  files: {
    profile: FileText;
    resume: FileText;
    /** The interviewer's persona */
    persona: FileText;
    /** The saved position; unused when the request has a pasted description */
    position: FileText;
    /** File names of past sessions, oldest first */
    sessions: string[];
    latestSession: FileText;
  },
): AgentTask {
  const { candidate, interviewer, position, positionDescription, mode, durationMinutes } = params;
  const sessionsDir = sessionsPath(candidate);
  const latest = files.sessions[files.sessions.length - 1];
  const context = [
    fileSection(profilePath(candidate), files.profile),
    fileSection(resumePath(candidate), files.resume),
    fileSection(interviewerPath(interviewer), files.persona),
    position && !positionDescription && fileSection(positionPath(position), files.position),
    latest && fileSection(`${sessionsDir}/${latest}`, files.latestSession),
    positionDescription &&
      `<position-description>\n${positionDescription}\n</position-description>`,
    `<sessions dir="${sessionsDir}">\n${files.sessions.join("\n") || "(none yet)"}\n</sessions>`,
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

const sessionDetails = (params: SessionParams, sessionPath: string) => `<session-details>
Candidate: ${params.candidate}
Interviewer: ${params.interviewer}
Position: ${params.positionDescription ? "(see session-position in the session file)" : params.position || "(none specified)"}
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

${sessionDetails(params, sessionPath)}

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
  files: { profile: FileText; resume: FileText; session: FileText },
): AgentTask {
  const { candidate } = params;
  const context = [
    fileSection(profilePath(candidate), files.profile),
    fileSection(resumePath(candidate), files.resume),
    fileSection(sessionPath, files.session),
  ];
  return {
    systemPrompt: PROFILE_UPDATE_SYSTEM_PROMPT,
    message: `Update the candidate's profile with the session that just ended.

${sessionDetails(params, sessionPath)}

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
