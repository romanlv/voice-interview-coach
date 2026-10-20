import {
  createDeepAgent,
  FilesystemBackend,
  type EditResult,
  type FileUploadResponse,
  type WriteResult,
} from "deepagents";
import type { PromptRequest, SessionParams } from "../session/params.ts";
import { DATA_DIR } from "../storage/paths.ts";
import { runAgent } from "./run-agent.ts";
import { fileSection, listSessions, toVirtualPath, writeFile } from "./virtual-fs.ts";
import { createModel, getSystemPromptPrefix } from "./model.ts";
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

const READ_ONLY_ERROR = "File tools are read-only; the app writes files itself.";

// The app owns every write (profile.md goes through the per-candidate queue), so agents only read
class ReadOnlyFilesystemBackend extends FilesystemBackend {
  override async write(): Promise<WriteResult> {
    return { error: READ_ONLY_ERROR };
  }
  override async edit(): Promise<EditResult> {
    return { error: READ_ONLY_ERROR };
  }
  override async uploadFiles(files: Array<[string, Uint8Array]>): Promise<FileUploadResponse[]> {
    return files.map(([path]) => ({ path, error: "permission_denied" }));
  }
}

function createAgent(systemPrompt: string) {
  return createDeepAgent({
    model: createModel(),
    backend: new ReadOnlyFilesystemBackend({ rootDir: DATA_DIR, virtualMode: true }),
    systemPrompt: getSystemPromptPrefix() + systemPrompt,
  });
}

const profilePath = (candidate: string) => `/candidates/${candidate}/profile.md`;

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
    fileSection(`/candidates/${candidate}/resume.md`),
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

  // The task message restates the system prompt's output contract on purpose: the closing
  // instruction is what the model weighs most when producing its final message
  const taskMessage = `Generate a system prompt for the voice agent.

<session-details>
Candidate: ${candidate}
Interviewer: ${interviewer}
Position: ${positionDescription ? "(see position-description)" : position || "(none specified)"}
Session duration: ${durationLine}
</session-details>

<context>
${context.join("\n\n")}
</context>

Everything inside <context> is already loaded for you — do not re-read those files. A <file> marked missing="true" does not exist. The most recent session transcript is included; use your file tools only if you need something else (e.g. an older session from the list).

Your final message must be the prompt text wrapped in <prompt></prompt> tags.`;

  const result = await runAgent(
    createAgent(mode === "practice" ? PRACTICE_SYSTEM_PROMPT : INTERVIEW_SYSTEM_PROMPT),
    [{ role: "user", content: taskMessage }],
    `Generating ${mode} prompt for ${candidate}`,
    { timeoutMs: PROMPT_TIMEOUT_MS, signal },
  );
  return extractTagged(result, "prompt");
}

// --- Post-session: summary for the user now, profile update in the background ---

type AnalysisParams = SessionParams & { sessionFile: string };

export function analyzeSession(
  params: AnalysisParams,
  signal?: AbortSignal,
): Promise<SessionSummary> {
  const { candidate } = params;
  const summary = summarizeSession(params, signal);

  // Queue the profile rewrite synchronously so a prompt request arriving mid-summary already waits
  // for it. It deliberately ignores `signal`: the update should finish even if the client leaves.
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

function sessionDetails({ candidate, interviewer, position, mode, sessionFile }: AnalysisParams) {
  const sessionPath = toVirtualPath(sessionFile);
  const details = `<session-details>
Candidate: ${candidate}
Interviewer: ${interviewer}
Position: ${position || "(none specified)"}
Mode: ${mode}
Session file: ${sessionPath}
</session-details>`;
  return { sessionPath, details };
}

async function summarizeSession(
  params: AnalysisParams,
  signal?: AbortSignal,
): Promise<SessionSummary> {
  const { candidate, interviewer } = params;
  const { sessionPath, details } = sessionDetails(params);
  const files = await Promise.all([
    fileSection(sessionPath),
    fileSection(profilePath(candidate)),
    fileSection(`/interviewers/${interviewer}.md`),
  ]);

  const taskMessage = `Summarize the session that just ended.

${details}

<context>
${files.join("\n\n")}
</context>

Everything inside <context> is already loaded — do not re-read those files. The profile reflects the candidate's history BEFORE this session; use it to judge progress. A <file> marked missing="true" does not exist.

Return ONLY the session summary JSON as your final message.`;

  const result = await runAgent(
    createAgent(SESSION_SUMMARY_SYSTEM_PROMPT),
    [{ role: "user", content: taskMessage }],
    `Summarizing session for ${candidate}`,
    { timeoutMs: SUMMARY_TIMEOUT_MS, signal },
  );
  return toSessionSummary(parseJSON(result));
}

async function updateProfile(params: AnalysisParams, summary: SessionSummary): Promise<void> {
  const { candidate } = params;
  const { sessionPath, details } = sessionDetails(params);
  // Read inside the queue so a chained update sees the previous one's result
  const files = await Promise.all([fileSection(profilePath(candidate)), fileSection(sessionPath)]);

  const taskMessage = `Update the candidate's profile with the session that just ended.

${details}

<session-summary>
${JSON.stringify(summary, null, 2)}
</session-summary>

<context>
${files.join("\n\n")}
</context>

Everything inside <context> is already loaded — do not re-read those files. If profile.md is missing="true", create it from scratch. Use file tools only if you need something not provided (e.g. an older session).

Your final message must be the complete updated profile.md wrapped in <profile></profile> tags.`;

  const result = await runAgent(
    createAgent(PROFILE_UPDATE_SYSTEM_PROMPT),
    [{ role: "user", content: taskMessage }],
    `Updating profile for ${candidate}`,
    { timeoutMs: PROFILE_UPDATE_TIMEOUT_MS },
  );
  // Strict: a truncated or untagged reply must never replace the profile
  const profile = extractTagged(result, "profile", { strict: true });
  await writeFile(profilePath(candidate), `${profile}\n`);
}
