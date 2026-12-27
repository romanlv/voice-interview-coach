import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { InterviewerItem, PositionItem } from "../../shared/documents.ts";
import worker from "../src/index.ts";
import { hashSecret, newSecret } from "../src/link.ts";
import { newVisitor, ORIGIN, RESUME, type Settings, Visitor } from "./visitor.ts";

/** A finished session, as the voice path will save it */
const addSession = (visitor: Visitor, id: string, name: string) =>
  visitor.inStore((_, { storage: { sql } }) => {
    sql.exec(
      `INSERT INTO sessions (id, name, time_zone, interviewer, interviewer_label, position, job_title,
        job_text, mode, voice, started_at, ended_at, status, end_reason, score_status)
       VALUES (?, ?, 'UTC', 'hiring-manager', 'Hiring manager', 'job-1', 'C++ Инженер',
        'Job text', 'interview', 'thalia', ?, ?, 'ended', 'user', 'scoring')`,
      id,
      name,
      Date.UTC(2026, 0, 2, 9),
      Date.UTC(2026, 0, 2, 9, 10),
    );
    sql.exec(
      "INSERT INTO lines VALUES (?, 2, 'user', 'Hi, I am José'), (?, 1, 'assistant', 'Hello!')",
      id,
      id,
    );
  });

const verifications: unknown[] = [];
let turnstile: () => Response = () => Response.json({ success: true });
const logged: string[] = [];

beforeEach(() => {
  verifications.length = 0;
  logged.length = 0;
  turnstile = () => Response.json({ success: true });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    verifications.push(JSON.parse(String(init.body)));
    return turnstile();
  });
  for (const method of ["log", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args.join(" ")));
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// --- Creating a space ---

test("a new space gets a link and a cookie that page scripts can't read", async () => {
  const visitor = new Visitor();
  const { headers } = await visitor.send("POST", "space", {
    name: " Анна \n Ó ",
    resume: RESUME,
    turnstileToken: "token",
  });
  expect(verifications).toEqual([{ secret: env.TURNSTILE_SECRET_KEY, response: "token" }]);
  const cookie = headers.get("Set-Cookie") ?? "";
  expect(cookie).toMatch(
    /^__Host-space=[0-9a-f]{64}\.[\w-]{43}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Strict$/,
  );
  expect(visitor.link).toBe(`${ORIGIN}/#${visitor.cookie.split("=")[1]}`);
  expect(headers.get("Cache-Control")).toBe("no-store");

  expect(await visitor.get("space")).toEqual({ name: "Анна Ó", minutesLeft: 30, startsLeft: 10 });
  expect(await visitor.get("link")).toEqual({ link: visitor.link });
  expect(await visitor.get("candidates")).toEqual(["me"]);
  expect(await visitor.get("candidates/me")).toEqual({
    hasResume: true,
    hasProfile: false,
    sessions: [],
  });
  expect(await visitor.get("files/candidates/me/resume.md")).toEqual({ content: RESUME });
});

test("only a hash of the secret is stored", async () => {
  const visitor = await newVisitor();
  const hash = await visitor.inStore(
    (_, { storage }) =>
      storage.sql.exec<{ secret_hash: ArrayBuffer }>("SELECT secret_hash FROM space").one()
        .secret_hash,
  );
  expect(new Uint8Array(hash)).toEqual(new Uint8Array(await hashSecret(visitor.key.secret)));
});

test("nothing is created without a passed bot check, a name and a resume", async () => {
  const create = vi.spyOn(env.USER_SPACE, "newUniqueId");
  const send = (body: unknown, settings?: Settings) =>
    new Visitor(settings).send("POST", "space", body);
  const good = { name: "José", resume: RESUME, turnstileToken: "token" };

  expect(await send({ ...good, name: " " })).toMatchObject({ status: 400 });
  expect(await send({ ...good, name: "x".repeat(81) })).toMatchObject({ status: 400 });
  expect(await send({ ...good, resume: "" })).toMatchObject({ status: 400 });
  expect(await send(null)).toMatchObject({ status: 400 });
  expect(await send({ ...good, resume: "x".repeat(30_001) })).toMatchObject({
    status: 413,
    body: { code: "too_long" },
  });
  expect(
    await send({ ...good, resume: "x".repeat(1_100_000) }, { MAX_RESUME_CHARS: 0 }),
  ).toMatchObject({ status: 413 });
  expect(verifications).toEqual([]);

  expect(await send({ ...good, turnstileToken: undefined })).toMatchObject({
    status: 403,
    body: { code: "bot_check_failed" },
  });
  turnstile = () => Response.json({ success: false, "error-codes": ["invalid-input-response"] });
  expect(await send(good)).toMatchObject({ status: 403, body: { code: "bot_check_failed" } });
  turnstile = () => Response.json({ success: false, "error-codes": ["invalid-input-secret"] });
  expect(await send(good)).toMatchObject({ status: 503, body: { code: "bot_check_down" } });
  turnstile = () => new Response("down", { status: 502 });
  expect(await send(good)).toMatchObject({ status: 503, body: { code: "bot_check_down" } });

  const closed = await send(good, { ALLOW_NEW_SPACES: false });
  expect(closed).toMatchObject({ status: 403, body: { code: "closed" } });
  const broken = await send(good, { TURNSTILE_SECRET_KEY: undefined });
  expect(broken).toMatchObject({ status: 500, body: { code: "server_error" } });
  expect(create).not.toHaveBeenCalled();
});

test("the bot check can be turned off", async () => {
  await newVisitor("José", { TURNSTILE_ENABLED: false, TURNSTILE_SECRET_KEY: undefined });
  expect(verifications).toEqual([]);
});

test("a device with a space can't lose it by creating another", async () => {
  const visitor = await newVisitor();
  const before = visitor.cookie;
  const again = await visitor.send("POST", "space", {
    name: "X",
    resume: "X",
    turnstileToken: "t",
  });
  expect(again).toMatchObject({ status: 409, body: { code: "has_space" } });
  expect(visitor.cookie).toBe(before);
});

// --- The link ---

test("the link opens the space on a second device", async () => {
  const visitor = await newVisitor();
  const phone = new Visitor();
  const opened = await phone.send("POST", "link", { link: visitor.link.split("#")[1] });
  expect(opened.status).toBe(200);
  expect(await phone.get("space")).toMatchObject({ name: "José" });
});

test("a device asks before it switches to another space", async () => {
  const [first, second] = [await newVisitor("First"), await newVisitor("Second")];
  const link = second.link.split("#")[1];
  expect(await first.send("POST", "link", { link })).toMatchObject({
    status: 409,
    body: { code: "other_space" },
  });
  expect(await first.get("space")).toMatchObject({ name: "First" });
  expect(await first.send("POST", "link", { link, switch: true })).toMatchObject({ status: 200 });
  expect(await first.get("space")).toMatchObject({ name: "Second" });
});

test("no link, an unknown space and a wrong secret get the same answer, and store nothing", async () => {
  const visitor = await newVisitor();
  const { spaceId, secret } = visitor.key;
  const unknown = env.USER_SPACE.newUniqueId();
  const cookies = [
    "",
    "__Host-space=junk",
    `__Host-space=${spaceId}.${newSecret()}`,
    `__Host-space=${unknown}.${secret}`,
    `__Host-space=${"0".repeat(64)}.${secret}`,
    // The name used without https
    `space=${spaceId}.${secret}`,
  ];
  const answers = await Promise.all(
    cookies.map(async (cookie) => {
      const stranger = new Visitor();
      stranger.cookie = cookie;
      const { status, body } = await stranger.send("GET", "space");
      return { status, body };
    }),
  );
  for (const answer of answers) expect(answer).toEqual(answers[0]);
  expect(answers[0]).toMatchObject({ status: 401, body: { code: "no_space" } });

  const links = [`${spaceId}.${newSecret()}`, `${unknown}.${secret}`, "junk", null];
  for (const link of links) {
    // oxlint-disable-next-line no-await-in-loop -- readable failures
    const { status, body } = await new Visitor().send("POST", "link", { link });
    expect({ status, code: body.code }).toEqual({ status: 401, code: "bad_link" });
  }
  const tables = await runInDurableObject(env.USER_SPACE.get(unknown), (_, { storage }) =>
    storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'space'").toArray(),
  );
  expect(tables).toEqual([]);
});

// --- Other sites ---

test("changes are refused from another site or without an origin", async () => {
  const visitor = await newVisitor();
  const attempts: [string, string, unknown?][] = [
    ["POST", "space", { name: "X", resume: "X" }],
    ["POST", "link", { link: visitor.link.split("#")[1] }],
    ["DELETE", "space"],
    ["PUT", "files/candidates/me/resume.md", { content: "X" }],
    ["POST", "files/positions", { name: "X", content: "X" }],
    ["PATCH", "positions/x", { status: "archived" }],
  ];
  for (const [method, path, body] of attempts) {
    for (const origin of ["https://evil.example", "null", ""]) {
      // oxlint-disable-next-line no-await-in-loop -- readable failures
      const answer = await visitor.send(method, path, body, { Origin: origin });
      expect(answer.status, `${method} ${path} from "${origin}"`).toBe(400);
    }
  }
  expect(await visitor.get("files/candidates/me/resume.md")).toEqual({ content: RESUME });
  // A form on another site can send this type without asking first
  const form = await visitor.send(
    "PUT",
    "files/candidates/me/resume.md",
    { content: "X" },
    { "Content-Type": "text/plain" },
  );
  expect(form.status).toBe(400);
});

test("plain http works only on this computer", async () => {
  const send = (url: string) =>
    worker.fetch(new Request<unknown, IncomingRequestCfProperties>(url), env);
  expect((await send("http://coach.example/api/config")).status).toBe(400);
  expect((await send("http://localhost:8791/api/config")).status).toBe(200);
});

// --- Files ---

const addFile = async (visitor: Visitor, folder: string, name: string, content: string) =>
  (await visitor.send("POST", `files/${folder}`, { name, content })).body.id as string;

test("jobs and interviewers are saved, listed, changed and archived, in any alphabet", async () => {
  const visitor = await newVisitor();
  const job = await addFile(visitor, "positions", "C++ Инженер", "Job text");
  const person = await addFile(
    visitor,
    "interviewers",
    "Зоя",
    `---\nbased_on: job-skills\nposition: ${job}\nvoice: hera\n---\nAsks about C++.`,
  );
  const titled = await addFile(
    visitor,
    "positions",
    "ignored",
    "---\ntitle: Architect\ncompany: Ünal\nurl: https://jobs.example.com/1\n---\nText",
  );

  expect((await visitor.get("positions")) as PositionItem[]).toEqual([
    {
      id: titled,
      title: "Architect",
      company: "Ünal",
      url: "https://jobs.example.com/1",
      status: "active",
    },
    { id: job, title: "C++ Инженер", company: null, url: null, status: "active" },
  ]);
  const people: InterviewerItem[] = await visitor.get("interviewers");
  expect(people.map((i) => i.kind)).toEqual([
    "generic",
    "generic",
    "generic",
    "generic",
    "specific",
  ]);
  expect(people[4]).toMatchObject({
    id: person,
    name: "Зоя",
    basedOn: "job-skills",
    position: job,
    voice: "hera",
  });

  expect((await visitor.send("PATCH", `positions/${job}`, { status: "archived" })).status).toBe(
    200,
  );
  expect(await visitor.get(`files/positions/${job}.md`)).toEqual({
    content: "---\nstatus: archived\n---\nJob text\n",
  });
  expect((await visitor.send("PUT", `files/positions/${job}.md`, { content: "New" })).status).toBe(
    200,
  );
  expect(await visitor.get(`files/positions/${job}.md`)).toEqual({ content: "New\n" });

  // An id counts only for its own kind
  expect((await visitor.send("GET", `files/interviewers/${job}.md`)).status).toBe(404);
  expect((await visitor.send("PUT", "files/positions/made-up.md", { content: "X" })).status).toBe(
    404,
  );
  expect(
    (await visitor.send("POST", "files/candidates/me/resume.md", { content: "X" })).status,
  ).toBe(409);
});

test("built-in interviewers and the coach's notes can be read but not changed", async () => {
  const visitor = await newVisitor();
  const recruiter = await visitor.get("files/interviewers/recruiter.md");
  expect(recruiter.content).toContain("## Evaluation Criteria");
  await visitor.inStore((store) => store.saveSingle("notes", "Notes"));
  const changes: [string, string, unknown][] = [
    ["PUT", "files/interviewers/recruiter.md", { content: "X" }],
    ["PATCH", "interviewers/Recruiter", { status: "archived" }],
    ["PUT", "files/candidates/me/profile.md", { content: "X" }],
  ];
  for (const [method, path, body] of changes) {
    // oxlint-disable-next-line no-await-in-loop -- readable failures
    expect((await visitor.send(method, path, body)).body.code).toBe("read_only");
  }
  expect(await visitor.get("files/candidates/me/profile.md")).toEqual({ content: "Notes" });
});

test("limits are enforced, and 0 turns them off", async () => {
  const visitor = await newVisitor();
  const add = (folder: string, content = "X") =>
    visitor.send("POST", `files/${folder}`, { name: "N", content });

  expect((await add("interviewers", "x".repeat(5_001))).body.code).toBe("too_long");
  expect((await add("positions", "x".repeat(20_001))).body.code).toBe("too_long");
  const long = await visitor.send("PUT", "files/candidates/me/resume.md", {
    content: "x".repeat(30_001),
  });
  expect(long.body.code).toBe("too_long");

  await visitor.setInSpace({ MAX_SAVED_FILES: 2 });
  const { body } = await add("positions");
  await visitor.send("PATCH", `positions/${body.id}`, { status: "archived" });
  expect((await add("interviewers")).status).toBe(200);
  expect(await add("positions")).toMatchObject({ status: 409, body: { code: "too_many_files" } });
  expect(
    (await visitor.send("PUT", `files/positions/${body.id}.md`, { content: "Y" })).status,
  ).toBe(200);

  await visitor.setInSpace({ MAX_SAVED_FILES: 0, MAX_INTERVIEWER_CHARS: 0 });
  expect((await add("interviewers", "x".repeat(5_001))).status).toBe(200);
  expect((await add("interviewers", "x".repeat(250_001))).body.code).toBe("too_long");
});

// --- Sessions ---

test("sessions read back like local ones, with ids for the app and names in the transcript", async () => {
  const visitor = await newVisitor();
  await addSession(visitor, "s1", "2026-01-02-0900");
  const item = {
    name: "2026-01-02-0900",
    date: "2026-01-02T09:00:00.000Z",
    interviewer: "hiring-manager",
    position: "job-1",
    mode: "interview",
    scoreStatus: "scoring",
    notesStatus: null,
    score: null,
    summaryText: null,
  };
  expect((await visitor.get("candidates/me")).sessions).toEqual([item]);
  const session = await visitor.get("candidates/me/sessions/2026-01-02-0900");
  expect(session).toMatchObject(item);
  expect(session.transcript).toContain(
    "interviewer: Hiring manager\ncandidate: José\nposition: C++ Инженер\n",
  );
  expect(session.transcript).toContain("<session-position>\nJob text\n</session-position>");
  expect(session.transcript).toContain("Interviewer:\nHello!\n\nCandidate:\nHi, I am José\n");
});

// --- Two visitors ---

test("one visitor can't reach another's data on any route, even with its ids", async () => {
  const [ana, ben] = [await newVisitor("Ana"), await newVisitor("Ben")];
  const job = await addFile(ana, "positions", "Ana's job", "Ana's private job");
  const person = await addFile(ana, "interviewers", "Ana's person", "Ana's private person");
  await addSession(ana, "s1", "2026-01-02-0900");
  await ana.inStore((store) => store.saveSingle("notes", "Ana's private notes"));

  for (const path of [
    `files/positions/${job}.md`,
    `files/interviewers/${person}.md`,
    "files/candidates/me/profile.md",
    "candidates/me/sessions/2026-01-02-0900",
    `candidates/${ana.key.spaceId}`,
    `files/candidates/${ana.key.spaceId}/resume.md`,
    "files/candidates/Ana/resume.md",
  ]) {
    // oxlint-disable-next-line no-await-in-loop -- readable failures
    expect((await ben.send("GET", path)).status, path).toBe(404);
  }
  const lists = [
    "space",
    "link",
    "candidates",
    "candidates/me",
    "positions",
    "interviewers",
    "files/candidates/me/resume.md",
  ];
  const seen = JSON.stringify(await Promise.all(lists.map((path) => ben.get(path))));
  for (const theirs of ["Ana", job, person, ana.key.spaceId, ana.key.secret])
    expect(seen).not.toContain(theirs);

  const changes: [string, string, unknown][] = [
    ["PUT", `files/positions/${job}.md`, { content: "Ben was here" }],
    ["PUT", `files/interviewers/${person}.md`, { content: "Ben was here" }],
    ["PATCH", `positions/${job}`, { status: "archived" }],
    ["PATCH", `interviewers/${person}`, { status: "archived" }],
    ["PUT", `files/candidates/${ana.key.spaceId}/resume.md`, { content: "Ben was here" }],
  ];
  for (const [method, path, body] of changes) {
    // oxlint-disable-next-line no-await-in-loop -- readable failures
    expect((await ben.send(method, path, body)).status, path).toBe(404);
  }
  // Ana's space with Ben's secret
  const thief = new Visitor();
  thief.cookie = `__Host-space=${ana.key.spaceId}.${ben.key.secret}`;
  for (const [method, path, body] of [
    ...lists.map((p) => ["GET", p] as const),
    ...changes,
    ["DELETE", "space"] as const,
  ]) {
    // oxlint-disable-next-line no-await-in-loop -- readable failures
    expect((await thief.send(method, path, body)).status, path).toBe(401);
  }
  await ben.send("DELETE", "space");
  expect(await ana.get(`files/positions/${job}.md`)).toEqual({ content: "Ana's private job\n" });
  expect((await ana.get("candidates/me")).sessions).toHaveLength(1);
});

// --- Deleting ---

test("deleting erases everything but the counters and replaces the link", async () => {
  const visitor = await newVisitor();
  await addFile(visitor, "positions", "Job", "Private job");
  await addSession(visitor, "s1", "2026-01-02-0900");
  await visitor.inStore((_, { storage }) => {
    storage.sql.exec("UPDATE space SET seconds_used = 90, starts_used = 2");
    return storage.setAlarm(Date.now() + 60_000);
  });
  const [oldCookie, oldLink] = [visitor.cookie, visitor.link];
  expect((await visitor.send("DELETE", "space")).status).toBe(200);
  expect(visitor.link).not.toBe(oldLink);

  const left = await visitor.inStore(async (_, { storage }) => ({
    space: storage.sql.exec("SELECT name, seconds_used, starts_used FROM space").toArray(),
    rows: ["documents", "sessions", "lines"].flatMap((t) =>
      storage.sql.exec(`SELECT * FROM ${t}`).toArray(),
    ),
    alarm: await storage.getAlarm(),
  }));
  expect(left).toEqual({
    space: [{ name: "", seconds_used: 90, starts_used: 2 }],
    rows: [],
    alarm: null,
  });

  const oldDevice = new Visitor();
  oldDevice.cookie = oldCookie;
  expect((await oldDevice.send("GET", "space")).status).toBe(401);
  expect(await visitor.get("candidates")).toEqual([]);

  // Starting again on this device keeps the space, and so its counters, without a new bot check
  verifications.length = 0;
  const again = await visitor.send("POST", "space", { name: "New", resume: RESUME });
  expect(again.status).toBe(200);
  expect(verifications).toEqual([]);
  expect(await visitor.get("space")).toMatchObject({ name: "New" });
  const used = await visitor.inStore((_, { storage }) =>
    storage.sql.exec("SELECT starts_used FROM space").one(),
  );
  expect(used).toEqual({ starts_used: 2 });
});

test("work that finishes after the deletion leaves nothing behind", async () => {
  const visitor = await newVisitor();
  await addSession(visitor, "s1", "2026-01-02-0900");
  const summary = { score: 7, strengths: [], needsWork: [], nextSteps: [], summary: "Private" };
  const finish = () =>
    visitor.inStore((store) => [
      store.saveScore("s1", summary),
      store.saveNotes("s1", "Private notes"),
    ]);
  expect(await finish()).toEqual([true, true]);
  expect((await visitor.get("candidates/me")).sessions).toMatchObject([
    { score: 7, notesStatus: "done" },
  ]);

  await visitor.send("DELETE", "space");
  expect(await finish()).toEqual([false, false]);
  const rows = await visitor.inStore((_, { storage }) =>
    storage.sql.exec("SELECT * FROM documents").toArray(),
  );
  expect(rows).toEqual([]);
});

test("a change that was still uploading when the data was deleted is refused", async () => {
  const visitor = await newVisitor();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const slow = worker.fetch(
    new Request<unknown, IncomingRequestCfProperties>(
      `${ORIGIN}/api/files/candidates/me/resume.md`,
      {
        method: "PUT",
        headers: { Origin: ORIGIN, "Content-Type": "application/json", Cookie: visitor.cookie },
        body: readable,
      },
    ),
    env,
  );
  await writer.write(new TextEncoder().encode('{"content":'));
  await visitor.send("DELETE", "space");
  await writer.write(new TextEncoder().encode('"Private"}'));
  await writer.close();
  expect((await slow).status).toBe(401);
  expect(await visitor.get("candidates")).toEqual([]);
});

// --- Privacy ---

test("logs and errors never contain the secret or a visitor's text", async () => {
  const visitor = await newVisitor("Private Name");
  await visitor.inStore((_, { storage }) => storage.sql.exec("DROP TABLE documents"));
  const answers = await Promise.all([
    visitor.send("PUT", "files/candidates/me/resume.md", { content: "Private text" }),
    visitor.send("GET", "candidates/me"),
  ]);
  for (const { status, body } of answers) {
    expect({ status, body }).toEqual({
      status: 500,
      body: { code: "server_error", error: "Something went wrong on the server" },
    });
  }
  expect(logged.length).toBeGreaterThan(0);
  expect(logged.join("\n")).not.toMatch(
    new RegExp(`Private|${visitor.key.secret}|${visitor.key.spaceId}`),
  );
});
