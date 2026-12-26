import { afterAll, beforeAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { readExample } from "./example.ts";
import { CANDIDATES_DIR } from "./paths.ts";
import { listSessionItems, readSession } from "./session-reader.ts";

const candidate = "__sr_test__";
const dir = resolve(CANDIDATES_DIR, candidate, "sessions");
// An interviewer that no longer exists, as in sessions from before a rename
const header =
  "---\ninterviewer: technical\ndate: 2026-01-02T09:00:00.000Z\n---\n\nInterviewer:\nHi\n";
const summary = { score: 7, strengths: ["Clear"], needsWork: [], nextSteps: [], summary: "Good" };

beforeAll(async () => {
  const files = {
    "2026-01-02-0900.md": header,
    "2026-01-02-0900.json": JSON.stringify(summary),
    "2026-01-02-0900-2.md": header,
    "2026-01-02-0900-2.json": '{"score": 7, "stren',
    "2026-01-03-0900.md": header,
    "2026-01-03-0900.json": '{"summary": "no score"}',
    "2026-01-01-0900.md": "no header",
    "my notes.md": "not a session",
  };
  await Promise.all(
    Object.entries(files).map(([name, text]) => Bun.write(resolve(dir, name), text)),
  );
});
afterAll(() => rm(resolve(CANDIDATES_DIR, candidate), { recursive: true, force: true }));

test("lists sessions newest first; missing or broken feedback means no score", async () => {
  const items = await listSessionItems(candidate);
  expect(items.map((s) => [s.name, s.interviewer, s.score])).toEqual([
    ["2026-01-03-0900", "technical", null],
    ["2026-01-02-0900-2", "technical", null],
    ["2026-01-02-0900", "technical", 7],
    ["2026-01-01-0900", null, null],
  ]);
  expect(await listSessionItems("__sr_none__")).toEqual([]);
});

test("reads one session with its feedback", async () => {
  expect(await readSession(candidate, "2026-01-02-0900")).toMatchObject({
    transcript: header,
    summary,
  });
  expect(await readSession(candidate, "2026-01-02-0900-2")).toMatchObject({ summary: null });
  expect(await readSession(candidate, "2026-01-09-0900")).toBeNull();
});

test("the bundled example is complete, and its notes have no history", async () => {
  const { resume, profile, sessions } = await readExample();
  expect(resume).toContain("Alex Rivera");
  expect(sessions).toHaveLength(1);
  const [session] = sessions;
  expect(session?.interviewer).toBe("hiring-manager");
  expect(session?.date).not.toBeNull();
  expect(session?.score).toBeGreaterThan(0);
  expect(profile).toContain("## Recommended Next Focus");
  // Scores and dates belong to the sessions
  expect(profile).not.toMatch(/\/10|\|/);
});
