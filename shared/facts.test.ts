import { expect, test } from "bun:test";
import { parseFacts, setFacts } from "./facts.ts";

test("reads flat facts and leaves the text below", () => {
  const file = '---\nName: Dana Reyes\ntitle: "Staff: Platform"\nempty:\nname: Second\n---\nText\n';
  expect(parseFacts(file)).toEqual({
    facts: { name: "Dana Reyes", title: "Staff: Platform", empty: "" },
    text: "Text\n",
  });
  expect(parseFacts("---\r\nname: Dana\r\n---\r\nText").facts).toEqual({ name: "Dana" });
});

test("ignores what it doesn't understand inside a block", () => {
  const file = "---\n# comment\ntags:\n  - a\n- b\n\nstatus: archived\n---\nText";
  expect(parseFacts(file)).toEqual({ facts: { tags: "", status: "archived" }, text: "Text" });
});

test("a file without a block is all text", () => {
  for (const file of [
    "",
    "Just text",
    "Text\n---\nstatus: archived\n---\n",
    "---\nWe are hiring. About us: a small team\n---\nMore",
    "---\nhttps://example.com\n---\nMore",
    "---\nstatus: archived\nnever closed",
    "---\n---\nText",
  ]) {
    expect(parseFacts(file)).toEqual({ facts: {}, text: file });
  }
});

test("setFacts changes only its own line", () => {
  const file = "---\ntitle:  Staff \nStatus: active\nx-other: [1, 2]\n---\n\n Text --- \n\n";
  const archived = setFacts(file, { status: "archived" });
  expect(archived).toBe(file.replace("Status: active", "Status: archived"));
  expect(setFacts(archived, { status: "active" })).toBe(file);
});

test("setFacts adds a missing line or block and keeps Windows line endings", () => {
  expect(setFacts("---\r\ntitle: A\r\n---\r\nText", { status: "archived" })).toBe(
    "---\r\ntitle: A\r\nstatus: archived\r\n---\r\nText",
  );
  const plain = "---\nAn intro without facts\n---\nText";
  const added = setFacts(plain, { status: "archived" });
  expect(added).toBe(`---\nstatus: archived\n---\n${plain}`);
  expect(parseFacts(added)).toEqual({ facts: { status: "archived" }, text: plain });
});

test("setFacts removes empty facts and can replace the text", () => {
  const file = "---\nname: Dana\nx-other: 1\ntitle: Staff\n---\nOld\n";
  expect(setFacts(file, { title: "", company: null, name: "Dana R" }, "New\n")).toBe(
    "---\nname: Dana R\nx-other: 1\n---\nNew\n",
  );
  expect(setFacts("---\ntitle: A\n---\nText", { title: null })).toBe("Text");
  expect(setFacts("Text", { title: "" })).toBe("Text");
});

test("a value can't add another fact, and keeps its own quotes", () => {
  const file = setFacts("", { name: "Dana\nstatus: archived", title: '"The Fixer"' }, "Text");
  expect(parseFacts(file)).toEqual({
    facts: { name: "Dana status: archived", title: '"The Fixer"' },
    text: "Text",
  });
});
