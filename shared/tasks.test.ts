import { expect, test } from "bun:test";
import { profileTask, promptTask, summaryTask } from "./tasks.ts";

const params = { candidate: "José", interviewer: "technical", mode: "interview" as const };
const files = {
  profile: null,
  resume: "# José\n",
  persona: "Be direct.",
  position: "Saved job",
  sessions: ["2026-01-01-0900.md", "2026-01-02-0900.md"],
  latestSession: "Interviewer:\nHi",
};

test("the prompt task includes each file under its path and marks missing ones", () => {
  const { message } = promptTask({ ...params, position: "staff" }, files);
  expect(message).toContain('<file path="/candidates/José/profile.md" missing="true" />');
  expect(message).toContain('<file path="/candidates/José/resume.md">\n# José\n</file>');
  expect(message).toContain('<file path="/interviewers/technical.md">\nBe direct.\n</file>');
  expect(message).toContain('<file path="/positions/staff.md">\nSaved job\n</file>');
  expect(message).toContain('sessions/2026-01-02-0900.md">\nInterviewer:\nHi\n</file>');
  expect(message).toContain("2026-01-01-0900.md\n2026-01-02-0900.md\n</sessions>");
});

test("a pasted job description replaces the saved position", () => {
  const { message } = promptTask(
    { ...params, position: "staff", positionDescription: "Pasted job" },
    { ...files, sessions: [], latestSession: null },
  );
  expect(message).toContain("<position-description>\nPasted job\n</position-description>");
  expect(message).not.toContain("Saved job");
  expect(message).toContain("(none yet)");
});

test("labels never name the candidate, because they are logged", () => {
  const session = "/candidates/José/sessions/2026-01-02-0900.md";
  const summary = { score: 5, strengths: [], needsWork: [], nextSteps: [], summary: "" };
  const analysis = { ...files, session: "Interviewer:\nHi" };
  for (const task of [
    promptTask(params, files),
    summaryTask(params, session, analysis),
    profileTask(params, session, summary, analysis),
  ]) {
    expect(task.label).not.toContain("José");
  }
});
