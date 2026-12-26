import { expect, test, vi } from "vitest";
import { createOpenRouterRunner, parseOpenRouterSettings } from "../../shared/openrouter.ts";
import { parseJSON } from "../../shared/output.ts";
import { sessionName } from "../../shared/transcript.ts";

// shared/ has its own tests under Bun. These cover what can differ in the Workers runtime.

test("time zones other than UTC work", () => {
  const startedAt = Date.UTC(2026, 6, 2, 23, 5);
  expect(sessionName(startedAt, "Europe/Berlin")).toBe("2026-07-03-0105");
  expect(sessionName(startedAt, "Asia/Kolkata")).toBe("2026-07-03-0435");
  expect(() => sessionName(startedAt, "Nowhere/City")).toThrow();
});

test("a JSON error doesn't quote the model's answer", () => {
  expect(() => parseJSON('{"summary": Alex did well}')).toThrow(/^The model's answer/);
});

test("the OpenRouter runner works with the runtime's own fetch and plain settings", async () => {
  const requests: Request[] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    requests.push(new Request(input, init));
    return Response.json({ choices: [{ message: { content: "hi" } }] });
  });
  try {
    const settings = parseOpenRouterSettings({ OPENROUTER_API_KEY: "k", MAX_OUTPUT_TOKENS: 0 });
    const run = createOpenRouterRunner({ provider: "openrouter", model: "a/b" }, settings, {
      log: () => {},
      maxAttempts: 1,
    });
    const task = { systemPrompt: "s", message: "m", label: "Test", timeoutMs: 5_000 };
    expect(await run(task)).toBe("hi");
    expect(await requests[0]?.json()).not.toHaveProperty("max_tokens");
  } finally {
    vi.unstubAllGlobals();
  }
});
