import { afterAll, afterEach, expect, spyOn, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import * as agent from "../llm/agent.ts";
import { readFeedback } from "../storage/feedback.ts";
import { CANDIDATES_DIR } from "../storage/paths.ts";
import { readSession, sessionPath } from "../storage/session-reader.ts";
import { retrySession, scoreSession } from "./score-session.ts";

const sessionFile = resolve(tmpdir(), `score-session-${process.pid}.md`);
afterAll(() => rm(sessionFile.replace(/\.md$/, ".json"), { force: true }));

test("a call too short to judge is never sent to the model", async () => {
  const analyze = spyOn(agent, "analyzeSession");
  const history = [
    { role: "assistant", content: "Tell me about yourself." },
    { role: "user", content: "I am a developer." },
  ];
  const params = { candidate: "x", interviewer: "recruiter", mode: "interview" as const, history };
  expect(await scoreSession(params, sessionFile)).toBeNull();
  expect(await readFeedback(sessionFile)).toEqual({
    scoreStatus: "too_short",
    notesStatus: null,
    summary: null,
  });
  expect(analyze).not.toHaveBeenCalled();
  analyze.mockRestore();
});

// --- Try again ---

const candidate = "__retry_test__";
const summary = { score: 7, strengths: [], needsWork: [], nextSteps: [], summary: "Good" };
afterEach(() => rm(resolve(CANDIDATES_DIR, candidate), { recursive: true, force: true }));

async function saveFailed(name: string, feedback: object) {
  const path = sessionPath(candidate, name);
  await Bun.write(path, "---\ninterviewer: recruiter\nmode: practice\n---\n\nInterviewer:\nHi\n");
  await Bun.write(path.replace(/\.md$/, ".json"), JSON.stringify(feedback));
}

test("Try again scores a failed session, but not twice at the same time", async () => {
  const scored = Promise.withResolvers<typeof summary>();
  const analyze = spyOn(agent, "analyzeSession").mockReturnValue({
    summary: scored.promise,
    profileUpdated: Promise.resolve(true),
  });
  await saveFailed("2026-01-02-0900", { scoreStatus: "failed", notesStatus: null });
  const both = [
    retrySession(candidate, "2026-01-02-0900"),
    retrySession(candidate, "2026-01-02-0900"),
  ];
  expect((await Promise.all(both)).toSorted()).toEqual(["refused", "started"]);
  expect(await readSession(candidate, "2026-01-02-0900")).toMatchObject({
    scoreStatus: "scoring",
    canRetry: false,
  });
  expect(await retrySession(candidate, "2026-01-02-0900")).toBe("refused");
  await Bun.sleep(50);
  expect(analyze).toHaveBeenCalledTimes(1);
  expect(analyze.mock.calls[0]?.[0]).toMatchObject({ interviewer: "recruiter", mode: "practice" });
  scored.resolve(summary);
  await Bun.sleep(50);
  expect(await readSession(candidate, "2026-01-02-0900")).toMatchObject({
    scoreStatus: "done",
    notesStatus: "done",
    score: 7,
    canRetry: false,
  });
  expect(await retrySession(candidate, "2026-01-02-0900")).toBe("refused");
  expect(await retrySession(candidate, "2026-01-01-0900")).toBe("missing");
  analyze.mockRestore();
});

test("Try again after failed notes keeps the score and repeats only the notes", async () => {
  const analyze = spyOn(agent, "analyzeSession");
  const update = spyOn(agent, "queueProfileUpdate").mockResolvedValue(false);
  await saveFailed("2026-01-02-0900", { scoreStatus: "done", notesStatus: "failed", ...summary });
  expect(await retrySession(candidate, "2026-01-02-0900")).toBe("started");
  await Bun.sleep(50);
  // Failed again, so it can be tried again
  expect(await readSession(candidate, "2026-01-02-0900")).toMatchObject({
    score: 7,
    canRetry: true,
  });
  expect(await retrySession(candidate, "2026-01-02-0900")).toBe("started");
  await Bun.sleep(50);
  expect(update).toHaveBeenCalledTimes(2);
  expect(analyze).not.toHaveBeenCalled();
  analyze.mockRestore();
  update.mockRestore();
});
