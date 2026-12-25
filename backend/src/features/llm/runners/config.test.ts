import { afterAll, beforeAll, expect, test } from "bun:test";
import { DEFAULT_MODEL, parseModelConfig } from "./config.ts";

// Bun loads backend/.env into tests, so the defaults must be checked without its values
const { LLM_MODEL, LLM_EFFORT } = process.env;
beforeAll(() => {
  delete process.env.LLM_MODEL;
  delete process.env.LLM_EFFORT;
});
afterAll(() => {
  if (LLM_MODEL !== undefined) process.env.LLM_MODEL = LLM_MODEL;
  if (LLM_EFFORT !== undefined) process.env.LLM_EFFORT = LLM_EFFORT;
});

test("splits provider from model at the first colon", () => {
  expect(parseModelConfig("claude-code:claude-opus-5-5", "high")).toEqual({
    provider: "claude-code",
    model: "claude-opus-5-5",
    effort: "high",
  });
  // Model IDs may contain colons themselves (e.g. ollama tags)
  expect(parseModelConfig("ollama:qwen3:32b", "low").model).toBe("qwen3:32b");
});

test("defaults to the subscription-friendly runner at the provider's default effort", () => {
  const config = parseModelConfig();
  expect(`${config.provider}:${config.model}`).toBe(DEFAULT_MODEL);
  expect(config.provider).toBe("claude-code");
  expect(config.effort).toBeUndefined();
});

test("rejects malformed specs and unknown effort levels", () => {
  expect(() => parseModelConfig("claude-opus-5-5", "medium")).toThrow("<provider>:<model>");
  expect(() => parseModelConfig(":claude", "medium")).toThrow("<provider>:<model>");
  expect(() => parseModelConfig("openai:", "medium")).toThrow("<provider>:<model>");
  expect(() => parseModelConfig("openai:gpt-5.5", "max")).toThrow("LLM_EFFORT");
});
