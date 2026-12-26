import { expect, test } from "bun:test";
import { liveLines, parseTranscript } from "./transcript.ts";

const HEADER = "---\ninterviewer: technical\nmode: interview\n---\n\n";

test("splits a saved transcript into who said what", () => {
  const { job, lines } = parseTranscript(
    `${HEADER}<session-position>\nPlatform Engineer\n\nInterviewer:\nnot a speaker\n</session-position>\n\nInterviewer:\nHello.\n\nCandidate:\nHi.\nI said:\nSystem:\nstill me\n`,
  );
  expect(job).toContain("not a speaker");
  expect(lines).toEqual([
    { who: "interviewer", text: "Hello." },
    { who: "you", text: "Hi.\nI said:\nSystem:\nstill me" },
  ]);
});

test("shows app events in plain words and hides technical ones", () => {
  const { lines } = parseTranscript(
    `${HEADER}System:\n[silence-nudge] Take your time.\n[injection-refused] CODE\n[connection-lost] Connection closed (1006)\n`,
  );
  expect(lines).toEqual([
    { who: "note", text: "You went quiet, so the interviewer checked in." },
    { who: "interviewer", text: "Take your time." },
    { who: "note", text: "The connection was lost." },
  ]);
});

test("joins the pieces of one answer during a call", () => {
  const at = 0;
  expect(
    liveLines([
      { id: 1, role: "user", content: "First", at },
      { id: 2, role: "user", content: "second", at },
      { id: 3, role: "assistant", content: "Thanks", at },
    ]),
  ).toEqual([
    { who: "you", text: "First\nsecond" },
    { who: "interviewer", text: "Thanks" },
  ]);
});

test("a file without a header or speakers doesn't break", () => {
  expect(parseTranscript("just text")).toEqual({ job: null, lines: [] });
});
