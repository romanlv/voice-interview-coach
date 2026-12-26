import { expect, test } from "bun:test";
import {
  captionAt,
  captionTimes,
  captionTurn,
  cutStart,
  interviewerSaid,
  noCaptions,
  splitCaptions,
  youSaid,
} from "./captions";

const LONG =
  "When you moved the nightly jobs to streaming, and the first consumer started to fall behind on the busiest partition, how did you find out what was wrong, who did you tell first, and what did you change so that it would not happen again the next month?";

test("shows one sentence at a time, and joins very short ones to the next", () => {
  expect(splitCaptions("Clear and calm, thank you. Okay. What did you do next?")).toEqual([
    "Clear and calm, thank you.",
    "Okay. What did you do next?",
  ]);
  expect(splitCaptions("  ")).toEqual([]);
});

test("breaks a long sentence so that it fits, and loses nothing", () => {
  const parts = splitCaptions(LONG);
  expect(parts.length).toBeGreaterThan(1);
  expect(parts[0]).toEndWith(",");
  for (const text of [LONG, "word ".repeat(100).trim(), "x".repeat(500)]) {
    expect(splitCaptions(text).every((p) => p.length <= 180)).toBe(true);
    expect(splitCaptions(text).join("").replaceAll(" ", "")).toBe(text.replaceAll(" ", ""));
  }
});

test("cuts the start of a question that is too long, never its end", () => {
  const upTo = (max: number) => (text: string) => text.length <= max;
  expect(cutStart("What did you do next?", upTo(21))).toBe("What did you do next?");
  expect(cutStart("What did you do next?", upTo(20))).toBe("…did you do next?");
  // One word that never fits is left to the screen
  expect(cutStart("x".repeat(50), upTo(20))).toBe("x".repeat(50));
});

const first = "Thanks for telling me about that.";
const second = "What did you do when it fell behind?";

test("follows the audio from one piece of a reply to the next", () => {
  const times = captionTimes({
    reply: [
      { text: first, from: 10 },
      { text: second, from: 13 },
    ],
    end: 16,
  });
  expect([9.9, 10, 12.9, 13, 99].map((s) => captionAt(times, s))).toEqual([
    first,
    first,
    first,
    second,
    second,
  ]);
  expect(captionAt([], 5)).toBe("");
});

test("divides the audio by length when the whole text comes first", () => {
  const reply = [{ text: `${first} ${second}`, from: 0 }];
  expect(captionTimes({ reply, end: null })[1].from).toBeCloseTo(4.6 * (33 / 69), 1);
  expect(captionTimes({ reply, end: 10 })[1].from).toBeCloseTo(10 * (33 / 69), 1);
  // However fast it is spoken
  expect(captionTimes({ reply, end: 2 })[1].from).toBeCloseTo(2 * (33 / 69), 1);
  const apart = [
    { text: first, from: 0 },
    { text: second, from: 0 },
  ];
  expect(captionTimes({ reply: apart, end: 10 })).toEqual(captionTimes({ reply, end: 10 }));
});

test("doesn't hurry when the next text comes before this one's audio", () => {
  const reply = [
    { text: first, from: 0 },
    { text: second, from: 0.2 },
  ];
  expect(captionTimes({ reply, end: null })[1].from).toBeGreaterThan(1.2);
});

test("keeps the question above the answer until the next reply", () => {
  let state = interviewerSaid(noCaptions, `${first} ${second} Take your time.`, 0);
  state = captionTurn(state, "SPEAKING", "LISTENING");
  expect(state).toMatchObject({ asked: second, answer: "", reply: [] });
  state = youSaid(youSaid(state, "I checked the lag."), "It was one key.");
  state = captionTurn(state, "LISTENING", "THINKING");
  state = interviewerSaid(state, "And then?", 5);
  // Not spoken yet
  expect(state).toMatchObject({ asked: second, answer: "I checked the lag. It was one key." });
  state = captionTurn(captionTurn(state, "THINKING", "SPEAKING"), "SPEAKING", "LISTENING");
  expect(state).toMatchObject({ asked: "And then?", answer: "" });
});

test("a check-in after a silence leaves the question", () => {
  const asked = { ...noCaptions, asked: second };
  const state = interviewerSaid(asked, "Are you still there?", 9, true);
  expect(captionTurn(state, "SPEAKING", "LISTENING")).toEqual(asked);
});

test("drops a reply that the person talked over before it started", () => {
  const state = interviewerSaid({ ...noCaptions, asked: second, answer: "Yes." }, "And?", 3);
  expect(captionTurn(state, "THINKING", "LISTENING")).toMatchObject({
    asked: second,
    answer: "Yes.",
    reply: [],
  });
});
