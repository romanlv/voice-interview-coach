import { expect, test } from "bun:test";
import {
  cutLength,
  isWrongLength,
  maxMinutes,
  parseMinutes,
  readLength,
  saveLength,
} from "./length";

test("reads the saved length, and falls back to 15 minutes", () => {
  expect(["25", "45", "15", "120"].map(readLength)).toEqual([25, 45, 15, 120]);
  expect(["none", "null"].map(readLength)).toEqual([null, null]);
  expect(["0", "500", "121", "-5", "2.5", "1e1", "", "junk"].map(readLength)).toEqual(
    Array(8).fill(15),
  );
  expect([25, null].map(saveLength).map(readLength)).toEqual([25, null]);
});

test("cuts the length to the minutes left", () => {
  expect([cutLength(30, 12), cutLength(10, 12), cutLength(12, 12)]).toEqual([12, 10, 12]);
  // No such limit, or nothing left to cut to
  expect([cutLength(30, null), cutLength(null, null), cutLength(30, 0)]).toEqual([30, null, 30]);
});

test("takes a typed length up to the minutes left", () => {
  expect(parseMinutes(" 25 ")).toBe(25);
  expect(parseMinutes("25", maxMinutes(20))).toBeNull();
  expect(parseMinutes("20", maxMinutes(20))).toBe(20);
  expect(["500", "0", "2.5", "abc"].map((t) => isWrongLength(t))).toEqual(Array(4).fill(true));
  expect(["", " ", "25", "120"].map((t) => isWrongLength(t))).toEqual(Array(4).fill(false));
  expect(isWrongLength("25", maxMinutes(20))).toBe(true);
  expect([maxMinutes(null), maxMinutes(500), maxMinutes(0)]).toEqual([120, 120, 1]);
});
