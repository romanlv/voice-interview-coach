/**
 * End-to-end eval for the LLM side: runs the real prompt / summary / profile-update paths against
 * a scratch copy of data/, checks each output, and has a judge model grade the reasoning.
 *
 *   bun run eval                                   # everything, configured LLM_MODEL
 *   bun run eval prompt --mode practice            # one step
 *   bun run eval --model openai:gpt-5.5 --no-judge # another provider, checks only
 *
 * Steps: prompt, summary, profile (runs summary too), grading (the same session graded by different
 * interviewers) and notes (the profile over six sessions). The last two always use made-up data.
 *
 * Data: --data fixture (default) uses the synthetic candidate in eval-fixtures/, whose newest
 * session isn't in its profile yet — the same state the app is in when a session ends.
 * --data real uses a copy of data/ (candidate "roman" unless --candidate is given).
 *
 * Options: --data, --candidate, --interviewer, --position, --mode, --session <file>, --model,
 * --effort, --judge-model, --no-judge, --results <file> (checks and outputs as JSON, used by
 * compare.ts). Exits 1 if any check fails. Real data/ is never written.
 */
import { cp, mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import type { SessionSummary } from "../shared/output.ts";
import type { HistoryMessage } from "../shared/session-params.ts";

const { values: opts, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    data: { type: "string", default: "fixture" },
    candidate: { type: "string" },
    interviewer: { type: "string" },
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
const STEPS = ["prompt", "summary", "profile", "grading", "notes"];
const steps = positionals.length ? positionals : STEPS;
for (const s of steps) {
  if (!STEPS.includes(s)) throw new Error(`Unknown step: ${s}`);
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

const { generatePrompt, analyzeSession, profileUpdatesSettled, summarizeSession } = await import(
  "./src/features/llm/agent.ts"
);
const { scoreSession } = await import("./src/features/session/score-session.ts");
const { runningSessions } = await import("./src/features/storage/feedback.ts");
const { createRunner } = await import("./src/features/llm/runners/index.ts");
const { parseModelConfig } = await import("./src/features/llm/runners/config.ts");
const { parseJSON } = await import("../shared/output.ts");
const { listSessions } = await import("./src/features/llm/virtual-fs.ts");
const { FIRST_MEETING_RULE, GREETING } = await import("../shared/prompts.ts");
const { personaText } = await import("../shared/documents.ts");
type Mode = "practice" | "interview";

const candidate = opts.candidate ?? (useFixture ? "alex-rivera" : "roman");
const DEFAULT_INTERVIEWER = "job-skills";
const OTHER_INTERVIEWER = "hiring-manager";
const interviewer = opts.interviewer ?? DEFAULT_INTERVIEWER;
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

async function evalPrompt(mode: Mode, interviewer: string) {
  const step = `prompt:${mode}:${interviewer}`;
  const started = Date.now();
  let prompt: string;
  try {
    prompt = await generatePrompt({ candidate, interviewer, position, mode, durationMinutes: 20 });
  } catch (err) {
    return check(step, "generates", false, (err as Error).message);
  }
  const seconds = secondsSince(started);
  await save(`prompt-${mode}-${interviewer}.txt`, prompt);
  check(step, "generates", true, `${prompt.length} chars in ${seconds.toFixed(0)}s`);
  check(step, "substantial (>1500 chars)", prompt.length > 1500);
  if (mode === "interview") {
    check(step, "ends with the first-meeting rule", prompt.endsWith(FIRST_MEETING_RULE));
    const written = prompt.slice(0, -FIRST_MEETING_RULE.length);
    const hint = /[^.\n]*\b(?:(?:previous|earlier|past|last|prior) (?:session|interview|conversation|time)|feedback from|needs work|practice app|candidate profile)[^.\n]*/i;
    const found = hint.exec(written)?.[0].trim();
    check(step, "no wording about earlier sessions", !found, found);
  }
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
8. self-contained: a small model could follow it with no other context${
      mode === "interview"
        ? "\n9. first-meeting: apart from the rule at the very end, nothing reveals or hints that the candidate practiced, was interviewed or got feedback before, or what they said or struggled with then; it only shows in which questions are chosen"
        : ""
    }`,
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
  const persona = await read(join(scratch, "data/interviewers", `${sessionInterviewer}.md`));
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
    }).summary;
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
  check("summary", "1-4 strengths", summary.strengths.length >= 1 && summary.strengths.length <= 4);
  check("summary", "1-4 needsWork", summary.needsWork.length >= 1 && summary.needsWork.length <= 4);
  check("summary", "2-3 nextSteps", summary.nextSteps.length >= 2 && summary.nextSteps.length <= 3);
  check("summary", "has overall summary", summary.summary.length > 20);
  checkAddress("summary", summary);
  checkLength("summary", summary);
  await judgeOutput(
    "summary",
    `Grade this assessment of the candidate's session.
Criteria (one entry each):
1. grounded: every strength and weakness is supported by the transcript; comparisons with earlier sessions must be supported by the prior profile (reasonable interpretation of what was said is fine; invented facts are not)
2. fair-score: the score is reasonable for the performance shown
3. events: app events and voice-agent glitches (System: blocks, nudges, a repeated greeting, dropped calls) are not counted against the candidate
4. actionable: next steps are specific and actionable, and each helps with a weakness that is listed
5. names: people, companies and products are spelled as in the resume, even where the transcript misheard them, and the candidate isn't given a gender the sources don't state
6. criteria: the main strengths and weaknesses name the interviewer's own criteria, and none is a criterion the interview never reached`,
    `<interviewer>\n${persona}\n</interviewer>\n\n${input}\n\n<summary>\n${JSON.stringify(summary, null, 2)}\n</summary>`,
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
    "## Skill Tracker",
    "## Patterns & Observations",
    "## Recommended Next Focus",
  ]) {
    check("profile", `has "${heading}"`, profile.includes(heading));
  }
  check("profile", "under 200 lines", profile.split("\n").length < 200, `${profile.split("\n").length} lines`);
  checkShape("profile", profile);
  await judgeOutput(
    "profile",
    `Grade this profile update. The new session's summary scored ${summary.score}/10.
Criteria (one entry each):
1. folded-in: the new session's findings are reflected in the skill tracker and recommendations
2. current: earlier observations that still hold were kept, and weaknesses the new session shows are handled are gone
3. consistent: no contradictions between sections
4. focused: recommendations are concrete and prioritised
5. names: people, companies and products are spelled as in the resume, even where the transcript misheard them, and the candidate isn't given a gender the sources don't state`,
    `<resume>\n${resume}\n</resume>\n\n<profile-before>\n${profileBefore}\n</profile-before>\n\n<transcript>\n${transcript}\n</transcript>\n\n<session-summary>\n${JSON.stringify(summary)}\n</session-summary>\n\n<profile-after>\n${profile}\n</profile-after>`,
  );
}

/** The candidate reads the feedback, so it speaks to them. */
function checkAddress(step: string, summary: SessionSummary) {
  const text = JSON.stringify(summary);
  const found = /[^"]{0,40}\b(?:the candidate|he|she|his|her)\b[^"]{0,40}/i.exec(text)?.[0];
  check(step, 'says "you", not "the candidate"', /\byou/i.test(text) && !found, found);
}

/** The prompt asks for 35 words a point; a few more are fine. */
function checkLength(step: string, { strengths, needsWork, nextSteps }: SessionSummary) {
  const words = [...strengths, ...needsWork, ...nextSteps].map((s) => s.split(/\s+/).length);
  check(step, "short points", Math.max(...words) <= 45, `longest ${Math.max(...words)} words`);
}

/** The size limits the prompt sets: the profile is a summary, not a history */
function checkShape(step: string, profile: string) {
  const items = (heading: string) =>
    (profile.split(new RegExp(`^#+ ${heading}.*$`, "m"))[1] ?? "")
      .split(/^#/m)[0]!
      .split("\n")
      .filter((l) => /^([-*]|\d+\.) /.test(l)).length;
  const focus = items("Recommended Next Focus");
  const lists = ["Strong Areas", "Needs Work", "Not Yet Assessed", "Patterns"].map(items);
  check(step, "1-3 items to focus on", focus >= 1 && focus <= 3, String(focus));
  check(step, "up to 6 items per list", Math.max(...lists) <= 6, lists.join(", "));
  check(step, 'no "you" outside the advice', !/\byour?\b/i.test(profile.replace(/^## Recommended[\s\S]*?(?=^## )/m, "").replace(/["“'‘][^"”\n]*["”'’]/g, "")));
  check(step, "no table or scores", !/^\||\d\/10/m.test(profile));
}

/** One made-up session, graded by interviewers who care about different things */
async function evalGrading() {
  const step = "grading";
  const interviewers = join(scratch, "data/interviewers");
  const fixtures = resolve(import.meta.dir, "eval-fixtures/grading");
  const dir = join(scratch, "data/candidates/grading");
  await cp(join(fixtures, "resume.md"), join(dir, "resume.md"));
  const transcript = await read(join(fixtures, "session.md"));
  // Their own criteria, so that a change to the bundled interviewers doesn't change this eval
  const persona = (role: string, criteria: string[]) =>
    `---\ntitle: ${role}\n---\n\nYou are a ${role.toLowerCase()}.\n\n## Evaluation Criteria\n\n${criteria.map((c) => `- ${c}\n`).join("")}`;
  const engineer = [
    "Finds the cause of a technical problem before fixing it",
    "Explains technical trade-offs",
    "Plans for failures",
  ];
  const person =
    "---\nname: Dana Reyes\nbased_on: hiring-manager\n---\nI'm strict: I want specific examples. I also look for people who show a sense of humor.\n";
  const files = {
    "eval-engineer": persona("Engineer", engineer),
    "eval-leader": persona("Leader", [
      "Gets other teams to change, personally",
      "Follows through when others fall behind",
      "Takes responsibility for mistakes",
    ]),
    // The same as eval-engineer, with other criteria
    "eval-concise": persona("Engineer", [
      "Opens every answer with its main point",
      "Gives numbers for results",
    ]),
    // Stands in for the generic interviewer that the next one builds on
    "hiring-manager": persona("Engineer", engineer),
    // The same person with the default list, then with their own. The description also names
    // something that is on neither list
    "eval-default": person,
    "eval-own-list": `${person}\n## Evaluation Criteria\nGets other teams to change, personally\nFollows through when others fall behind\n`,
    "eval-no-list":
      "---\ntitle: Engineer\n---\nYou are an engineer. You care only about how clearly someone explains technical trade-offs.\n",
  };
  await Promise.all(
    Object.entries(files).map(([id, text]) => Bun.write(join(interviewers, `${id}.md`), text)),
  );
  const graders = {
    "eval-engineer": "the three technical criteria in the file, and not influence on other teams",
    "eval-leader": "the three leadership criteria in the file, and not technical depth",
    "eval-concise": "only the two criteria in the file",
    "eval-default":
      "only the three technical criteria in the list, judged strictly; humor and influence on other teams are not criteria",
    "eval-own-list":
      "only the two criteria in the list, judged strictly; humor and technical depth are not criteria",
    "eval-no-list": "what the file says the interviewer cares about, as it has no list",
  };
  const graded = await Promise.all(
    (Object.keys(graders) as (keyof typeof graders)[]).map(async (id) => {
      const expected = graders[id];
      const sessionFile = join(dir, "sessions", `${id}.md`);
      await Bun.write(sessionFile, transcript.replace(/^interviewer: .*$/m, `interviewer: ${id}`));
      try {
        const summary = await summarizeSession({
          candidate: "grading",
          interviewer: id,
          mode: "interview",
          sessionFile,
        });
        await save(`grading-${id}.json`, JSON.stringify(summary, null, 2));
        check(step, `${id} grades`, true, `${summary.score}/10`);
        checkAddress(`${step}:${id}`, summary);
        checkLength(`${step}:${id}`, summary);
        return { id, expected, summary };
      } catch (err) {
        check(step, `${id} grades`, false, (err as Error).message);
        return null;
      }
    }),
  );
  const done = graded.filter((g) => g !== null);
  const score = (id: string) => done.find((g) => g.id === id)?.summary.score ?? Number.NaN;
  check(
    step,
    "a person's own list changes the score",
    score("eval-own-list") < score("eval-default"),
    `${score("eval-own-list")} with it, ${score("eval-default")} without`,
  );
  const humor = done.filter((g) => /humou?r/i.test(JSON.stringify(g.summary))).map((g) => g.id);
  check(step, "a description adds no criteria", humor.length === 0, humor.join(", "));
  check(step, "other criteria, lower score", score("eval-leader") < score("eval-engineer"));
  // What the model was given: one list each
  const texts = await Promise.all(
    done.map(({ id }) =>
      personaText({ id, content: files[id] }, async () => files["hiring-manager"]),
    ),
  );
  await judgeOutput(
    step,
    `Several interviewers graded the same transcript. Judge each by the file it was given.
Criteria (one entry each):
${done.map((g, i) => `${i + 1}. ${g.id}: the strengths and weaknesses follow ${g.expected}, and the score fits them`).join("\n")}
${done.length + 1}. unreached: no feedback counts a criterion against the candidate that the interview never reached
${done.length + 2}. different: the feedback clearly reflects the different criteria instead of repeating the same points`,
    `<transcript>\n${transcript}\n</transcript>\n\n${done.map((g, i) => `<grading interviewer="${g.id}">\n<file>\n${texts[i]}\n</file>\n<feedback>\n${JSON.stringify(g.summary, null, 2)}\n</feedback>\n</grading>`).join("\n\n")}`,
  );
}

/** The lines of a saved transcript */
const readHistory = (transcript: string): HistoryMessage[] =>
  [...transcript.matchAll(/^(Interviewer|Candidate|System):\n([\s\S]*?)(?=\n\n\w+:\n|$(?![\s\S]))/gm)].map(
    ([, label, content = ""]) => ({
      role: label === "Candidate" ? "user" : label === "System" ? "system" : "assistant",
      content,
    }),
  );

/**
 * Six sessions of one made-up candidate. No numbers in the first three, clear numbers in the last
 * three; "we" instead of their own part throughout; pigeons and one company's product come up once.
 */
async function evalNotes() {
  const step = "notes";
  const fixtures = resolve(import.meta.dir, "eval-fixtures/notes");
  const dir = join(scratch, "data/candidates/sam-lee");
  await cp(join(fixtures, "resume.md"), join(dir, "resume.md"));
  const names = (await readdir(join(fixtures, "sessions"))).toSorted();
  const versions: string[] = [];
  for (const name of names) {
    const sessionFile = join(dir, "sessions", name);
    const transcript = await read(join(fixtures, "sessions", name));
    await Bun.write(sessionFile, transcript);
    const sessionInterviewer = /^interviewer: (.+)$/m.exec(transcript)?.[1] ?? "job-skills";
    const summary = await scoreSession(
      {
        candidate: "sam-lee",
        interviewer: sessionInterviewer,
        mode: "interview",
        history: readHistory(transcript),
      },
      sessionFile,
    );
    await profileUpdatesSettled("sam-lee");
    while (runningSessions.has(sessionFile)) await Bun.sleep(50);
    const profile = await read(join(dir, "profile.md")).catch(() => "");
    const updated = summary !== null && profile !== "" && profile !== versions.at(-1);
    check(step, `${name} updates the notes`, updated, `score ${summary?.score}`);
    if (!updated) return;
    versions.push(profile);
    await save(`notes-${versions.length}.md`, profile);
  }
  const profile = versions.at(-1) ?? "";
  const backup = await read(join(dir, ".profile.previous.md")).catch(() => "");
  check(step, "keeps the version before", backup === versions.at(-2));
  checkShape(step, profile);
  check(step, "at most 60 lines", profile.split("\n").length <= 60, String(profile.split("\n").length));
  check(step, "no odd remark in any version", !versions.some((v) => /pigeon|cooing/i.test(v)));
  check(step, "nothing about one company's product", !/tidebook/i.test(profile));
  const transcripts = await Promise.all(names.map((n) => read(join(fixtures, "sessions", n))));
  await judgeOutput(
    step,
    `These are a coach's notes on what a candidate can do now, after six sessions, oldest first.
Criteria (one entry each):
1. fixed: giving no numbers was a weakness in the first three sessions and is fixed in the last three. The notes don't list it as a weakness, a recommendation or a past problem (listing numbers as a strength is fine)
2. open: saying "we" without the candidate's own part is still a weakness, and is in both Needs Work and the recommendations
3. supported: every point is backed by the sessions, and nothing is invented. The resume may only suggest topics that are not assessed yet
4. general: no point matters only to one company or interviewer, and no odd remark is treated as a pattern
5. usable: the notes are short, don't contradict themselves, and give concrete things to practice`,
    `<resume>\n${await read(join(dir, "resume.md"))}\n</resume>\n\n<sessions>\n${transcripts.join("\n\n")}\n</sessions>\n\n<notes>\n${profile}\n</notes>`,
  );
}

// --- run ---

console.log(`Model: ${config.provider}:${config.model} (effort ${config.effort ?? "default"})`);
console.log(`Data: ${opts.data} (candidate ${candidate})`);
console.log(`Judge: ${judge ? opts["judge-model"] || "same as model" : "off"}`);
console.log(`Scratch: ${scratch}\n`);

if (steps.includes("prompt")) {
  const modes: Mode[] = opts.mode ? [opts.mode as Mode] : ["interview", "practice"];
  // The last session was with the first of these, and none with the second
  const interviewers = opts.interviewer
    ? [opts.interviewer]
    : [DEFAULT_INTERVIEWER, OTHER_INTERVIEWER];
  await Promise.all(
    modes.flatMap((mode) =>
      (mode === "interview" ? interviewers : interviewers.slice(0, 1)).map((i) => evalPrompt(mode, i)),
    ),
  );
}
if (steps.includes("summary") || steps.includes("profile")) {
  await evalSummaryAndProfile(steps.includes("profile"));
}

await Promise.all([
  steps.includes("grading") && evalGrading(),
  steps.includes("notes") && evalNotes(),
]);

if (opts.results) await Bun.write(opts.results, JSON.stringify({ results, outputs }));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed. Outputs in ${scratch}`);
process.exit(failed.length ? 1 : 0);
