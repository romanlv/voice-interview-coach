import { expect, test } from "bun:test";
import { createOpenRouterRunner, parseOpenRouterSettings } from "./openrouter.ts";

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
  const run = createOpenRouterRunner({ ...config, effort: "low" }, settings, fetchImpl);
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
  await createOpenRouterRunner(config, open, fetchImpl)(task);
  expect(requests[0]!.body).not.toHaveProperty("max_tokens");
  expect(requests[0]!.body).not.toHaveProperty("reasoning");
  expect(requests[0]!.body.provider).toEqual({ sort: "throughput" });
});

const parse = (env: Record<string, string>) => () =>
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
  expect(await createOpenRouterRunner(config, settings, fetchImpl)(task)).toBe("recovered");
  expect(requests).toHaveLength(2);
});

test("doesn't retry a refused request or an answer that was cut off", async () => {
  const refused = fakeFetch(
    Response.json({ error: { code: 402, message: "out of credit" } }, { status: 402 }),
  );
  await expect(createOpenRouterRunner(config, settings, refused.fetchImpl)(task)).rejects.toThrow(
    "402: out of credit",
  );
  const cut = fakeFetch(answer("<prompt>half", "length"));
  await expect(createOpenRouterRunner(config, settings, cut.fetchImpl)(task)).rejects.toThrow(
    "MAX_OUTPUT_TOKENS",
  );
});

test("stops when the caller aborts", async () => {
  const controller = new AbortController();
  controller.abort();
  const { fetchImpl } = fakeFetch(Response.json({}, { status: 503 }));
  const run = createOpenRouterRunner(config, settings, fetchImpl);
  await expect(run({ ...task, signal: controller.signal })).rejects.toThrow("aborted");
});
