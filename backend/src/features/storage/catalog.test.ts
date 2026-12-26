import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { DEFAULT_INTERVIEWER, GENERIC_INTERVIEWERS } from "../../../../shared/documents.ts";
import { listInterviewers } from "./catalog.ts";

const ROOT = resolve(import.meta.dir, "../../../..");

test("every built-in interviewer has a complete file with criteria", async () => {
  const items = (await listInterviewers()).filter((i) => i.kind === "generic");
  expect(items.map((i) => i.id)).toEqual(GENERIC_INTERVIEWERS);
  expect(GENERIC_INTERVIEWERS).toContain(DEFAULT_INTERVIEWER);
  for (const item of items) {
    expect(item.title).toBeString();
    expect(item.focus).toBeString();
    expect(item.voice).toBeString();
  }
  const files = await Promise.all(
    GENERIC_INTERVIEWERS.map((id) => Bun.file(resolve(ROOT, `data/interviewers/${id}.md`)).text()),
  );
  for (const file of files) expect(file).toContain("## Evaluation Criteria");
});

test("git keeps the built-in interviewers and ignores everyone else's", async () => {
  const rules = (await Bun.file(resolve(ROOT, ".gitignore")).text()).split("\n");
  expect(rules).toContain("/data/interviewers/*");
  const kept = rules.filter((r) => r.startsWith("!/data/interviewers/"));
  expect(kept).toEqual(GENERIC_INTERVIEWERS.map((id) => `!/data/interviewers/${id}.md`));
});
