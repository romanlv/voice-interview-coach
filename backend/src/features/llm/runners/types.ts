/** One agent run: a system prompt plus a single task message, answered with at most read-only access to the data dir. */
export interface AgentTask {
  systemPrompt: string;
  message: string;
  /** Shown in the logs */
  label: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

/** Runs a task to completion and returns the agent's final message text. */
export type AgentRunner = (task: AgentTask) => Promise<string>;

export type Effort = "low" | "medium" | "high";

export interface ModelConfig {
  /** Which backend runs the agent loop, e.g. "claude-code", "anthropic", "openai" */
  provider: string;
  /** Provider-specific model ID */
  model: string;
  /** Unset: the provider's default, and no reasoning params sent (for models that lack them) */
  effort?: Effort;
}
