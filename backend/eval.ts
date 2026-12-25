/**
 * End-to-end eval for the LLM side: runs the real prompt / summary / profile-update paths against
 * a scratch copy of data/, checks each output, and has a judge model grade the reasoning.
 *
 *   bun run eval                                   # everything, configured LLM_MODEL
 *   bun run eval prompt --mode practice            # one step
 *   bun run eval --model openai:gpt-5.5 --no-judge # another provider, checks only
 *
 * Data: --data fixture (default) uses the synthetic candidate in eval-fixtures/, whose newest
 * session isn't in its profile yet — the same state the app is in when a session ends.
 * --data real uses a copy of data/ (candidate "roman" unless --candidate is given).
 *
 * Options: --data, --candidate, --interviewer, --position, --mode, --session <file>, --model,
 * --effort, --judge-model, --no-judge, --results <file> (checks and outputs as JSON, used by
 * compare.ts). Exits 1 if any check fails. Real data/ is never written.
 */
import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: opts, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    data: { type: "string", default: "fixture" },
    candidate: { type: "string" },
    interviewer: { type: "string", default: "technical" },
    position: { type: "string" },
    mode: { type: "string" },
    session: { type: "string" },
    model: { type: "string" },
    effort: { type: "string" },
    "judge-model": { type: "string" },
    "no-judge": { type: "boolean", default: false },
    results: { type: "string" },
  },
});
const steps = positionals.length ? positionals : ["prompt", "summary", "profile"];
for (const s of steps) {
  if (!["prompt", "summary", "profile"].includes(s)) throw new Error(`Unknown step: ${s}`);
}

if (opts.mode && opts.mode !== "interview" && opts.mode !== "practice") {
  throw new Error("--mode must be interview or practice");
}
if (opts.data !== "fixture" && opts.data !== "real") throw new Error("--data must be fixture or real");
const useFixture = opts.data === "fixture";

// Must be set before the app modules load: paths and the runner read them at import time
const realData = resolve(import.meta.dir, "../data");
const scratch = await mkdtemp(join(process.env.TMPDIR || tmpdir(), "coach-eval-"));
if (useFixture) {
  // Interviewer personas are shared app config; everything candidate-specific is synthetic
  await cp(join(realData, "interviewers"), join(scratch, "data/interviewers"), { recursive: true });
  await cp(resolve(import.meta.dir, "eval-fixtures/data"), join(scratch, "data"), { recursive: true });
} else {
  await cp(realData, join(scratch, "data"), { recursive: true });
}
process.env.DATA_DIR = join(scratch, "data");
if (opts.model) process.env.LLM_MODEL = opts.model;
if (opts.effort) process.env.LLM_EFFORT = opts.effort;

const { generatePrompt, analyzeSession, profileUpdatesSettled } = await import(
  "./src/features/llm/agent.ts"
);
const { createRunner } = await import("./src/features/llm/runners/index.ts");
const { parseModelConfig } = await import("./src/features/llm/runners/config.ts");
const { parseJSON } = await import("./src/features/llm/output.ts");
const { listSessions } = await import("./src/features/llm/virtual-fs.ts");
const { GREETING } = await import("./src/features/llm/system-prompt.ts");
type Mode = "practice" | "interview";

const candidate = opts.candidate ?? (useFixture ? "alex-rivera" : "roman");
const { interviewer } = opts;
const position = opts.position ?? (useFixture ? "platform-engineer" : undefined);
const candidateDir = join(scratch, "data/candidates", candidate);
const config = parseModelConfig();
// The judge runs at high effort: its verdicts gate the eval, so they should be steady
const judge = opts["no-judge"]
  ? null
  : createRunner(parseModelConfig(opts["judge-model"] || process.env.LLM_MODEL || undefined, "high"));

// --- results ---

type Check = { step: string; name: string; ok: boolean; detail?: string };
const results: Check[] = [];
const check = (step: string, name: string, ok: boolean, detail?: string) => {
  results.push({ step, name, ok, detail });
  console.log(`${ok ? "\x1b[32m✓" : "\x1b[31m✗"} [${step}] ${name}\x1b[0m${detail ? `  — ${detail}` : ""}`);
};

async function judgeOutput(step: string, rubric: string, material: string) {
  if (!judge) return;
  try {
    const raw = await judge({
      systemPrompt:
        "You grade the output of an interview-coaching app strictly against a rubric. " +
        "Answer with only this JSON: " +
        '{"criteria":[{"name":"<short>","pass":<bool>,"why":"<one sentence>"}]}',
      message: `<rubric>\n${rubric}\n</rubric>\n\n${material}`,
      label: `Judging ${step}`,
      // High effort over a whole profile plus transcript can take a couple of minutes
      timeoutMs: 240_000,
    });
    const verdict = parseJSON(raw) as { criteria?: { name: string; pass: boolean; why: string }[] };
    if (!verdict.criteria?.length) throw new Error("judge returned no criteria");
    for (const c of verdict.criteria) check(step, `judge: ${c.name}`, c.pass === true, c.why);
  } catch (err) {
    check(step, "judge ran", false, (err as Error).message);
  }
}

/** What each step was given and answered, so compare.ts can put two models side by side */
const outputs: { step: string; input: string; output: string; seconds: number }[] = [];
const secondsSince = (started: number) => (Date.now() - started) / 1000;

const read = (path: string) => Bun.file(path).text();

async function sessionsText(): Promise<string> {
  const names = await listSessions(`/candidates/${candidate}/sessions`);
  const texts = await Promise.all(
    names.map(async (n) => `<session file="${n}">\n${await read(join(candidateDir, "sessions", n))}\n</session>`),
  );
  return texts.join("\n\n");
}
const save = (name: string, content: string) => Bun.write(join(scratch, name), content);

// --- steps ---

async function evalPrompt(mode: Mode) {
  const step = `prompt:${mode}`;
  const started = Date.now();
  let prompt: string;
  try {
    prompt = await generatePrompt({ candidate, interviewer, position, mode, durationMinutes: 20 });
  } catch (err) {
    return check(step, "generates", false, (err as Error).message);
  }
  const seconds = secondsSince(started);
  await save(`prompt-${mode}.txt`, prompt);
  check(step, "generates", true, `${prompt.length} chars in ${seconds.toFixed(0)}s`);
  check(step, "substantial (>1500 chars)", prompt.length > 1500);
  check(step, "no leftover <prompt> tags", !/<\/?prompt>/i.test(prompt));

  const resume = await read(join(candidateDir, "resume.md")).catch(() => "");
  const profile = await read(join(candidateDir, "profile.md")).catch(() => "");
  // The judge sees what the prompt writer could see (its file tools reach every session), so
  // facts drawn from them aren't flagged as invented
  const allSessions = await sessionsText();
  const positionText = position
    ? await read(join(scratch, "data/positions", `${position}.md`)).catch(() => "")
    : "";
  const input = `<resume>\n${resume}\n</resume>\n\n<profile>\n${profile}\n</profile>\n\n<sessions>\n${allSessions}\n</sessions>\n\n<position>\n${positionText}\n</position>`;
  outputs.push({ step, input, output: prompt, seconds });
  await judgeOutput(
    step,
    `This is a system prompt written for a small real-time voice model acting as a ${
      mode === "practice" ? "supportive practice coach" : "realistic interviewer (no coaching or feedback)"
    }. The app has ALREADY spoken this greeting as the agent's first turn: "${GREETING}"
Criteria (one entry each):
1. greeting: tells the agent not to greet again, re-introduce itself, restart, or ask the candidate to introduce themselves again
2. tts: tells the agent to speak plainly with no markdown/formatting
3. one-question: tells the agent to ask one question at a time
4. fragments: tells the agent answers may arrive in fragments and to let the candidate continue
5. career: contains a career summary consistent with the resume (roles, companies, timeframes); any other detail is backed by the resume, profile, past sessions or position, nothing is invented
6. role-fit: behaviour matches the ${mode} role${mode === "interview" ? " (no feedback during the session)" : " (gives feedback, targets weak areas)"}
7. pacing: paces for a 20-minute session
8. self-contained: a small model could follow it with no other context`,
    `${input}\n\n<generated-prompt>\n${prompt}\n</generated-prompt>`,
  );
}

async function pickSession(): Promise<string> {
  if (opts.session) return join(candidateDir, "sessions", opts.session);
  // The app always assesses the newest session; an older one would be judged against a profile
  // that already knows what came after it
  const newest = (await listSessions(`/candidates/${candidate}/sessions`)).at(-1);
  if (!newest) throw new Error(`No sessions for ${candidate}`);
  return join(candidateDir, "sessions", newest);
}

async function evalSummaryAndProfile(withProfile: boolean) {
  const sessionFile = await pickSession();
  const transcript = await read(sessionFile);
  const meta = (key: string) => transcript.match(new RegExp(`^${key}: (.+)$`, "m"))?.[1]?.trim();
  const mode = (opts.mode ?? meta("mode") ?? "interview") as Mode;
  const sessionInterviewer = meta("interviewer") ?? interviewer;
  const profilePath = join(candidateDir, "profile.md");
  const profileBefore = await read(profilePath).catch(() => "");
  // Both steps take the spelling of names from it, so the judge needs it to check them
  const resume = await read(join(candidateDir, "resume.md"));
  console.log(`\nSession: ${sessionFile.split("/").pop()} (${mode}, ${sessionInterviewer})`);

  let summary;
  const started = Date.now();
  try {
    summary = await analyzeSession({
      candidate,
      interviewer: sessionInterviewer,
      position: meta("position"),
      mode,
      sessionFile,
    });
  } catch (err) {
    check("summary", "generates", false, (err as Error).message);
    return;
  }
  const summaryDone = Date.now();
  const profileSeconds = profileUpdatesSettled(candidate).then(() => secondsSince(summaryDone));
  await save("summary.json", JSON.stringify(summary, null, 2));
  const input = `<resume>\n${resume}\n</resume>\n\n<prior-profile>\n${profileBefore}\n</prior-profile>\n\n<transcript>\n${transcript}\n</transcript>`;
  outputs.push({
    step: "summary",
    input,
    output: JSON.stringify(summary, null, 2),
    seconds: (summaryDone - started) / 1000,
  });
  check("summary", "generates valid JSON", true, `score ${summary.score}/10`);
  check("summary", "score in 1-10", summary.score >= 1 && summary.score <= 10);
  check("summary", "2-4 strengths", summary.strengths.length >= 2 && summary.strengths.length <= 4);
  check("summary", "2-4 needsWork", summary.needsWork.length >= 2 && summary.needsWork.length <= 4);
  check("summary", "2-3 nextSteps", summary.nextSteps.length >= 2 && summary.nextSteps.length <= 3);
  check("summary", "has overall summary", summary.summary.length > 20);
  await judgeOutput(
    "summary",
    `Grade this assessment of the candidate's session.
Criteria (one entry each):
1. grounded: every strength and weakness is supported by the transcript; comparisons with earlier sessions must be supported by the prior profile (reasonable interpretation of what was said is fine; invented facts are not)
2. fair-score: the score is reasonable for the performance shown
3. events: app events and voice-agent glitches (System: blocks, nudges, a repeated greeting, dropped calls) are not counted against the candidate
4. actionable: next steps are specific and actionable
5. names: people, companies and products are spelled as in the resume, even where the transcript misheard them, and the candidate isn't given a gender the sources don't state`,
    `${input}\n\n<summary>\n${JSON.stringify(summary, null, 2)}\n</summary>`,
  );

  if (!withProfile) return;
  const seconds = await profileSeconds;
  const profile = await read(profilePath).catch(() => "");
  await save("profile-after.md", profile);
  const changed = profile !== profileBefore;
  check("profile", "updated on disk", changed && profile.length > 0);
  if (!changed) return;
  outputs.push({ step: "profile", input, output: profile, seconds });
  for (const heading of [
    "## Session History",
    "## Skill Tracker",
    "## Patterns & Observations",
    "## Recommended Next Focus",
  ]) {
    check("profile", `has "${heading}"`, profile.includes(heading));
  }
  check("profile", "under 200 lines", profile.split("\n").length < 200, `${profile.split("\n").length} lines`);
  check("profile", "history records the score", profile.includes(`${summary.score}/10`));
  await judgeOutput(
    "profile",
    `Grade this profile update. The new session's summary scored ${summary.score}/10.
Criteria (one entry each):
1. folded-in: the new session's findings are reflected in the skill tracker and recommendations
2. preserved: earlier history and still-relevant observations were kept, not wiped
3. consistent: no contradictions between sections
4. focused: recommendations are concrete and prioritised
5. names: people, companies and products are spelled as in the resume, even where the transcript misheard them, and the candidate isn't given a gender the sources don't state`,
    `<resume>\n${resume}\n</resume>\n\n<profile-before>\n${profileBefore}\n</profile-before>\n\n<transcript>\n${transcript}\n</transcript>\n\n<session-summary>\n${JSON.stringify(summary)}\n</session-summary>\n\n<profile-after>\n${profile}\n</profile-after>`,
  );
}

// --- run ---

console.log(`Model: ${config.provider}:${config.model} (effort ${config.effort ?? "default"})`);
console.log(`Data: ${opts.data} (candidate ${candidate})`);
console.log(`Judge: ${judge ? opts["judge-model"] || "same as model" : "off"}`);
console.log(`Scratch: ${scratch}\n`);

if (steps.includes("prompt")) {
  const modes: Mode[] = opts.mode ? [opts.mode as Mode] : ["interview", "practice"];
  await Promise.all(modes.map(evalPrompt));
}
if (steps.includes("summary") || steps.includes("profile")) {
  await evalSummaryAndProfile(steps.includes("profile"));
}

if (opts.results) await Bun.write(opts.results, JSON.stringify({ results, outputs }));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Outputs in ${scratch}`);
process.exit(failed.length ? 1 : 0);
