import { afterAll, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { CANDIDATES_DIR } from "./paths.ts";
import { readUserFile, writeUserFile } from "./user-files.ts";

const candidate = "__uf_test__";
afterAll(() => rm(resolve(CANDIDATES_DIR, candidate), { recursive: true, force: true }));

test("creating never replaces an existing resume; overwriting does", async () => {
  const file = { kind: "resume" as const, candidate };
  expect(await readUserFile(file)).toBeNull();
  expect(await writeUserFile(file, "one", { overwrite: false })).toBe(true);
  expect(await writeUserFile(file, "two", { overwrite: false })).toBe(false);
  expect(await readUserFile(file)).toBe("one");
  expect(await writeUserFile(file, "two", { overwrite: true })).toBe(true);
  expect(await readUserFile(file)).toBe("two");
});
