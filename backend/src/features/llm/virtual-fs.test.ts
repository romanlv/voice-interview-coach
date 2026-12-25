import { afterAll, expect, test } from "bun:test";
import { mkdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { CANDIDATES_DIR } from "../storage/paths.ts";
import {
  listSessions,
  listVirtualDir,
  readDataFile,
  readVirtualFile,
  toVirtualPath,
} from "./virtual-fs.ts";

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

test("readDataFile reads by virtual path; missing files are null", async () => {
  const path = toVirtualPath(resolve(dir, "2026-01-01-0900.md"));
  expect(path).toBe("/candidates/__vfs_test__/sessions/2026-01-01-0900.md");
  expect(await readDataFile(path)).toBe("x");
  expect(await readDataFile("/nope.md")).toBeNull();
});

test("agent file helpers read inside data/ and refuse to escape it", async () => {
  expect(await readVirtualFile("/candidates/__vfs_test__/sessions/2026-01-01-0900.md")).toBe("x");
  expect(await readVirtualFile("/candidates/__vfs_test__/none.md")).toBeNull();
  expect(await listVirtualDir("/candidates/__vfs_test__")).toEqual(["sessions/"]);
  expect(await listVirtualDir("/nope")).toBeNull();
  await expect(readVirtualFile("/../package.json")).rejects.toThrow("outside the data directory");
  await expect(listVirtualDir("/candidates/../../")).rejects.toThrow("outside the data directory");
});

test("agent file helpers refuse symlinks that lead out of data/", async () => {
  const outside = resolve(tmpdir(), `vfs-outside-${process.pid}.md`);
  await Bun.write(outside, "secret");
  const link = resolve(CANDIDATES_DIR, "__vfs_test__/link.md");
  await symlink(outside, link);
  try {
    await expect(readVirtualFile("/candidates/__vfs_test__/link.md")).rejects.toThrow(
      "outside the data directory",
    );
  } finally {
    await rm(outside, { force: true });
  }
});
