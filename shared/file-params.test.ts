import { expect, test } from "bun:test";
import { MAX_FILE_CHARS, parseFileContent, parseFilePath } from "./file-params.ts";

test("accepts only resumes, profiles and positions", () => {
  expect(parseFilePath("candidates/Alex%20Rivera/resume.md")).toEqual({
    kind: "resume",
    candidate: "Alex Rivera",
  });
  expect(parseFilePath("positions/staff.md")).toEqual({ kind: "position", position: "staff" });
  expect(parseFilePath("candidates/alex/profile.md")).toEqual({
    kind: "profile",
    candidate: "alex",
  });
  for (const path of [
    "candidates/../profile.md",
    "candidates/..%2Falex/profile.md",
    "candidates/alex/sessions/2026-01-01-0900.md",
    "interviewers/technical.md",
    "candidates/../resume.md",
    "positions/..%2F..%2Fx.md",
    "positions/.md",
    "positions/staff%20.md",
    `positions/${"a".repeat(81)}.md`,
    "positions/%E0%A4%A.md",
    "",
  ]) {
    expect(parseFilePath(path)).toBeNull();
  }
});

test("rejects empty and oversized content", () => {
  expect(parseFileContent({ content: " # Me \n\n" })).toEqual({ content: "# Me\n" });
  expect(parseFileContent({ content: "  " })).toHaveProperty("error");
  expect(parseFileContent({ content: "a".repeat(MAX_FILE_CHARS + 1) })).toHaveProperty("error");
  expect(parseFileContent(null)).toHaveProperty("error");
});
