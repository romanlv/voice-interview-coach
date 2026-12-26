import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { HistoryMessage } from "../../shared/session-params.ts";
import { newVisitor, type Visitor } from "./visitor.ts";

const FEEDBACK = {
  score: 7,
  strengths: ["You gave PRIVATE numbers."],
  needsWork: ["Depth"],
  nextSteps: ["Practice"],
  summary: "Good",
};
const words = "word ".repeat(30).trim();
const LINES: HistoryMessage[] = [1, 2, 3].flatMap((n) => [
  { role: "assistant", content: `Question ${n}?` },
  { role: "user", content: `Answer ${n} ${words}` },
]);

// --- A fake model that knows the three tasks ---

type Step = "prompt" | "score" | "notes";
interface ModelRequest {
  step: Step;
  message: string;
}
let requests: ModelRequest[] = [];
let answers: Record<Step, () => Response | Promise<Response>>;
const logged: string[] = [];

const answer = (content: string, finish_reason = "stop") =>
  Response.json({ choices: [{ finish_reason, message: { content } }] });
const failure = (code: number) =>
  Response.json({ error: { code, message: "PRIVATE words quoted" } }, { status: code });

beforeEach(() => {
  requests = [];
  logged.length = 0;
  answers = {
    prompt: () => answer("<prompt>Ask.</prompt>"),
    score: () => answer(JSON.stringify(FEEDBACK)),
    notes: () => answer(`<profile>Notes ${requests.length}</profile>`),
  };
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.includes("turnstile")) return Response.json({ success: true });
    expect(url).toContain("openrouter.ai");
    const message: string = JSON.parse(String(init.body)).messages[1].content;
    const step = message.startsWith("Summarize")
      ? "score"
      : message.startsWith("Update")
        ? "notes"
        : "prompt";
    requests.push({ step, message });
    return answers[step]();
  });
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args.join(" ")));
  }
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  // In the future, so that alarms run only when a test runs them
  vi.setSystemTime(Date.UTC(2030, 0, 2, 9, 0));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A call that has just ended, a minute after the last one; its session's name */
async function addCall(visitor: Visitor, lines = LINES): Promise<string> {
  vi.setSystemTime(Date.now() + 60_000);
  const name = await visitor.inStore((store) => {
    const id = store.addSession({
      timeZone: "UTC",
      interviewer: "job-skills",
      interviewerLabel: "Senior colleague",
      position: null,
      jobTitle: null,
      jobText: null,
      mode: "interview",
      voice: "thalia",
      limitMinutes: 10,
    });
    store.savePrompt(id, "Ask.");
    store.takeSession(id);
    store.beginSession(id);
    for (const { role, content } of lines) store.addLine(id, role, content);
    return store.endLiveSession("user");
  });
  // Any request notices the unfinished work
  await visitor.get("space");
  return name ?? "";
}

const alarmIn = (visitor: Visitor) =>
  visitor.inStore(async (_, { storage }) => {
    const time = await storage.getAlarm();
    return time === null ? null : (time - Date.now()) / 1000;
  });
const runAlarm = (visitor: Visitor) => runDurableObjectAlarm(visitor.stub);
const read = (visitor: Visitor, name: string) => visitor.get(`candidates/me/sessions/${name}`);
const notes = async (visitor: Visitor) =>
  (await visitor.get("files/candidates/me/profile.md")).content;
const steps = () => requests.map((r) => r.step);
const retry = (visitor: Visitor, name: string) =>
  visitor.send("POST", `candidates/me/sessions/${name}/retry`);

test("a finished call is scored, then the notes are updated, with nothing personal in the log", async () => {
  const visitor = await newVisitor();
  const name = await addCall(visitor);
  expect(await read(visitor, name)).toMatchObject({ scoreStatus: "scoring", notesStatus: null });
  expect(await alarmIn(visitor)).toBe(0);
  await runAlarm(visitor);
  expect(steps()).toEqual(["score", "notes"]);
  expect(await read(visitor, name)).toMatchObject({
    scoreStatus: "done",
    notesStatus: "done",
    score: 7,
    summary: FEEDBACK,
    canRetry: false,
  });
  expect(await notes(visitor)).toBe("Notes 2\n");
  for (const text of ["Backend engineer", "Answer 3", "## Evaluation Criteria"]) {
    expect(requests[0]?.message).toContain(text);
  }
  expect(await alarmIn(visitor)).toBeNull();

  // The next one sees the first one's feedback, and the old notes are kept once
  await addCall(visitor);
  await runAlarm(visitor);
  expect(requests[3]?.message).toContain('"date":"2030-01-02"');
  expect(await visitor.inStore((store) => store.single("previous_notes"))).toBe("Notes 2\n");
  expect(logged.length).toBeGreaterThan(0);
  expect(logged.join("\n")).not.toMatch(/PRIVATE|José|word|Notes \d/);
});

test("a call too short to judge costs nothing", async () => {
  const visitor = await newVisitor();
  const name = await addCall(visitor, LINES.slice(0, 2));
  expect(await read(visitor, name)).toMatchObject({ scoreStatus: "too_short", canRetry: false });
  expect(await alarmIn(visitor)).toBeNull();
  expect(requests).toEqual([]);
});

test("a failing model gets 3 requests, and 3 more after the one Try again", async () => {
  const visitor = await newVisitor();
  const name = await addCall(visitor);
  answers.score = () => failure(500);
  const failAllThree = async () => {
    for (const delay of [10, 60, null]) {
      // oxlint-disable no-await-in-loop -- one after another
      expect(await runAlarm(visitor)).toBe(true);
      expect(await alarmIn(visitor)).toBe(delay);
      vi.setSystemTime(Date.now() + (delay ?? 0) * 1000);
      // oxlint-enable no-await-in-loop
    }
  };
  await failAllThree();
  expect(requests).toHaveLength(3);
  expect(await read(visitor, name)).toMatchObject({ scoreStatus: "failed", canRetry: true });

  expect((await retry(visitor, name)).status).toBe(200);
  expect(await read(visitor, name)).toMatchObject({ scoreStatus: "scoring", canRetry: false });
  await failAllThree();
  expect(requests).toHaveLength(6);
  expect(await read(visitor, name)).toMatchObject({ scoreStatus: "failed", canRetry: false });
  expect(await retry(visitor, name)).toMatchObject({ status: 409, body: { code: "no_retry" } });
  expect(logged.join("\n")).not.toContain("PRIVATE");
});

test("an early alarm doesn't skip the wait before the next try", async () => {
  const visitor = await newVisitor();
  await addCall(visitor);
  answers.score = () => failure(503);
  await runAlarm(visitor);
  await runAlarm(visitor);
  expect(requests).toHaveLength(1);
  expect(await alarmIn(visitor)).toBe(10);
});

test("errors that a second try can't fix fail at once", async () => {
  const visitor = await newVisitor();
  for (const bad of [() => failure(402), () => answer("{", "length")]) {
    // oxlint-disable no-await-in-loop -- one after another
    answers.score = bad;
    requests = [];
    const name = await addCall(visitor);
    await runAlarm(visitor);
    expect(requests).toHaveLength(1);
    expect((await read(visitor, name)).scoreStatus).toBe("failed");
    // oxlint-enable no-await-in-loop
  }
});

test("an unusable answer is asked for again", async () => {
  const visitor = await newVisitor();
  const name = await addCall(visitor);
  const good = answers.score;
  answers.score = () => answer("PRIVATE, but no JSON");
  await runAlarm(visitor);
  answers.score = good;
  vi.setSystemTime(Date.now() + 10_000);
  await runAlarm(visitor);
  expect(await read(visitor, name)).toMatchObject({ scoreStatus: "done", notesStatus: "done" });
  expect(logged.join("\n")).not.toContain("PRIVATE");
});

test("failed notes keep the score and the old notes, and Try again repeats only the notes", async () => {
  const visitor = await newVisitor();
  await visitor.inStore((store) => store.saveSingle("notes", "Old notes"));
  const name = await addCall(visitor);
  const good = answers.notes;
  // No closing tag: cut off
  answers.notes = () => answer("<profile>Half");
  for (const wait of [10, 60, 0]) {
    // oxlint-disable no-await-in-loop -- one after another
    await runAlarm(visitor);
    vi.setSystemTime(Date.now() + wait * 1000);
    // oxlint-enable no-await-in-loop
  }
  expect(await read(visitor, name)).toMatchObject({
    score: 7,
    notesStatus: "failed",
    canRetry: true,
  });
  expect(await notes(visitor)).toBe("Old notes");
  expect(steps()).toEqual(["score", "notes", "notes", "notes"]);
  answers.notes = good;
  await retry(visitor, name);
  await runAlarm(visitor);
  expect(steps().slice(4)).toEqual(["notes"]);
  expect(await read(visitor, name)).toMatchObject({ score: 7, notesStatus: "done" });
});

test("only the visitor's own sessions can be tried again", async () => {
  const [ana, ben] = [await newVisitor("Ana"), await newVisitor("Ben")];
  answers.score = () => failure(402);
  const name = await addCall(ana);
  await runAlarm(ana);
  expect((await retry(ben, name)).status).toBe(404);
  expect(
    (
      await ana.send("POST", `candidates/me/sessions/${name}/retry`, undefined, {
        Origin: "https://evil.example",
      })
    ).status,
  ).toBe(400);
  expect((await read(ana, name)).canRetry).toBe(true);
});

test("requests made before a restart count, so restarts can't cause more of them", async () => {
  const visitor = await newVisitor();
  const name = await addCall(visitor);
  const setAttempts = (n: number) =>
    visitor.inStore((_, { storage }) =>
      storage.sql.exec("UPDATE sessions SET score_attempts = ?", n),
    );
  await setAttempts(3);
  await runAlarm(visitor);
  expect(requests).toEqual([]);
  expect((await read(visitor, name)).scoreStatus).toBe("failed");

  const next = await addCall(visitor);
  await visitor.inStore((_, { storage }) => {
    storage.sql.exec("UPDATE sessions SET score_attempts = 2 WHERE name = ?", next);
    return storage.deleteAlarm();
  });
  answers.score = () => failure(500);
  // Even without its alarm, the next request picks the work up
  await visitor.get("space");
  await runAlarm(visitor);
  expect(requests).toHaveLength(1);
  expect((await read(visitor, next)).scoreStatus).toBe("failed");
});

test("two finished calls are handled in order", async () => {
  const visitor = await newVisitor();
  await addCall(visitor);
  await addCall(visitor, [...LINES, { role: "user", content: "SECOND" }]);
  await runAlarm(visitor);
  expect(steps()).toEqual(["score", "notes", "score", "notes"]);
  expect(requests.map((r) => r.message.includes("SECOND"))).toEqual([false, false, true, true]);
});

test("deleting the data during scoring stops it, and a late answer brings nothing back", async () => {
  const visitor = await newVisitor();
  await addCall(visitor);
  let finish = () => {};
  answers.score = () =>
    new Promise((done) => (finish = () => done(answer(JSON.stringify(FEEDBACK)))));
  const running = runAlarm(visitor);
  await vi.waitFor(() => expect(requests).toHaveLength(1));
  // If this restarts now, a later alarm finds the work
  expect(await alarmIn(visitor)).toBeGreaterThan(200);
  await visitor.send("DELETE", "space");
  await runInDurableObject(visitor.stub, () => finish());
  await running;
  expect(steps()).toEqual(["score"]);
  const rows = await visitor.inStore((_, { storage }) =>
    ["documents", "sessions", "lines"].flatMap((t) =>
      storage.sql.exec(`SELECT * FROM ${t}`).toArray(),
    ),
  );
  expect(rows).toEqual([]);
  expect(await alarmIn(visitor)).toBeNull();
});

test("a new interview waits for the last one's notes, but not longer than a minute", async () => {
  const visitor = await newVisitor();
  await addCall(visitor);
  const begin = () =>
    visitor.send("POST", "session/start", {
      interviewer: "job-skills",
      mode: "interview",
      voice: "thalia",
      timeZone: "UTC",
      durationMinutes: 5,
    });
  const pass = (seconds: number) =>
    runInDurableObject(visitor.stub, () => vi.advanceTimersByTimeAsync(seconds * 1000));
  let done = false;
  const first = begin().then((answered) => {
    done = true;
    return answered;
  });
  await pass(30);
  expect(done).toBe(false);
  await runAlarm(visitor);
  await pass(1);
  expect((await first).status).toBe(200);
  expect(steps()).toEqual(["score", "notes", "prompt"]);
  expect(requests[2]?.message).toContain("Notes 2");

  await addCall(visitor);
  const second = begin();
  await pass(61);
  expect((await second).status).toBe(200);
  expect(steps().slice(3)).toEqual(["prompt"]);
});
