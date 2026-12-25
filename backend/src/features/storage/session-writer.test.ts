import { afterAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { CANDIDATES_DIR } from "./paths.ts";
import { listSessions } from "../llm/virtual-fs.ts";
import { compareSessionFiles, saveSession, saveSummary } from "./session-writer.ts";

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

test("merges consecutive same-role fragments and records the end reason", async () => {
  const text = await Bun.file(await saveSession(request)).text();
  expect(text).toContain("end_reason: dropped");
  expect(text).toContain(
    "Interviewer:\nHello!\n\nCandidate:\nHi,\nI'm Roman.\n\nSystem:\n[connection-lost]",
  );
});

test("records a pasted position description ahead of the transcript", async () => {
  const startTime = new Date(2026, 0, 3, 9, 0).getTime();
  const path = await saveSession({
    ...request,
    startTime,
    positionDescription: "Staff Engineer\n",
  });
  expect(await Bun.file(path).text()).toContain(
    "---\n\n<session-position>\nStaff Engineer\n</session-position>\n\nInterviewer:\nHello!",
  );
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
  await saveSummary(path, summary);
  expect(await Bun.file(path.replace(/\.md$/, ".json")).json()).toEqual(summary);
  const listed = await listSessions("/candidates/__sw_test__/sessions");
  expect(listed).toContain("2026-01-04-0900.md");
  expect(listed.filter((name) => name.endsWith(".json"))).toEqual([]);
});
