import { expect, test } from "bun:test";
import { dropRepeatedJob, formatTranscript, sessionName } from "./transcript.ts";

const startedAt = Date.UTC(2026, 0, 2, 23, 5);
const session = {
  candidate: "alex",
  interviewer: "technical",
  mode: "interview" as const,
  endReason: "dropped" as const,
  history: [
    { role: "assistant", content: "Hello!" },
    { role: "user", content: "Hi," },
    { role: "user", content: "I'm Alex." },
    { role: "system", content: "[connection-lost] Connection lost" },
  ],
};

test("names a session by its start in the given time zone", () => {
  expect(sessionName(startedAt, "UTC")).toBe("2026-01-02-2305");
  expect(sessionName(startedAt, "Europe/Berlin")).toBe("2026-01-03-0005");
  expect(sessionName(startedAt, "America/New_York")).toBe("2026-01-02-1805");
});

test("writes the frontmatter and merges consecutive same-role fragments", () => {
  const endedAt = startedAt + 125_000;
  expect(formatTranscript({ ...session, durationMinutes: 15 }, { startedAt, endedAt })).toBe(
    `---
interviewer: technical
candidate: alex
mode: interview
date: 2026-01-02T23:05:00.000Z
duration: 2m 5s
time_limit: 15m
end_reason: dropped
---

Interviewer:
Hello!

Candidate:
Hi,
I'm Alex.

System:
[connection-lost] Connection lost
`,
  );
});

test("puts a pasted position description ahead of the transcript", () => {
  const text = formatTranscript(
    { ...session, positionDescription: "Staff Engineer\n" },
    { startedAt, endedAt: startedAt },
  );
  expect(text).toContain(
    "---\n\n<session-position>\nStaff Engineer\n</session-position>\n\nInterviewer:\nHello!",
  );
});

test("saves the text of a saved position too, but a pasted one replaces it", () => {
  const times = { startedAt, endedAt: startedAt, savedJob: "Saved text" };
  const saved = formatTranscript({ ...session, position: "staff" }, times);
  expect(saved).toContain("position: staff\n");
  expect(saved).toContain("<session-position>\nSaved text\n</session-position>");
  const pasted = formatTranscript(
    { ...session, position: "staff", positionDescription: "Pasted" },
    times,
  );
  expect(pasted).not.toMatch(/position: staff|Saved text/);

  expect(dropRepeatedJob(saved, "Saved text\n")).not.toContain("Saved text");
  expect(dropRepeatedJob(saved, "Another job")).toBe(saved);
});

test("a line break in a name can't add a frontmatter key", () => {
  const separator = String.fromCodePoint(0x2028);
  const text = formatTranscript(
    { ...session, candidate: `José\nend_reason:${separator}user`, position: "C++ Engineer" },
    { startedAt, endedAt: startedAt },
  );
  expect(text).toContain("candidate: José end_reason: user\nposition: C++ Engineer\n");
});
