import { expect, test } from "vitest";
import { parseInterviewSettings, parseSettings } from "../src/settings.ts";

const keys = { TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };

test("missing and empty settings use the defaults", () => {
  const { limits, allowNewSpaces } = parseSettings({ ...keys, MAX_SAVED_FILES: "" });
  expect(limits).toMatchObject({ interviewerChars: 5_000, savedFiles: 30 });
  expect(allowNewSpaces).toBe(true);
  expect(parseSettings({ ...keys, CONTACT: " a@b.example " }).contact).toBe("a@b.example");
});

test.each([0, "0", false, "false"])("%j turns a setting off", (off) => {
  const settings = parseSettings({
    ALLOW_NEW_SPACES: off,
    TURNSTILE_ENABLED: off,
    MAX_RESUME_CHARS: off,
    MAX_JOB_DESCRIPTION_CHARS: off,
    MAX_INTERVIEWER_CHARS: off,
    MAX_SAVED_FILES: off,
    MAX_VOICE_MINUTES: off,
    MAX_INTERVIEW_STARTS: off,
    MAX_RESUME_UPLOADS: off,
  });
  expect(settings).toEqual({
    allowNewSpaces: false,
    contact: null,
    turnstile: null,
    limits: { resumeChars: null, jobChars: null, interviewerChars: null, savedFiles: null },
    usage: { voiceMinutes: null, starts: null, resumeUploads: null },
  });
});

test("an invalid setting is an error, and so is a bot check without keys", () => {
  for (const bad of [-1, 1.5, "many", true]) {
    expect(() => parseSettings({ ...keys, MAX_SAVED_FILES: bad })).toThrow("MAX_SAVED_FILES");
  }
  expect(() => parseSettings({ ...keys, ALLOW_NEW_SPACES: "no" })).toThrow("ALLOW_NEW_SPACES");
  expect(() => parseSettings({ TURNSTILE_SITE_KEY: "site" })).toThrow("TURNSTILE_SECRET_KEY");
});

test("interviews need both keys and an OpenRouter model", () => {
  const good = { DEEPGRAM_API_KEY: "d", OPENROUTER_API_KEY: "o" };
  expect(parseInterviewSettings({ ...good, MAX_OUTPUT_TOKENS: 0, LLM_EFFORT: "" })).toMatchObject({
    deepgramKey: "d",
    model: { provider: "openrouter", effort: undefined },
    openRouter: { apiKey: "o", maxOutputTokens: 0, zeroDataRetention: true },
  });
  for (const bad of [
    { DEEPGRAM_API_KEY: "" },
    { OPENROUTER_API_KEY: undefined },
    { LLM_MODEL: "claude-code:x" },
    { LLM_EFFORT: "max" },
    { MAX_OUTPUT_TOKENS: "many" },
  ]) {
    expect(() => parseInterviewSettings({ ...good, ...bad })).toThrow(Object.keys(bad)[0]);
  }
});
