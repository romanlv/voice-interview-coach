import { expect, test } from "bun:test";
import { allowance } from "./allowance";

const left = (minutesLeft: number | null, startsLeft: number | null) =>
  allowance({ name: "Alex", minutesLeft, startsLeft });

test("says what is left online, and when it's used up", () => {
  expect(allowance(null)).toBeNull();
  expect(left(null, null)).toBeNull();
  expect(left(1, 10)?.text).toBe("1 minute left in this demo");
  expect(left(23, 2)?.text).toBe("23 minutes and 2 interviews left in this demo");
  expect(left(0, 5)?.usedUp).toBe(true);
  expect(left(20, 0)?.usedUp).toBe(true);
});
