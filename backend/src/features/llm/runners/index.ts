import { createClaudeCodeRunner } from "./claude-code.ts";
import { parseModelConfig } from "./config.ts";
import { createLangChainRunner } from "./langchain.ts";
import { createOpenRouterRunner, parseOpenRouterSettings } from "./openrouter.ts";
import type { AgentRunner, ModelConfig } from "./types.ts";

export type { AgentTask, AgentRunner, ModelConfig } from "./types.ts";

export function createRunner(config: ModelConfig): AgentRunner {
  switch (config.provider) {
    case "claude-code":
      return createClaudeCodeRunner(config);
    case "openrouter":
      return createOpenRouterRunner(config, parseOpenRouterSettings(process.env));
    default:
      return createLangChainRunner(config);
  }
}

let defaultRunner: AgentRunner | undefined;

/** The runner configured by LLM_MODEL / LLM_EFFORT, created on first use. */
export function getRunner(): AgentRunner {
  return (defaultRunner ??= createRunner(parseModelConfig()));
}
