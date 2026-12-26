import { expect, test } from "bun:test";
import { NO_FEEDBACK, toSessionRecord } from "./session-record.ts";
import { profileTask, promptTask, readPrompt, summaryTask } from "./tasks.ts";

const params = { candidate: "José", interviewer: "technical", mode: "interview" as const };
const summary = { score: 5, strengths: [], needsWork: [], nextSteps: [], summary: "Fine" };
const past = (day: string, header: string, scored = true) =>
  toSessionRecord(
    `2026-01-${day}-0900`,
    `---\n${header}\n---\n\n<session-position>\nSaved job\n</session-position>\n\nInterviewer:\nHi`,
    scored ? { scoreStatus: "done", notesStatus: "done", summary } : NO_FEEDBACK,
  );
const files = {
  profile: null,
  resume: "# José\n",
  persona: "Be direct.",
  position: "Saved job",
  sessions: [past("02", "interviewer: recruiter"), past("01", "position: staff")],
};

test("the prompt task includes each file under its path and marks missing ones", () => {
  const { message } = promptTask({ ...params, position: "staff" }, files);
  expect(message).toContain('<file path="/candidates/José/profile.md" missing="true" />');
  expect(message).toContain('<file path="/candidates/José/resume.md">\n# José\n</file>');
  expect(message).toContain('<file path="/interviewers/technical.md">\nBe direct.\n</file>');
  expect(message).toContain('<file path="/positions/staff.md">\nSaved job\n</file>');
  expect(message).toContain('sessions/2026-01-02-0900.md">\n---\ninterviewer: recruiter\n');
  expect(message).toContain("2026-01-01-0900.md\n2026-01-02-0900.md\n</sessions>");
});

test("a pasted job description replaces the saved position", () => {
  const { message } = promptTask(
    { ...params, position: "staff", positionDescription: "Pasted job" },
    { ...files, sessions: [] },
  );
  expect(message).toContain("<position-description>\nPasted job\n</position-description>");
  expect(message).not.toContain("Saved job");
  expect(message).toContain("(none yet)");
});

test("the app tells every interviewer, but not a practice coach, that this is a first meeting", () => {
  expect(readPrompt("<prompt>Ask.</prompt>", "interview")).toMatch(/^Ask\.\n\n.*first time/);
  expect(readPrompt("<prompt>Ask.</prompt>", "practice")).toBe("Ask.");
});

test("labels never name the candidate, because they are logged", () => {
  const session = "/candidates/José/sessions/2026-01-02-0900.md";
  const analysis = { ...files, session: "Interviewer:\nHi", earlierSessions: [] };
  for (const task of [
    promptTask(params, files),
    summaryTask(params, session, analysis),
    profileTask(params, session, summary, analysis),
  ]) {
    expect(task.label).not.toContain("José");
  }
});

test("the prompt task has the job text once, and feedback only from related sessions", () => {
  const { message } = promptTask({ ...params, position: "staff" }, files);
  expect(message.split("Saved job")).toHaveLength(2);
  const feedback = message.slice(message.indexOf("<earlier-feedback>"));
  expect(feedback).toContain('"date":"2026-01-01"');
  expect(feedback).not.toContain('"date":"2026-01-02"');
  expect(promptTask(params, files).message).not.toContain("<earlier-feedback>");
});

test("the profile task gets the last 10 scored sessions, oldest first", () => {
  const earlierSessions = Array.from({ length: 13 }, (_, i) =>
    past(String(22 - i), "interviewer: technical", i !== 1),
  );
  const { message } = profileTask(params, "/s.md", summary, {
    profile: null,
    resume: null,
    session: "",
    earlierSessions,
  });
  const dates = [...message.matchAll(/"date":"2026-01-(\d\d)"/g)].map((m) => Number(m[1]));
  expect(dates).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20, 22]);
});

test("later prompts and notes leave out calls that were too short to judge", () => {
  const short = {
    ...past("03", "interviewer: technical", false),
    scoreStatus: "too_short" as const,
  };
  const { message } = promptTask(params, { ...files, sessions: [short, ...files.sessions] });
  expect(message).not.toContain("2026-01-03");
  expect(message).toContain('sessions/2026-01-02-0900.md">');
  const notes = profileTask(params, "/s.md", summary, {
    profile: null,
    resume: null,
    session: "",
    earlierSessions: [short],
  });
  expect(notes.message).toContain("<recent-feedback>\n(none yet)");
});
