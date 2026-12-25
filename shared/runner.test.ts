import { afterEach, expect, spyOn, test } from "bun:test";
import { createOpenRouterRunner, parseOpenRouterSettings } from "./openrouter.ts";

const spies = (["log", "warn", "error"] as const).map((m) =>
  spyOn(console, m).mockImplementation(() => {}),
);
afterEach(() => spies.forEach((s) => s.mockClear()));
const printed = () => spies.flatMap((s) => s.mock.calls.flat()).join("\n");

test("the default log has the step, tokens, cost and error code but no personal text", async () => {
  const secret = "Alex Rivera";
  const responses = [
    // Providers can quote the request in their errors
    Response.json({ error: { code: 502, message: `bad input: ${secret}` } }),
    Response.json({
      choices: [{ message: { content: `${secret} did well` } }],
      usage: { prompt_tokens: 10, completion_tokens: 20, cost: 0.001 },
    }),
    Response.json({ error: { message: secret } }, { status: 400 }),
  ];
  const run = createOpenRouterRunner(
    { provider: "openrouter", model: "a/b" },
    parseOpenRouterSettings({ OPENROUTER_API_KEY: "test-key" }),
    { fetchImpl: async () => responses.shift()! },
  );
  const task = { systemPrompt: secret, message: secret, label: "Scoring", timeoutMs: 10_000 };
  await run(task);
  await expect(run(task)).rejects.toThrow("400");
  expect(printed()).toContain("Scoring: attempt 1/3 failed (502)");
  expect(printed()).toContain("10 tokens in, 20 out, $0.001");
  expect(printed()).toMatch(/Scoring: failed after .*\(400\)/);
  expect(printed()).not.toContain(secret);
  expect(printed()).not.toContain("test-key");
});
