import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { expect, test } from "vitest";
import { GENERIC_INTERVIEWERS } from "../../shared/documents.ts";
import { PERSONAS } from "../src/personas.ts";

const get = (path: string) => exports.default.fetch(`https://example.com${path}`);

test("says it is the online version, with its limits but no secret", async () => {
  const text = await (await get("/api/config")).text();
  expect(JSON.parse(text)).toEqual({
    mode: "online",
    newSpaces: true,
    turnstileSiteKey: env.TURNSTILE_SITE_KEY,
    contact: null,
    limits: { resumeChars: 30_000, jobChars: 20_000, interviewerChars: 5_000, savedFiles: 30 },
  });
  expect(text).not.toContain(env.TURNSTILE_SECRET_KEY);
  expect((await get("/nothing")).status).toBe(404);
});

test("imports the persona files as text", () => {
  expect([...PERSONAS.keys()]).toEqual(GENERIC_INTERVIEWERS);
  for (const text of PERSONAS.values()) expect(text.length).toBeGreaterThan(100);
});

test("the example is open to everyone", async () => {
  const example = await (await get("/api/example")).json();
  expect(example).toMatchObject({
    name: "alex-rivera",
    sessions: [{ interviewer: "hiring-manager", mode: "interview", scoreStatus: "done", score: 7 }],
  });
  expect(await (await get("/api/sample-resume")).json()).toHaveProperty("content");
});

test("a UserSpace starts and has SQLite storage", async () => {
  const space = env.USER_SPACE.get(env.USER_SPACE.newUniqueId());
  const row = await runInDurableObject(space, (_, state) =>
    state.storage.sql.exec("SELECT 1 AS one").one(),
  );
  expect(row).toEqual({ one: 1 });
});
