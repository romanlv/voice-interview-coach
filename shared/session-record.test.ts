import { expect, test } from "bun:test";
import {
  formatFeedback,
  isSessionName,
  NO_FEEDBACK,
  parseFeedback,
  toListItem,
  toSessionRecord,
} from "./session-record.ts";
import { formatTranscript } from "./transcript.ts";

const summary = {
  score: 7,
  strengths: ["Clear"],
  needsWork: [],
  nextSteps: [],
  summary: "Good start",
};
const done = { scoreStatus: "done", notesStatus: "updating", summary } as const;

const startedAt = Date.UTC(2026, 0, 2, 9, 0);
const transcript = formatTranscript(
  {
    candidate: "alex",
    interviewer: "technical",
    position: "platform",
    mode: "interview",
    endReason: "user",
    // Looks like a header line, but isn't in the header
    history: [{ role: "user", content: "interviewer: someone else" }],
  },
  { startedAt, endedAt: startedAt + 60_000 },
);

test("reads the list fields back from a formatted transcript", () => {
  expect(toListItem(toSessionRecord("2026-01-02-0900", transcript, done))).toEqual({
    name: "2026-01-02-0900",
    date: "2026-01-02T09:00:00.000Z",
    interviewer: "technical",
    position: "platform",
    mode: "interview",
    scoreStatus: "done",
    notesStatus: "updating",
    score: 7,
    summaryText: "Good start",
  });
});

test("a session without feedback or a readable header still has a record", () => {
  expect(toSessionRecord("2026-01-02-0900", transcript, NO_FEEDBACK)).toMatchObject({
    scoreStatus: null,
    score: null,
    summaryText: null,
  });
  for (const text of ["", "Interviewer:\nHi", "---\ndate: soon\nmode: chat\n---\n"]) {
    expect(toSessionRecord("2026-01-02-0900", text, NO_FEEDBACK)).toMatchObject({
      date: null,
      interviewer: null,
      position: null,
      mode: null,
    });
  }
});

test("saved feedback reads back, and unfinished work counts only while it runs", () => {
  const read = (saved: Parameters<typeof formatFeedback>[0], running: boolean) =>
    parseFeedback(JSON.parse(formatFeedback(saved)), running);
  const scoring = { ...NO_FEEDBACK, scoreStatus: "scoring" as const };
  expect(read(scoring, true)).toEqual(scoring);
  expect(read(scoring, false)).toEqual({ ...NO_FEEDBACK, scoreStatus: "failed" });
  expect(read(done, true)).toEqual(done);
  expect(read(done, false)).toEqual({ ...done, notesStatus: "failed" });
  expect(read({ ...done, notesStatus: "done" }, false)).toEqual({ ...done, notesStatus: "done" });
});

test("feedback from before statuses counts as done, and unusable files as nothing", () => {
  expect(parseFeedback(summary, false)).toEqual({
    scoreStatus: "done",
    notesStatus: "done",
    summary,
  });
  for (const raw of [null, "text", [], {}, { summary: "no score" }]) {
    expect(parseFeedback(raw, false)).toEqual(NO_FEEDBACK);
  }
  expect(parseFeedback({ scoreStatus: "done" }, false)).toMatchObject({ scoreStatus: "failed" });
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

test("a call too short to judge keeps that status, without a score", () => {
  const feedback = { ...NO_FEEDBACK, scoreStatus: "too_short" } as const;
  for (const running of [true, false]) {
    expect(parseFeedback(JSON.parse(formatFeedback(feedback)), running)).toEqual(feedback);
  }
});
