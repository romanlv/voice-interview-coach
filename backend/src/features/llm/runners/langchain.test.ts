import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readOnlyBackend } from "./langchain.ts";

test("the deepagents backend only reads", async () => {
  const root = await mkdtemp(join(tmpdir(), "ro-backend-"));
  try {
    await Bun.write(join(root, "a.md"), "hello");
    const backend = readOnlyBackend(root);

    // deepagents exposes a tool per backend method, so the method list is the tool list
    expect(Object.keys(backend).toSorted()).toEqual(
      ["edit", "glob", "grep", "ls", "read", "readRaw", "write"].toSorted(),
    );
    expect(JSON.stringify(await backend.read("/a.md"))).toContain("hello");
    expect(await backend.write("/a.md", "x")).toHaveProperty("error");
    expect(await backend.edit("/a.md", "hello", "x")).toHaveProperty("error");
    expect(await Bun.file(join(root, "a.md")).text()).toBe("hello");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
