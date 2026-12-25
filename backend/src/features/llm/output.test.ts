import { describe, expect, test } from "bun:test";
import { extractTagged, parseJSON, toSessionSummary } from "./output.ts";

describe("extractTagged", () => {
  test("takes the last complete block, ignoring the tag mentioned in prose", () => {
    expect(
      extractTagged("I'll wrap it in <prompt></prompt> tags:\n<prompt>\nHi\n</prompt>", "prompt"),
    ).toBe("Hi");
  });
  test("lenient: tolerates a missing closing tag and untagged text", () => {
    expect(extractTagged("Here:\n<prompt>Hi there", "prompt")).toBe("Hi there");
    expect(extractTagged("just text", "prompt")).toBe("just text");
  });
  test("strict: rejects truncated or untagged output", () => {
    expect(() => extractTagged("<profile># P", "profile", { strict: true })).toThrow();
    expect(() => extractTagged("I updated the profile.", "profile", { strict: true })).toThrow();
    expect(extractTagged("<profile># P</profile>", "profile", { strict: true })).toBe("# P");
  });
  test("rejects an empty block", () => {
    expect(() => extractTagged("<prompt>  </prompt>", "prompt")).toThrow();
  });
});

describe("parseJSON + toSessionSummary", () => {
  test("handles narration and code fences", () => {
    const raw = parseJSON(
      'Done.\n```json\n{"score": 7.4, "strengths": ["a", 1], "summary": "ok"}\n```',
    );
    expect(toSessionSummary(raw)).toEqual({
      score: 7,
      strengths: ["a"],
      needsWork: [],
      nextSteps: [],
      summary: "ok",
    });
  });
  test("clamps the score to 1-10", () => {
    expect(toSessionSummary({ score: 42 }).score).toBe(10);
  });
  test("rejects non-objects and missing scores", () => {
    expect(() => parseJSON("no json here")).toThrow();
    expect(() => toSessionSummary([1])).toThrow();
    expect(() => toSessionSummary({ score: "7" })).toThrow();
  });
});

test("extractTagged ignores tag case", () => {
  expect(extractTagged("<Prompt>hi</Prompt>", "prompt")).toBe("hi");
  expect(extractTagged("<Profile>x</profile>", "profile", { strict: true })).toBe("x");
});
