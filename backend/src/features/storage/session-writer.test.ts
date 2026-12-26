import { afterAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { CANDIDATES_DIR } from "./paths.ts";
import { listSessions } from "../llm/virtual-fs.ts";
import { readFeedback, runningSessions, saveFeedback } from "./feedback.ts";
import { compareSessionFiles, saveSession } from "./session-writer.ts";

afterAll(() => rm(resolve(CANDIDATES_DIR, "__sw_test__"), { recursive: true, force: true }));

const request = {
  candidate: "__sw_test__",
  interviewer: "technical",
  mode: "interview" as const,
  startTime: new Date(2026, 0, 2, 14, 5).getTime(),
  endReason: "dropped" as const,
  history: [
    { role: "assistant", content: "Hello!" },
    { role: "user", content: "Hi," },
    { role: "user", content: "I'm Roman." },
    { role: "system", content: "[connection-lost] Connection lost" },
  ],
};

test("names the file by local start time and saves the transcript", async () => {
  const path = await saveSession(request);
  expect(basename(path)).toBe("2026-01-02-1405.md");
  const text = await Bun.file(path).text();
  expect(text).toContain("end_reason: dropped");
  expect(text).toContain("Candidate:\nHi,\nI'm Roman.\n\nSystem:\n[connection-lost]");
});

test("a same-minute session gets a -N suffix that sorts after the original", async () => {
  const second = basename(await saveSession(request));
  expect(second).toBe("2026-01-02-1405-2.md");
  expect(["2026-01-02-1405-2.md", "2026-01-02-1405.md"].toSorted(compareSessionFiles)).toEqual([
    "2026-01-02-1405.md",
    "2026-01-02-1405-2.md",
  ]);
});

test("feedback is saved next to its transcript and isn't listed as a session", async () => {
  const path = await saveSession({ ...request, startTime: new Date(2026, 0, 4, 9, 0).getTime() });
  const summary = { score: 7, strengths: ["Clear"], needsWork: [], nextSteps: [], summary: "Good" };
  const feedback = { scoreStatus: "done", notesStatus: "updating", summary } as const;
  runningSessions.add(path);
  await saveFeedback(path, feedback);
  expect(await Bun.file(path.replace(/\.md$/, ".json")).json()).toMatchObject(summary);
  expect(await readFeedback(path)).toEqual(feedback);
  // As after a restart
  runningSessions.delete(path);
  expect(await readFeedback(path)).toEqual({ ...feedback, notesStatus: "failed" });
  const listed = await listSessions("/candidates/__sw_test__/sessions");
  expect(listed).toContain("2026-01-04-0900.md");
  expect(listed.filter((name) => name.endsWith(".json"))).toEqual([]);
});
