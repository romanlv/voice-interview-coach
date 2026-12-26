import { expect, test } from "bun:test";
import { clockLabel, plural } from "./format.ts";

test("the clock counts down, shows seconds at the end, and counts up without a limit", () => {
  expect(clockLabel(0, 15)).toBe("15 min left");
  expect(clockLabel(241, 15)).toBe("11 min left");
  expect(clockLabel(860, 15)).toBe("40 sec left");
  expect(clockLabel(1000, 15)).toBe("0 sec left");
  expect(clockLabel(125, null)).toBe("2 min so far");
});

test("plural", () => {
  expect([plural(1, "session"), plural(2, "session")]).toEqual(["1 session", "2 sessions"]);
});
