import type { SessionSummary } from "../../../../shared/output.ts";
import type { HistoryMessage, SessionParams } from "../../../../shared/session-params.ts";
import { canRetry, type Feedback, NO_FEEDBACK } from "../../../../shared/session-record.ts";
import { isTooShort } from "../../../../shared/too-short.ts";
import { analyzeSession, queueProfileUpdate } from "../llm/agent.ts";
import { runningSessions, saveFeedback } from "../storage/feedback.ts";
import { readSession, sessionPath } from "../storage/session-reader.ts";

// The user still sees the feedback if only saving it fails
const save = (sessionFile: string, feedback: Feedback) =>
  saveFeedback(sessionFile, feedback).catch((err) =>
    console.error(`Couldn't save the feedback for ${sessionFile}:`, err),
  );

/**
 * Scores a saved session and records how far it got. Returns the feedback, or null if scoring
 * failed or the call was too short to judge. The coach's notes are updated in the background.
 */
export async function scoreSession(
  params: SessionParams & { history: HistoryMessage[] },
  sessionFile: string,
): Promise<SessionSummary | null> {
  if (isTooShort(params.history)) {
    await save(sessionFile, { ...NO_FEEDBACK, scoreStatus: "too_short" });
    return null;
  }
  return score(params, sessionFile);
}

async function score(params: SessionParams, sessionFile: string): Promise<SessionSummary | null> {
  runningSessions.add(sessionFile);
  await save(sessionFile, { ...NO_FEEDBACK, scoreStatus: "scoring" });
  const analysis = analyzeSession({ ...params, sessionFile });
  let summary: SessionSummary;
  try {
    summary = await analysis.summary;
  } catch (err) {
    console.error(`Session analysis failed (transcript saved to ${sessionFile}):`, err);
    await save(sessionFile, { ...NO_FEEDBACK, scoreStatus: "failed" });
    runningSessions.delete(sessionFile);
    return null;
  }
  await trackNotes(sessionFile, summary, analysis.profileUpdated);
  return summary;
}

/** Records the notes update, which goes on in the background. */
async function trackNotes(
  sessionFile: string,
  summary: SessionSummary,
  profileUpdated: Promise<boolean>,
): Promise<void> {
  const done = { scoreStatus: "done", summary } as const;
  await save(sessionFile, { ...done, notesStatus: "updating" });
  void profileUpdated
    .then((updated) => save(sessionFile, { ...done, notesStatus: updated ? "done" : "failed" }))
    .finally(() => runningSessions.delete(sessionFile));
}

/** "Try again": repeats only what failed, in the background. */
export async function retrySession(
  candidate: string,
  name: string,
): Promise<"started" | "missing" | "refused"> {
  const session = await readSession(candidate, name);
  if (!session) return "missing";
  const { interviewer, position, mode, summary } = session;
  const sessionFile = sessionPath(candidate, name);
  if (!canRetry(session) || !interviewer || runningSessions.has(sessionFile)) return "refused";

  // Before anything is awaited, so a second click finds it running
  runningSessions.add(sessionFile);
  const params = {
    candidate,
    interviewer,
    position: position ?? undefined,
    mode: mode ?? "interview",
  };
  if (summary) {
    const update = queueProfileUpdate({ ...params, sessionFile }, Promise.resolve(summary));
    await trackNotes(sessionFile, summary, update);
  } else {
    // The page reads the status right after the answer
    await save(sessionFile, { ...NO_FEEDBACK, scoreStatus: "scoring" });
    void score(params, sessionFile);
  }
  return "started";
}
