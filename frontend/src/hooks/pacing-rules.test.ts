import { describe, expect, test } from "bun:test";
import { nudgeContent, wrapUpAtSeconds, wrapUpInstruction } from "./pacing-rules";

describe("nudgeContent", () => {
  test("gentle nudges, then one offer to wrap up, then silence", () => {
    const [first, second, third, final, after] = [0, 1, 2, 3, 4].map(nudgeContent);
    expect(first).toContain("Take your time");
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(final).toContain("wrap up");
    expect(after).toBeNull();
  });
});

describe("wrap-up", () => {
  test("is due at 80% of the limit, rounded down to a whole second", () => {
    expect(wrapUpAtSeconds(15)).toBe(720);
    expect(wrapUpAtSeconds(0.5)).toBe(24);
  });

  test("states the remaining time in whole minutes, rounded up", () => {
    expect(wrapUpInstruction(720, 15)).toContain("about 3 minutes left");
    expect(wrapUpInstruction(240, 5)).toContain("about 1 minute left");
  });
});
