import type { PromptRequest, SessionParams } from "../session/params.ts";
import { getRunner } from "./runners/index.ts";
import { fileSection, listSessions, toVirtualPath, writeFile } from "./virtual-fs.ts";
import { extractTagged, parseJSON, type SessionSummary, toSessionSummary } from "./output.ts";
import {
  PRACTICE_SYSTEM_PROMPT,
  INTERVIEW_SYSTEM_PROMPT,
  SESSION_SUMMARY_SYSTEM_PROMPT,
  PROFILE_UPDATE_SYSTEM_PROMPT,
} from "./system-prompt.ts";

const PROMPT_TIMEOUT_MS = 90_000;
const SUMMARY_TIMEOUT_MS = 120_000;
const PROFILE_UPDATE_TIMEOUT_MS = 180_000;
// How long a new session waits for a pending profile update before using the current profile
const PROFILE_WAIT_MS = 60_000;

const profilePath = (candidate: string) => `/candidates/${candidate}/profile.md`;
const resumePath = (candidate: string) => `/candidates/${candidate}/resume.md`;

// Pending profile.md rewrites per candidate, chained so each one sees the previous result.
// Entries never reject — failures are logged where the chain is built.
const profileQueue = new Map<string, Promise<void>>();

// --- Pre-session: generate the voice agent's prompt ---

export async function generatePrompt(params: PromptRequest, signal?: AbortSignal): Promise<string> {
  const { candidate, interviewer, position, positionDescription, mode, durationMinutes } = params;

  // A session started right after the previous one should see its profile update — within reason
  const pending = profileQueue.get(candidate);
  if (pending) await Promise.race([pending, Bun.sleep(PROFILE_WAIT_MS)]);

  // Pre-load the files every run needs so the agent skips those tool round-trips
  const sessionsDir = `/candidates/${candidate}/sessions`;
  const sessions = await listSessions(sessionsDir);
  const latestSession = sessions.at(-1);
  const files = await Promise.all([
    fileSection(profilePath(candidate)),
    fileSection(resumePath(candidate)),
    fileSection(`/interviewers/${interviewer}.md`),
    position && !positionDescription ? fileSection(`/positions/${position}.md`) : null,
    latestSession ? fileSection(`${sessionsDir}/${latestSession}`) : null,
  ]);
  const context = [
    ...files,
    positionDescription &&
      `<position-description>\n${positionDescription}\n</position-description>`,
    `<sessions dir="${sessionsDir}">\n${sessions.join("\n") || "(none yet)"}\n</sessions>`,
  ].filter(Boolean);

  const durationLine = durationMinutes
    ? `${durationMinutes} minutes — pace questions accordingly (aim for roughly one question per 4-5 minutes)`
    : "No fixed limit";

  const taskMessage = `Generate a system prompt for the voice agent.

<session-details>
Candidate: ${candidate}
Interviewer: ${interviewer}
Position: ${positionDescription ? "(see position-description)" : position || "(none specified)"}
Session duration: ${durationLine}
</session-details>

<context>
${context.join("\n\n")}
</context>`;

  const result = await getRunner()({
    systemPrompt: mode === "practice" ? PRACTICE_SYSTEM_PROMPT : INTERVIEW_SYSTEM_PROMPT,
    message: taskMessage,
    label: `Generating ${mode} prompt for ${candidate}`,
    timeoutMs: PROMPT_TIMEOUT_MS,
    signal,
  });
  return extractTagged(result, "prompt");
}

// --- Post-session: summary for the user now, profile update in the background ---

type AnalysisParams = SessionParams & { sessionFile: string };

/** Resolves once every queued profile update for the candidate has finished (or failed). */
export async function profileUpdatesSettled(candidate: string): Promise<void> {
  while (profileQueue.has(candidate)) await profileQueue.get(candidate);
}

/**
 * Summarizes the session and queues the profile update that folds it in. Neither takes an abort
 * signal: the profile update needs the summary, so both finish even if the client leaves.
 */
export function analyzeSession(params: AnalysisParams): Promise<SessionSummary> {
  const { candidate } = params;
  const summary = summarizeSession(params);

  // Queue the profile rewrite synchronously so a prompt request arriving mid-summary already waits
  // for it
  const update = (profileQueue.get(candidate) ?? Promise.resolve())
    .then(() => summary)
    .then((s) => updateProfile(params, s))
    .catch((err) => console.error(`Profile update skipped for ${candidate}:`, err));
  profileQueue.set(candidate, update);
  void update.finally(() => {
    if (profileQueue.get(candidate) === update) profileQueue.delete(candidate);
  });

  return summary;
}

function sessionDetails(params: AnalysisParams) {
  const { candidate, interviewer, position, positionDescription, mode, sessionFile } = params;
  const sessionPath = toVirtualPath(sessionFile);
  const details = `<session-details>
Candidate: ${candidate}
Interviewer: ${interviewer}
Position: ${positionDescription ? "(see session-position in the session file)" : position || "(none specified)"}
Mode: ${mode}
Session file: ${sessionPath}
</session-details>`;
  return { sessionPath, details };
}

async function summarizeSession(params: AnalysisParams): Promise<SessionSummary> {
  const { candidate, interviewer } = params;
  const { sessionPath, details } = sessionDetails(params);
  const files = await Promise.all([
    fileSection(sessionPath),
    fileSection(profilePath(candidate)),
    fileSection(resumePath(candidate)),
    fileSection(`/interviewers/${interviewer}.md`),
  ]);

  const taskMessage = `Summarize the session that just ended.

${details}

<context>
${files.join("\n\n")}
</context>

The profile predates this session; use it to judge progress.`;

  const result = await getRunner()({
    systemPrompt: SESSION_SUMMARY_SYSTEM_PROMPT,
    message: taskMessage,
    label: `Summarizing session for ${candidate}`,
    timeoutMs: SUMMARY_TIMEOUT_MS,
  });
  return toSessionSummary(parseJSON(result));
}

async function updateProfile(params: AnalysisParams, summary: SessionSummary): Promise<void> {
  const { candidate } = params;
  const { sessionPath, details } = sessionDetails(params);
  // Read inside the queue so a chained update sees the previous one's result
  const files = await Promise.all([
    fileSection(profilePath(candidate)),
    fileSection(resumePath(candidate)),
    fileSection(sessionPath),
  ]);

  const taskMessage = `Update the candidate's profile with the session that just ended.

${details}

<session-summary>
${JSON.stringify(summary, null, 2)}
</session-summary>

<context>
${files.join("\n\n")}
</context>`;

  const result = await getRunner()({
    systemPrompt: PROFILE_UPDATE_SYSTEM_PROMPT,
    message: taskMessage,
    label: `Updating profile for ${candidate}`,
    timeoutMs: PROFILE_UPDATE_TIMEOUT_MS,
  });
  // Strict: a truncated or untagged reply must never replace the profile
  const profile = extractTagged(result, "profile", { strict: true });
  await writeFile(profilePath(candidate), `${profile}\n`);
}
