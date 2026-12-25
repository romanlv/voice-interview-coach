import type { Effort, ModelConfig } from "../../../../../shared/runner.ts";

export const DEFAULT_MODEL = "claude-code:claude-opus-5-5";
const EFFORTS: readonly Effort[] = ["low", "medium", "high"];

/**
 * Parses `LLM_MODEL` ("<provider>:<model>") and `LLM_EFFORT`.
 * "claude-code" runs through the Claude Agent SDK (works with a Claude subscription) and
 * "openrouter" calls OpenRouter directly ("openrouter:<vendor>/<model>"); any other provider goes through LangChain's initChatModel ("anthropic", "openai", "google-genai", "ollama", …).
 */
export function parseModelConfig(
  spec = process.env.LLM_MODEL || DEFAULT_MODEL,
  effort = process.env.LLM_EFFORT || undefined,
): ModelConfig {
  const colon = spec.indexOf(":");
  if (colon <= 0 || colon === spec.length - 1) {
    throw new Error(`LLM_MODEL must look like "<provider>:<model>", got "${spec}"`);
  }
  if (effort !== undefined && !EFFORTS.includes(effort as Effort)) {
    throw new Error(`LLM_EFFORT must be one of ${EFFORTS.join(", ")}, got "${effort}"`);
  }
  return {
    provider: spec.slice(0, colon),
    model: spec.slice(colon + 1),
    effort: effort as Effort | undefined,
  };
}
