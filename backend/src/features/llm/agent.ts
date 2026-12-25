import {
  extractTagged,
  parseJSON,
  type SessionSummary,
  toSessionSummary,
} from "../../../../shared/output.ts";
import type { PromptRequest, SessionParams } from "../../../../shared/session-params.ts";
import {
  interviewerPath,
  positionPath,
  profilePath,
  profileTask,
  promptTask,
  resumePath,
  sessionsPath,
  summaryTask,
} from "../../../../shared/tasks.ts";
import { getRunner } from "./runners/index.ts";
import { listSessions, readDataFile, toVirtualPath, writeFile } from "./virtual-fs.ts";

// How long a new session waits for a pending profile update before using the current profile
const PROFILE_WAIT_MS = 60_000;

// Pending profile.md rewrites per candidate, chained so each one sees the previous result.
// Entries never reject — failures are logged where the chain is built.
const profileQueue = new Map<string, Promise<void>>();

// --- Pre-session: generate the voice agent's prompt ---

export async function generatePrompt(params: PromptRequest, signal?: AbortSignal): Promise<string> {
  const { candidate, interviewer, position, positionDescription } = params;

  // A session started right after the previous one should see its profile update — within reason
  const pending = profileQueue.get(candidate);
  if (pending) await Promise.race([pending, Bun.sleep(PROFILE_WAIT_MS)]);

  // Pre-load the files every run needs so the agent skips those tool round-trips
  const sessions = await listSessions(sessionsPath(candidate));
  const latest = sessions.at(-1);
  const [profile, resume, persona, positionText, latestSession] = await Promise.all([
    readDataFile(profilePath(candidate)),
    readDataFile(resumePath(candidate)),
    readDataFile(interviewerPath(interviewer)),
    position && !positionDescription ? readDataFile(positionPath(position)) : null,
    latest ? readDataFile(`${sessionsPath(candidate)}/${latest}`) : null,
  ]);
  const task = promptTask(params, {
    profile,
    resume,
    persona,
    position: positionText,
    sessions,
    latestSession,
  });
  return extractTagged(await getRunner()({ ...task, signal }), "prompt");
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

async function summarizeSession(params: AnalysisParams): Promise<SessionSummary> {
  const { candidate, interviewer } = params;
  const sessionPath = toVirtualPath(params.sessionFile);
  const [session, profile, resume, persona] = await Promise.all([
    readDataFile(sessionPath),
    readDataFile(profilePath(candidate)),
    readDataFile(resumePath(candidate)),
    readDataFile(interviewerPath(interviewer)),
  ]);
  const task = summaryTask(params, sessionPath, { session, profile, resume, persona });
  return toSessionSummary(parseJSON(await getRunner()(task)));
}

async function updateProfile(params: AnalysisParams, summary: SessionSummary): Promise<void> {
  const { candidate } = params;
  const sessionPath = toVirtualPath(params.sessionFile);
  // Read inside the queue so a chained update sees the previous one's result
  const [profile, resume, session] = await Promise.all([
    readDataFile(profilePath(candidate)),
    readDataFile(resumePath(candidate)),
    readDataFile(sessionPath),
  ]);
  const task = profileTask(params, sessionPath, summary, { profile, resume, session });
  // Strict: a truncated or untagged reply must never replace the profile
  const updated = extractTagged(await getRunner()(task), "profile", { strict: true });
  await writeFile(profilePath(candidate), `${updated}\n`);
}
