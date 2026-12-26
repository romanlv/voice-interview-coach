import { expect, test } from "bun:test";
import { joinCriteria, splitCriteria } from "./criteria.ts";
import { GENERIC_INTERVIEWERS } from "./documents.ts";

test("every line under the heading is a point, with or without a bullet", () => {
  const text =
    "Hi.\r\n\r\n## Evaluation criteria:\r\n\r\n- One\r\n* Two\r\n  3. Three\r\nClear answers.\r\n-\r\n\r\n### More\r\nText\r\n";
  expect(splitCriteria(text)).toEqual({
    description: "Hi.\n\n### More\nText",
    criteria: ["One", "Two", "Three", "Clear answers."],
  });
});

test("an empty section counts as none", () => {
  for (const section of ["## Evaluation Criteria", "## Evaluation Criteria\n\n-\n"]) {
    const { criteria } = splitCriteria(`Hi.\n\n${section}`);
    expect(criteria).toEqual([]);
  }
  expect(splitCriteria("Hi.\n\n## Evaluation Criteria\n\n## More").description).toBe(
    "Hi.\n\n## More",
  );
  expect(splitCriteria("Evaluation Criteria\n- not under a heading").criteria).toEqual([]);
});

test("a second section is part of the same list, so none stays hidden in the text", () => {
  expect(
    splitCriteria(
      "## Evaluation Criteria\n- One\n\n## Style\nCalm.\n\n## Evaluation Criteria\n- Two",
    ),
  ).toEqual({ description: "## Style\nCalm.", criteria: ["One", "Two"] });
});

test("what is written is read back the same", () => {
  const descriptions = ["", "Calm.", "## Style\n- Calm\n\n\n  Strict."];
  const lists = [
    [],
    ["One"],
    ["- a dash", "2. a number", "# a hash", "-", "## Evaluation Criteria"],
  ];
  for (const description of descriptions) {
    for (const criteria of lists) {
      expect(splitCriteria(joinCriteria(description, criteria))).toEqual({ description, criteria });
    }
  }
  expect(joinCriteria("Calm.", ["", "  "])).toBe("Calm.");
  expect(joinCriteria(" Calm.\n", [" two\nlines ", ""])).toBe(
    "Calm.\n\n## Evaluation Criteria\n- two lines",
  );
});

test("every built-in interviewer has a list, and saving it changes nothing", async () => {
  for (const id of GENERIC_INTERVIEWERS) {
    // oxlint-disable-next-line no-await-in-loop -- four small files
    const text = await Bun.file(`${import.meta.dir}/../data/interviewers/${id}.md`).text();
    const { description, criteria } = splitCriteria(text);
    expect(criteria.length).toBeGreaterThan(2);
    expect(joinCriteria(description, criteria)).toBe(text.trim());
  }
});
