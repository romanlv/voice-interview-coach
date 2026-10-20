import { expect, test } from "bun:test";
import { DEFAULT_DURATION_MINUTES } from "../constants";
import { durationToValue, valueToDuration } from "./useSetupForm";

test("duration round-trips, including legacy and junk stored values", () => {
  expect(valueToDuration(durationToValue(null))).toBeNull();
  expect(valueToDuration(durationToValue(20))).toBe(20);
  expect(valueToDuration("null")).toBeNull();
  expect(valueToDuration("")).toBe(DEFAULT_DURATION_MINUTES);
  expect(valueToDuration("abc")).toBe(DEFAULT_DURATION_MINUTES);
});
