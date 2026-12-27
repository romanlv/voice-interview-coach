import { expect, test } from "bun:test";
import { orbLook, VOICES } from "./voices.ts";

test("every voice has a name, a description and its own orb", () => {
  expect(VOICES).toHaveLength(21);
  for (const v of VOICES) expect(v.name && v.description).toBeTruthy();
  expect(new Set(VOICES.map((v) => orbLook(v.id))).size).toBe(21);
});

test("an unknown voice gets the default orb", () => {
  expect(orbLook("nobody")).toBe(orbLook("thalia"));
});

test("every voice has a clip to hear, or run backend/voice-samples.ts", async () => {
  const clips = VOICES.map((v) => Bun.file(`${import.meta.dir}/../public/voices/${v.id}.mp3`));
  expect((await Promise.all(clips.map((c) => c.exists()))).every(Boolean)).toBe(true);
});
