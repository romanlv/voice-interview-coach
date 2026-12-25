import { describe, expect, test } from "bun:test";
import { parsePromptRequest, parseSessionEndRequest } from "./session-params.ts";

const base = { candidate: "roman", interviewer: "technical", mode: "interview" };

describe("parsePromptRequest", () => {
  test("accepts valid input and normalizes optional fields", () => {
    expect(
      parsePromptRequest({ ...base, position: "", positionDescription: "  ", durationMinutes: 0 }),
    ).toEqual({
      ...base,
      mode: "interview",
      position: undefined,
      positionDescription: undefined,
      durationMinutes: undefined,
    });
    expect(parsePromptRequest({ ...base, position: "Beaconsoftware - Staff" })?.position).toBe(
      "Beaconsoftware - Staff",
    );
  });
  test("rejects traversal, bad modes and non-objects", () => {
    expect(parsePromptRequest({ ...base, candidate: "../etc" })).toBeNull();
    expect(parsePromptRequest({ ...base, position: "a/../b" })).toBeNull();
    expect(parsePromptRequest({ ...base, mode: "chat" })).toBeNull();
    expect(parsePromptRequest(null)).toBeNull();
    expect(parsePromptRequest([base])).toBeNull();
  });
});

describe("parseSessionEndRequest", () => {
  const history = [{ role: "user", content: "hi" }];
  test("requires a well-formed history", () => {
    expect(parseSessionEndRequest({ ...base, history: "nope" })).toBeNull();
    expect(parseSessionEndRequest({ ...base, history: [{ role: "user" }] })).toBeNull();
  });
  test("keeps a pasted position description", () => {
    const r = parseSessionEndRequest({ ...base, history, positionDescription: "Staff Engineer" });
    expect(r?.positionDescription).toBe("Staff Engineer");
  });
  test("replaces a zero or future start time with now and defaults the end reason", () => {
    const before = Date.now();
    for (const startTime of [0, Date.now() + 60_000, undefined]) {
      const r = parseSessionEndRequest({ ...base, history, startTime, endReason: "bogus" });
      expect(r?.startTime).toBeGreaterThanOrEqual(before);
      expect(r?.endReason).toBe("user");
    }
    expect(parseSessionEndRequest({ ...base, history, endReason: "dropped" })?.endReason).toBe(
      "dropped",
    );
  });
});
