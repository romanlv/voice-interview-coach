import { expect, test } from "bun:test";
import { fillPosition } from "./position";

const empty = { company: "", jobTitle: " ", text: "" };
const ad = { company: "Acme", jobTitle: "Nurse", text: "Care for patients" };

test("an ad fills an empty form, and the next ad replaces it", () => {
  expect(fillPosition(empty, ad, null)).toEqual({ filled: ad, complete: true });
  const next = { company: "", jobTitle: "Cook", text: "Prepare food" };
  expect(fillPosition(ad, next, ad)).toEqual({ filled: next, complete: true });
});

test("typed text stays, also when it was changed after the ad before", () => {
  const typed = { ...empty, text: "My own notes" };
  expect(fillPosition(typed, ad, null)).toEqual({
    filled: { ...ad, text: "My own notes" },
    complete: false,
  });
  const edited = { ...ad, company: "Acme Ltd" };
  const next = { company: "Bistro", jobTitle: "Cook", text: "Prepare food" };
  expect(fillPosition(edited, next, ad)).toEqual({
    filled: { ...next, company: "Acme Ltd" },
    complete: false,
  });
});
