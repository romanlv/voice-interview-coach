/**
 * Runs the eval on two models with the same input and shows where they differ: how often each
 * passes every check, how long each step takes, and a blind side-by-side review by a judge model
 * with suggested prompt fixes.
 *
 *   bun run compare                                 # LLM_MODEL against the default Claude model
 *   bun run compare summary --runs 1                # one step, quickest
 *   bun run compare --model openrouter:a/b --baseline claude-code:claude-opus-5-6
 *
 * Options: --model, --baseline, --judge-model (default: the baseline), --runs (default 3),
 * --effort (for --model only), --no-review, plus eval's --data, --candidate, --interviewer,
 * --position, --mode and --session. Every output and log stays in the printed folder.
 */
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parseJSON } from "./src/features/llm/output.ts";
import { DEFAULT_MODEL, parseModelConfig } from "./src/features/llm/runners/config.ts";
import { createRunner } from "./src/features/llm/runners/index.ts";

const PASSED_ON = ["data", "candidate", "interviewer", "position", "mode", "session"] as const;

const { values: opts, positionals: steps } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    model: { type: "string", default: process.env.LLM_MODEL || DEFAULT_MODEL },
    baseline: { type: "string", default: DEFAULT_MODEL },
    "judge-model": { type: "string" },
    runs: { type: "string", default: "3" },
    effort: { type: "string" },
    "no-review": { type: "boolean", default: false },
    data: { type: "string" },
    candidate: { type: "string" },
    interviewer: { type: "string" },
    position: { type: "string" },
    mode: { type: "string" },
    session: { type: "string" },
  },
});
const runs = Number(opts.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs must be a whole number from 1");
if (opts.model === opts.baseline && !opts.effort) {
  throw new Error(`Both models are ${opts.model}; set --model or --baseline`);
}
const judgeModel = opts["judge-model"] || opts.baseline;

type Check = { step: string; name: string; ok: boolean; detail?: string };
type Output = { step: string; input: string; output: string; seconds: number };
type EvalRun = { results: Check[]; outputs: Output[] };

const out = await mkdtemp(join(process.env.TMPDIR || tmpdir(), "coach-compare-"));
const sides = [
  { key: "model", spec: opts.model, effort: opts.effort },
  { key: "baseline", spec: opts.baseline, effort: undefined },
] as const;

/** Each run is its own process: the app modules read the model and data folder at import time. */
async function runEval(side: (typeof sides)[number], n: number): Promise<EvalRun | null> {
  const dir = join(out, `${side.key}-${n}`);
  await mkdir(dir);
  const file = join(dir, "results.json");
  const args = [...steps, "--model", side.spec, "--judge-model", judgeModel, "--results", file];
  if (side.effort) args.push("--effort", side.effort);
  for (const name of PASSED_ON) if (opts[name]) args.push(`--${name}`, opts[name]);

  const started = Date.now();
  const log = Bun.file(join(dir, "log.txt"));
  await Bun.spawn(["bun", join(import.meta.dir, "eval.ts"), ...args], {
    cwd: import.meta.dir,
    stdout: log,
    stderr: log,
  }).exited;
  // Exit code 1 only means a check failed; without a results file the eval itself broke
  if (!(await Bun.file(file).exists())) {
    console.log(`✗ ${side.spec} run ${n} broke, see ${dir}/log.txt`);
    return null;
  }
  const run = (await Bun.file(file).json()) as EvalRun;
  await Promise.all(
    run.outputs.map((o) => Bun.write(join(dir, `${o.step.replace(":", "-")}.txt`), o.output)),
  );
  const passed = run.results.filter((r) => r.ok).length;
  console.log(
    `✓ ${side.spec} run ${n}: ${passed}/${run.results.length} checks in ${((Date.now() - started) / 1000).toFixed(0)}s`,
  );
  return run;
}

console.log(`Model:    ${opts.model}\nBaseline: ${opts.baseline}\nJudge:    ${judgeModel}\nFolder:   ${out}\n`);
const numbers = Array.from({ length: runs }, (_, i) => i + 1);
const [model, baseline] = (await Promise.all(
  sides.map(async (side) =>
    (await Promise.all(numbers.map((n) => runEval(side, n)))).filter((r) => r !== null),
  ),
)) as [EvalRun[], EvalRun[]];
if (!model.length || !baseline.length) process.exit(1);

// --- checks ---

// The judge writes the names, so "1. Greeting" and "greeting" must count as one check
const keyOf = (c: Check) =>
  `[${c.step}] ${c.name.toLowerCase().replace(/^judge: (\d+\.\s*)?/, "judge: ")}`;
const checksNamed = (all: EvalRun[], key: string) =>
  all.flatMap((r) => r.results).filter((c) => keyOf(c) === key);
const rate = (checks: Check[]) => `${checks.filter((c) => c.ok).length}/${checks.length}`;
const average = (all: EvalRun[], step: string) => {
  const times = all.flatMap((r) => r.outputs.filter((o) => o.step === step).map((o) => o.seconds));
  return times.length ? `${(times.reduce((a, b) => a + b, 0) / times.length).toFixed(1)}s` : "-";
};
const stepNames = [...new Set([...model, ...baseline].flatMap((r) => r.outputs.map((o) => o.step)))];

console.log("\nAverage time");
console.table(
  Object.fromEntries(
    stepNames.map((s) => [s, { model: average(model, s), baseline: average(baseline, s) }]),
  ),
);

const keys = [...new Set([...model, ...baseline].flatMap((r) => r.results.map(keyOf)))];
const uneven = keys.filter((k) =>
  [...checksNamed(model, k), ...checksNamed(baseline, k)].some((c) => !c.ok),
);
console.log(`\nChecks passed (${keys.length - uneven.length} others always pass for both)`);
if (uneven.length) {
  console.table(
    Object.fromEntries(
      uneven.map((k) => [
        k,
        { model: rate(checksNamed(model, k)), baseline: rate(checksNamed(baseline, k)) },
      ]),
    ),
  );
}
for (const [name, all] of [["model", model], ["baseline", baseline]] as const) {
  for (const k of uneven) {
    for (const c of checksNamed(all, k).filter((x) => !x.ok)) {
      console.log(`✗ ${name} ${k}${c.detail ? ` — ${c.detail}` : ""}`);
    }
  }
}

// --- side-by-side review of the first run ---

type Difference = { what: string; better: "A" | "B" | "same"; promptFix?: string };

async function review(step: string, index: number) {
  const ours = model[0]?.outputs.find((o) => o.step === step);
  const theirs = baseline[0]?.outputs.find((o) => o.step === step);
  if (!ours || !theirs) return { step, error: "one of the models gave no output" };
  // The judge isn't told which is which, and the order alternates so position can't favor one
  const oursIsA = index % 2 === 0;
  const [a, b] = oursIsA ? [ours, theirs] : [theirs, ours];
  try {
    const raw = await createRunner(parseModelConfig(judgeModel, "high"))({
      systemPrompt:
        "Two models did the same task in an interview-coaching app. Compare their reasoning, not " +
        "their wording: facts missed, invented or misread, wrong conclusions, unfair scores, " +
        "contradictions, instructions not followed. List only differences that matter, at most 5, " +
        "most important first. promptFix is one sentence to add to the task's system prompt that " +
        "would have prevented the weaker answer; leave it out if no wording would. " +
        "Answer with only this JSON: " +
        '{"differences":[{"what":"<one or two sentences>","better":"A"|"B"|"same","promptFix":"<optional>"}]}',
      message: `<task>${step}</task>\n\n<input>\n${a.input}\n</input>\n\n<answer-A>\n${a.output}\n</answer-A>\n\n<answer-B>\n${b.output}\n</answer-B>`,
      label: `Comparing ${step}`,
      timeoutMs: 240_000,
    });
    const { differences = [] } = parseJSON(raw) as { differences?: Difference[] };
    return { step, oursIsA, differences };
  } catch (err) {
    return { step, error: (err as Error).message };
  }
}

if (!opts["no-review"]) {
  const reviews = await Promise.all(stepNames.map(review));
  for (const r of reviews) {
    console.log(`\n## ${r.step}`);
    if ("error" in r) {
      console.log(`Not reviewed: ${r.error}`);
      continue;
    }
    if (!r.differences.length) console.log("No differences that matter.");
    // The judge's text says A and B, so name them
    console.log(`(A = ${r.oursIsA ? "model" : "baseline"}, B = ${r.oursIsA ? "baseline" : "model"})`);
    for (const d of r.differences) {
      const winner = d.better === "same" ? "even" : (d.better === "A") === r.oursIsA ? "model" : "baseline";
      console.log(`- [${winner} better] ${d.what}${d.promptFix ? `\n  Prompt fix: ${d.promptFix}` : ""}`);
    }
  }
}
console.log(`\nOutputs and logs: ${out}`);
