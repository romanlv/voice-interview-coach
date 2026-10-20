import { afterAll, expect, test } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { CANDIDATES_DIR } from "../storage/paths.ts";
import { fileSection, listSessions, toVirtualPath } from "./virtual-fs.ts";

const dir = resolve(CANDIDATES_DIR, "__vfs_test__/sessions");
afterAll(() => rm(resolve(CANDIDATES_DIR, "__vfs_test__"), { recursive: true, force: true }));

test("listSessions sorts a same-minute -N suffix after its base name", async () => {
  await mkdir(dir, { recursive: true });
  for (const n of [
    "2026-01-01-1405-2.md",
    "2026-01-01-1405.md",
    "2026-01-01-0900.md",
    "notes.txt",
  ]) {
    await Bun.write(resolve(dir, n), "x");
  }
  expect(await listSessions("/candidates/__vfs_test__/sessions")).toEqual([
    "2026-01-01-0900.md",
    "2026-01-01-1405.md",
    "2026-01-01-1405-2.md",
  ]);
});

test("fileSection wraps content and marks missing files", async () => {
  const path = toVirtualPath(resolve(dir, "2026-01-01-0900.md"));
  expect(path).toBe("/candidates/__vfs_test__/sessions/2026-01-01-0900.md");
  expect(await fileSection(path)).toBe(`<file path="${path}">\nx\n</file>`);
  expect(await fileSection("/nope.md")).toBe('<file path="/nope.md" missing="true" />');
});
