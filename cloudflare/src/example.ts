import profile from "../../shared/example/profile.md";
import resume from "../../shared/example/resume.md";
import feedback from "../../shared/example/sessions/2026-12-08-1000.json";
import transcript from "../../shared/example/sessions/2026-12-08-1000.md";
import { removeName } from "../../shared/resume-file.ts";
import { parseFeedback, toSessionRecord } from "../../shared/session-record.ts";

const NAME = "alex-rivera";

export const SAMPLE_RESUME = { name: NAME, content: removeName(resume, NAME) };

/** The same made-up person as the local /api/example */
export const EXAMPLE = {
  name: NAME,
  resume,
  profile,
  sessions: [toSessionRecord("2026-12-08-1000", transcript, parseFeedback(feedback, false))],
};
