import type { TextFile } from "../../shared/documents.ts";
import { createOpenRouterRunner } from "../../shared/openrouter.ts";
import { extractTagged, parseJSON, toSessionSummary } from "../../shared/output.ts";
import { type AgentTask, RunError } from "../../shared/runner.ts";
import type { SessionRecord } from "../../shared/session-record.ts";
import { profileTask, sessionsPath, summaryTask } from "../../shared/tasks.ts";
import { readPersona } from "./interview.ts";
import { type InterviewSettings, SettingsError } from "./settings.ts";
import type { Job, SpaceStore } from "./store.ts";

/** Model requests per step, also over restarts */
const MAX_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [10_000, 60_000];

export interface JobContext {
  store: SpaceStore;
  readInterviewer: (id: string) => TextFile;
  settings: () => InterviewSettings;
  /** Aborted when the visitor deletes their data */
  signal: AbortSignal;
}

/** Makes one model request for a finished session's next step, and saves what became of it. */
export async function runJob(job: Job, context: JobContext): Promise<void> {
  const { store, settings, signal } = context;
  const { id, step } = job;
  // Only after a restart in the middle of the last one
  if (job.attempts >= MAX_ATTEMPTS) return store.failJob(id, step);
  const attempts = job.attempts + 1;
  try {
    const { model, openRouter } = settings();
    // The job does its own retrying, which has to survive a restart
    const run = createOpenRouterRunner(model, openRouter, { maxAttempts: 1 });
    const ask = (task: AgentTask) => {
      store.countAttempt(id, step);
      return run({ ...task, signal });
    };
    if (step === "score") await score(job, context, ask);
    else await updateNotes(job, context, ask);
  } catch (err) {
    if (signal.aborted) return;
    // The runner has logged its own errors. Others can quote the answer, so only their step is logged.
    if (!(err instanceof RunError)) {
      const reason = err instanceof SettingsError ? err.message : "unusable answer";
      console.error(`${step === "score" ? "Scoring" : "Notes"}: ${reason}`);
    }
    const final = err instanceof RunError ? !err.retryable : err instanceof SettingsError;
    if (final || attempts >= MAX_ATTEMPTS) store.failJob(id, step);
    else store.delayJob(id, Date.now() + (RETRY_DELAYS_MS[attempts - 1] ?? 0));
  }
}

type Ask = (task: AgentTask) => Promise<string>;

/** What both steps are told about the session */
function describe({ name, interviewer, position, mode }: Job, store: SpaceStore) {
  const candidate = store.spaceName();
  const params = { candidate, interviewer, position: position ?? undefined, mode };
  return { params, path: `${sessionsPath(candidate)}/${name}.md` };
}

async function score(job: Job, { store, readInterviewer }: JobContext, ask: Ask): Promise<void> {
  const { params, path } = describe(job, store);
  const files = {
    session: store.session(job.name)?.transcript ?? null,
    profile: store.single("notes"),
    resume: store.single("resume"),
  };
  const persona = await readPersona(readInterviewer(job.interviewer));
  const answer = await ask(summaryTask(params, path, { ...files, persona }));
  store.saveScore(job.id, toSessionSummary(parseJSON(answer)));
}

async function updateNotes(job: Job, { store }: JobContext, ask: Ask): Promise<void> {
  const { params, path } = describe(job, store);
  const sessions: SessionRecord[] = store.sessions();
  const index = sessions.findIndex((s) => s.name === job.name);
  const session = sessions[index];
  if (!session?.summary) throw new Error("The session has no feedback");
  const task = profileTask(params, path, session.summary, {
    profile: store.single("notes"),
    resume: store.single("resume"),
    session: session.transcript,
    earlierSessions: sessions.slice(index + 1),
  });
  // Strict: a cut-off answer must never replace the notes
  const notes = extractTagged(await ask(task), "profile", { strict: true });
  store.saveNotes(job.id, `${notes}\n`);
}
