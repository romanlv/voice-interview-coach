import { jobText, personaText } from "../../../../shared/documents.ts";
import {
  extractTagged,
  parseJSON,
  type SessionSummary,
  toSessionSummary,
} from "../../../../shared/output.ts";
import { convertResume } from "../../../../shared/resume-file.ts";
import { readJobLink } from "../../../../shared/job-ad.ts";
import type { PromptRequest, SessionParams } from "../../../../shared/session-params.ts";
import {
  interviewerPath,
  positionPath,
  profilePath,
  profileTask,
  promptTask,
  readPrompt,
  resumePath,
  summaryTask,
} from "../../../../shared/tasks.ts";
import { getRunner } from "./runners/index.ts";
import { openPublicPage } from "./public-fetch.ts";
import { readSessions } from "../storage/session-reader.ts";
import { saveProfile } from "../storage/user-files.ts";
import { readDataFile, toVirtualPath } from "./virtual-fs.ts";

// How long a new session waits for a pending profile update before using the current profile
const PROFILE_WAIT_MS = 60_000;

// Pending profile.md rewrites per candidate, chained so each one sees the previous result.
// Entries never reject — failures are logged where the chain is built.
const profileQueue = new Map<string, Promise<boolean>>();

// What the model sees of a file, without the facts only the app needs

async function readPersona(interviewer: string): Promise<string | null> {
  const content = await readDataFile(interviewerPath(interviewer));
  if (content === null) return null;
  return personaText({ id: interviewer, content }, (id) => readDataFile(interviewerPath(id)));
}

/** A saved position's text as the model sees it, or null if missing. */
export async function readJob(position: string): Promise<string | null> {
  const content = await readDataFile(positionPath(position));
  return content === null ? null : jobText(content);
}

// --- Pre-session: generate the voice agent's prompt ---

export async function generatePrompt(params: PromptRequest, signal?: AbortSignal): Promise<string> {
  const { candidate, interviewer, position, positionDescription } = params;

  // A session started right after the previous one should see its profile update — within reason
  const pending = profileQueue.get(candidate);
  if (pending) await Promise.race([pending, Bun.sleep(PROFILE_WAIT_MS)]);

  // Pre-load the files every run needs so the agent skips those tool round-trips
  const [profile, resume, persona, positionText, sessions] = await Promise.all([
    readDataFile(profilePath(candidate)),
    readDataFile(resumePath(candidate)),
    readPersona(interviewer),
    position && !positionDescription ? readJob(position) : null,
    readSessions(candidate),
  ]);
  const task = promptTask(params, { profile, resume, persona, position: positionText, sessions });
  return readPrompt(await getRunner()({ ...task, signal }), params.mode);
}

/** An uploaded resume as markdown. Throws a ResumeFileError if the file is the problem. */
export const readResumeFile = (bytes: Uint8Array<ArrayBuffer>, signal?: AbortSignal) =>
  convertResume(bytes, getRunner(), signal);

/** The job ad behind a link. Throws a LinkError if the link is the problem. */
export const readJobAd = (link: string, signal?: AbortSignal) =>
  readJobLink(link, openPublicPage, getRunner(), signal);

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
export function analyzeSession(params: AnalysisParams): {
  summary: Promise<SessionSummary>;
  /** Whether the profile was updated; never rejects */
  profileUpdated: Promise<boolean>;
} {
  const summary = summarizeSession(params);

  // Queued synchronously, so a prompt request arriving mid-summary already waits for it
  return { summary, profileUpdated: queueProfileUpdate(params, summary) };
}

/** Folds a session into the profile once its summary is there; false if that failed. Never rejects. */
export function queueProfileUpdate(
  params: AnalysisParams,
  summary: Promise<SessionSummary>,
): Promise<boolean> {
  const { candidate } = params;
  const update = (profileQueue.get(candidate) ?? Promise.resolve())
    .then(() => summary)
    .then((s) => updateProfile(params, s))
    .then(() => true)
    .catch((err) => {
      console.error(`Profile update skipped for ${candidate}:`, err);
      return false;
    });
  profileQueue.set(candidate, update);
  void update.finally(() => {
    if (profileQueue.get(candidate) === update) profileQueue.delete(candidate);
  });

  return update;
}

/** The feedback alone, without updating the profile. */
export async function summarizeSession(params: AnalysisParams): Promise<SessionSummary> {
  const { candidate, interviewer } = params;
  const sessionPath = toVirtualPath(params.sessionFile);
  const [session, profile, resume, persona] = await Promise.all([
    readDataFile(sessionPath),
    readDataFile(profilePath(candidate)),
    readDataFile(resumePath(candidate)),
    readPersona(interviewer),
  ]);
  const task = summaryTask(params, sessionPath, { session, profile, resume, persona });
  const answer = await getRunner()(task);
  try {
    return toSessionSummary(parseJSON(answer));
  } catch (err) {
    // Models occasionally write broken JSON; a second try usually works
    console.warn(`Asking for the feedback again: ${(err as Error).message}`);
    return toSessionSummary(parseJSON(await getRunner()(task)));
  }
}

async function updateProfile(params: AnalysisParams, summary: SessionSummary): Promise<void> {
  const { candidate } = params;
  const sessionPath = toVirtualPath(params.sessionFile);
  // Read inside the queue so a chained update sees the previous one's result
  const [profile, resume, session, sessions] = await Promise.all([
    readDataFile(profilePath(candidate)),
    readDataFile(resumePath(candidate)),
    readDataFile(sessionPath),
    readSessions(candidate),
  ]);
  // Newest first; a session that ended later has its own update after this one
  const current = sessions.findIndex((s) => sessionPath.endsWith(`/${s.name}.md`));
  const task = profileTask(params, sessionPath, summary, {
    profile,
    resume,
    session,
    earlierSessions: sessions.slice(current + 1),
  });
  // Strict: a truncated or untagged reply must never replace the profile
  const ask = async () => extractTagged(await getRunner()(task), "profile", { strict: true });
  let updated: string;
  try {
    updated = await ask();
  } catch (err) {
    // As with the feedback, a second try usually works, for example after empty tags
    console.warn(`Asking for the notes again: ${(err as Error).message}`);
    updated = await ask();
  }
  await saveProfile(candidate, `${updated}\n`);
}
