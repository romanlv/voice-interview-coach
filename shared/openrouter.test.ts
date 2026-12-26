import { expect, test } from "bun:test";
import { createOpenRouterRunner, parseOpenRouterSettings } from "./openrouter.ts";
import type { RunEvent } from "./runner.ts";

const log = () => {};

const config = { provider: "openrouter", model: "deepseek/some-model" };
const settings = parseOpenRouterSettings({ OPENROUTER_API_KEY: "test-key" });
const task = { systemPrompt: "system", message: "hello", label: "Test", timeoutMs: 10_000 };
const answer = (content: string, finish_reason = "stop") =>
  Response.json({ choices: [{ finish_reason, message: { content } }] });

/** Answers each call with the next response, and records the requests. */
function fakeFetch(...responses: Response[]) {
  const requests: { headers: Headers; body: Record<string, unknown> }[] = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    requests.push({ headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    const next = responses.shift();
    if (!next) throw new Error("unexpected request");
    return next;
  };
  return { fetchImpl, requests };
}

test("sends one private, limited request without tools", async () => {
  const { fetchImpl, requests } = fakeFetch(answer("hi"));
  const run = createOpenRouterRunner({ ...config, effort: "low" }, settings, { fetchImpl, log });
  expect(await run(task)).toBe("hi");
  expect(requests).toHaveLength(1);
  const { headers, body } = requests[0]!;
  expect(headers.get("authorization")).toBe("Bearer test-key");
  expect(body).toMatchObject({
    model: "deepseek/some-model",
    max_tokens: 16_000,
    reasoning: { effort: "low" },
    provider: { data_collection: "deny", zdr: true },
  });
  expect(body).not.toHaveProperty("tools");
});

test("settings can turn the limit and privacy filter off", async () => {
  const { fetchImpl, requests } = fakeFetch(answer("hi"));
  const open = parseOpenRouterSettings({
    OPENROUTER_API_KEY: "k",
    MAX_OUTPUT_TOKENS: "0",
    OPENROUTER_ZDR: "false",
    OPENROUTER_SORT: "throughput",
  });
  await createOpenRouterRunner(config, open, { fetchImpl, log })(task);
  expect(requests[0]!.body).not.toHaveProperty("max_tokens");
  expect(requests[0]!.body).not.toHaveProperty("reasoning");
  expect(requests[0]!.body.provider).toEqual({ sort: "throughput" });
});

const parse = (env: Record<string, unknown>) => () =>
  parseOpenRouterSettings({ OPENROUTER_API_KEY: "k", ...env });

test("rejects a missing key and invalid settings", () => {
  expect(() => parseOpenRouterSettings({})).toThrow("OPENROUTER_API_KEY");
  expect(parse({ MAX_OUTPUT_TOKENS: "-1" })).toThrow("MAX_OUTPUT_TOKENS");
  expect(parse({ OPENROUTER_ZDR: "no" })).toThrow("OPENROUTER_ZDR");
  expect(parse({ OPENROUTER_SORT: "fastest" })).toThrow("OPENROUTER_SORT");
});

test("retries a host failure, even one reported inside a 200", async () => {
  const { fetchImpl, requests } = fakeFetch(
    Response.json({ error: { code: 502, message: "host down" } }),
    answer("recovered"),
  );
  expect(await createOpenRouterRunner(config, settings, { fetchImpl, log })(task)).toBe(
    "recovered",
  );
  expect(requests).toHaveLength(2);
});

test("doesn't retry a refused request or an answer that was cut off", async () => {
  const refused = fakeFetch(
    Response.json({ error: { code: 402, message: "out of credit" } }, { status: 402 }),
  );
  await expect(createOpenRouterRunner(config, settings, { ...refused, log })(task)).rejects.toThrow(
    "402: out of credit",
  );
  const cut = fakeFetch(answer("<prompt>half", "length"));
  await expect(createOpenRouterRunner(config, settings, { ...cut, log })(task)).rejects.toThrow(
    "MAX_OUTPUT_TOKENS",
  );
});

test("stops when the caller aborts", async () => {
  const controller = new AbortController();
  controller.abort();
  const { fetchImpl } = fakeFetch(Response.json({}, { status: 503 }));
  const run = createOpenRouterRunner(config, settings, { fetchImpl, log });
  await expect(run({ ...task, signal: controller.signal })).rejects.toThrow("aborted");
});

test("treats a plain 0 or false as a value, and only a missing or empty setting as the default", () => {
  const defaults = { maxOutputTokens: 16_000, zeroDataRetention: true, sort: undefined };
  const off = { maxOutputTokens: 0, zeroDataRetention: false, sort: undefined };
  const all = (value: unknown) =>
    parse({ MAX_OUTPUT_TOKENS: value, OPENROUTER_ZDR: value, OPENROUTER_SORT: value })();
  for (const value of [undefined, null, ""]) expect(all(value)).toMatchObject(defaults);
  for (const value of [0, false, "0", "false"]) expect(all(value)).toMatchObject(off);
  expect(parse({ MAX_OUTPUT_TOKENS: 500, OPENROUTER_ZDR: true })()).toMatchObject({
    maxOutputTokens: 500,
    zeroDataRetention: true,
  });
  expect(parse({ MAX_OUTPUT_TOKENS: true })).toThrow("MAX_OUTPUT_TOKENS");
  expect(parse({ MAX_OUTPUT_TOKENS: 1.5 })).toThrow("MAX_OUTPUT_TOKENS");
});

test("maxAttempts 1 leaves retrying to the caller, with a code to decide by", async () => {
  const { fetchImpl, requests } = fakeFetch(Response.json({}, { status: 503 }), answer("late"));
  const run = createOpenRouterRunner(config, settings, { fetchImpl, log, maxAttempts: 1 });
  await expect(run(task)).rejects.toMatchObject({ code: 503, retryable: true });
  expect(requests).toHaveLength(1);
});

test("reports a timeout and a network failure by code", async () => {
  const waitForAbort = (_url: string, { signal }: RequestInit) =>
    new Promise<Response>((_, reject) => {
      signal!.addEventListener("abort", () => reject(signal!.reason));
    });
  const slow = createOpenRouterRunner(config, settings, { fetchImpl: waitForAbort, log });
  await expect(slow({ ...task, timeoutMs: 5 })).rejects.toMatchObject({ code: "timeout" });
  const offline = createOpenRouterRunner(config, settings, {
    fetchImpl: () => Promise.reject(new TypeError("connection refused")),
    log,
    maxAttempts: 1,
  });
  await expect(offline(task)).rejects.toMatchObject({ code: "network", retryable: true });
});

test("passes usage to the log", async () => {
  const events: RunEvent[] = [];
  const usage = { prompt_tokens: 10, completion_tokens: 20, cost: 0.001 };
  const fetchImpl = async () =>
    Response.json({ provider: "Host", usage, choices: [{ message: { content: "hi" } }] });
  await createOpenRouterRunner(config, settings, { fetchImpl, log: (e) => events.push(e) })(task);
  expect(events.map((e) => e.type)).toEqual(["start", "answer", "done"]);
  expect(events[2]).toMatchObject({ host: "Host", tokensIn: 10, tokensOut: 20, cost: 0.001 });
});

test("sends files after the message, and has PDFs read by the free engine", async () => {
  const { fetchImpl, requests } = fakeFetch(answer("hi"), answer("hi"));
  const run = createOpenRouterRunner(config, settings, { fetchImpl, log });
  await run({ ...task, files: [{ type: "application/pdf", base64: "QQ==" }] });
  await run({ ...task, files: [{ type: "image/jpeg", base64: "Qg==" }] });
  const [pdf, image] = requests.map((r) => r.body);
  expect(pdf).toMatchObject({
    messages: [
      {},
      {
        content: [
          { type: "text", text: "hello" },
          { type: "file", file: { file_data: "data:application/pdf;base64,QQ==" } },
        ],
      },
    ],
    plugins: [{ id: "file-parser", pdf: { engine: "cloudflare-ai" } }],
  });
  expect(image).toMatchObject({
    messages: [{}, { content: [{}, { image_url: { url: "data:image/jpeg;base64,Qg==" } }] }],
  });
  expect(image).not.toHaveProperty("plugins");
});
