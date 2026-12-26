import { expect, test } from "bun:test";
import { isTooShort } from "./too-short.ts";

const words = (n: number) => Array(n).fill("word").join(" ");
const ask = { role: "assistant", content: "Question?" };
const say = (n: number) => ({ role: "user", content: words(n) });

test("a call needs two answers after the reply to the greeting and 40 words, or 150 words", () => {
  expect(isTooShort([ask, say(20), ask, say(10), ask, say(10)])).toBe(false);
  expect(isTooShort([ask, say(20), ask, say(10), ask, say(9)])).toBe(true);
  expect(isTooShort([ask, say(20), ask, say(129)])).toBe(true);
  expect(isTooShort([ask, say(20), ask, say(130)])).toBe(false);
  expect(isTooShort([ask])).toBe(true);
  expect(isTooShort([])).toBe(true);
});

test("one answer in several pieces, or with an app event inside, is one answer", () => {
  const nudge = { role: "system", content: "[silence-nudge] Take your time." };
  expect(isTooShort([ask, say(30), ask, say(30), say(30), nudge, say(30)])).toBe(true);
  expect(isTooShort([ask, say(50), ask, say(50), ask, { role: "user", content: " " }])).toBe(true);
});
