import {
  createOpenRouterRunner,
  parseOpenRouterSettings,
} from "../../../../../shared/openrouter.ts";
import type { AgentRunner, ModelConfig } from "../../../../../shared/runner.ts";
import { createClaudeCodeRunner } from "./claude-code.ts";
import { parseModelConfig } from "./config.ts";
import { createLangChainRunner } from "./langchain.ts";
import { verboseLog } from "./log.ts";

export function createRunner(config: ModelConfig): AgentRunner {
  switch (config.provider) {
    case "claude-code":
      return createClaudeCodeRunner(config);
    case "openrouter":
      return createOpenRouterRunner(config, parseOpenRouterSettings(process.env), {
        log: verboseLog,
      });
    default:
      return createLangChainRunner(config);
  }
}

let defaultRunner: AgentRunner | undefined;

/** The runner configured by LLM_MODEL / LLM_EFFORT, created on first use. */
export function getRunner(): AgentRunner {
  return (defaultRunner ??= createRunner(parseModelConfig()));
}
