import { afterAll, expect, test } from "bun:test";
import { readdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { CANDIDATES_DIR, POSITIONS_DIR } from "./paths.ts";
import { readUserFile, saveProfile, setFileStatus, writeUserFile } from "./user-files.ts";

const candidate = "__uf_test__";
const notesCandidate = "__uf_notes_test__";
const dir = resolve(CANDIDATES_DIR, notesCandidate);
const position = { kind: "position", position: "__uf_test__" } as const;
const positionPath = resolve(POSITIONS_DIR, "__uf_test__.md");
afterAll(() =>
  Promise.all(
    [resolve(CANDIDATES_DIR, candidate), dir, positionPath].map((p) =>
      rm(p, { recursive: true, force: true }),
    ),
  ),
);

test("creating never replaces an existing resume; overwriting does", async () => {
  const file = { kind: "resume" as const, candidate };
  expect(await readUserFile(file)).toBeNull();
  expect(await writeUserFile(file, "one", { overwrite: false })).toBe(true);
  expect(await writeUserFile(file, "two", { overwrite: false })).toBe(false);
  expect(await readUserFile(file)).toBe("one");
  expect(await writeUserFile(file, "two", { overwrite: true })).toBe(true);
  expect(await readUserFile(file)).toBe("two");
});

test("saving the notes keeps one previous version and no temporary files", async () => {
  await Bun.write(resolve(dir, "profile.md"), "one\n");
  await saveProfile(notesCandidate, "two\n");
  await saveProfile(notesCandidate, "three\n");
  expect(await readUserFile({ kind: "profile", candidate: notesCandidate })).toBe("three\n");
  expect(await Bun.file(resolve(dir, ".profile.previous.md")).text()).toBe("two\n");
  expect(await readdir(dir)).toHaveLength(2);
});

test("a status change keeps every other byte, and refuses a missing file or another encoding", async () => {
  const bom = String.fromCodePoint(0xfeff);
  const text = `${bom}---\r\ntitle: Staff\r\nx: 1\r\n---\r\n Text  \r\n\r\n`;
  await Bun.write(positionPath, text);
  expect(await setFileStatus(position, "archived")).toBe(true);
  const saved = Buffer.from(await Bun.file(positionPath).arrayBuffer());
  const expected = Buffer.from(text.replace("x: 1\r\n", "x: 1\r\nstatus: archived\r\n"));
  expect(saved.equals(expected)).toBe(true);

  const latin1 = Buffer.from([0x4a, 0xf3, 0x62]);
  await Bun.write(positionPath, latin1);
  expect(setFileStatus(position, "archived")).rejects.toThrow();
  expect(Buffer.from(await Bun.file(positionPath).arrayBuffer()).equals(latin1)).toBe(true);
  expect(await setFileStatus({ kind: "position", position: "__uf_none__" }, "archived")).toBe(
    false,
  );
});
