import { expect, test } from "bun:test";
import { isSessionName, toListItem, toSessionRecord } from "./session-record.ts";
import { formatTranscript } from "./transcript.ts";

const startedAt = Date.UTC(2026, 0, 2, 9, 0);
const transcript = formatTranscript(
  {
    candidate: "alex",
    interviewer: "technical",
    mode: "interview",
    endReason: "user",
    // Looks like a header line, but isn't in the header
    history: [{ role: "user", content: "interviewer: someone else" }],
  },
  { startedAt, endedAt: startedAt + 60_000 },
);

test("reads the list fields back from a formatted transcript", () => {
  const summary = { score: 7, strengths: [], needsWork: [], nextSteps: [], summary: "" };
  expect(toListItem(toSessionRecord("2026-01-02-0900", transcript, summary))).toEqual({
    name: "2026-01-02-0900",
    date: "2026-01-02T09:00:00.000Z",
    interviewer: "technical",
    score: 7,
  });
});

test("a session without feedback or a readable header still has a record", () => {
  expect(toSessionRecord("2026-01-02-0900", transcript, null)).toMatchObject({ score: null });
  for (const text of ["", "Interviewer:\nHi", "---\ndate: soon\n---\n"]) {
    expect(toSessionRecord("2026-01-02-0900", text, null)).toMatchObject({
      date: null,
      interviewer: null,
    });
  }
});

test("accepts only the app's own session names", () => {
  expect(isSessionName("2026-01-02-0900")).toBe(true);
  expect(isSessionName("2026-01-02-0900-2")).toBe(true);
  for (const name of [
    "../2026-01-02-0900",
    "2026-01-02-0900/../../profile",
    "2026-01-02-0900.md",
    "2026-01-02-0900\n",
    "2026-01-02",
    "profile",
    "",
    undefined,
  ]) {
    expect(isSessionName(name)).toBe(false);
  }
});
