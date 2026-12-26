/** A file the model reads itself, without a tool */
export interface TaskFile {
  type: "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
  base64: string;
}

/** One agent run: a system prompt plus a single task message, answered with at most read-only access to the data dir. */
export interface AgentTask {
  systemPrompt: string;
  message: string;
  /** Sent after the message */
  files?: TaskFile[];
  /** The step, shown in logs and errors; never a name or other personal text */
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

/** What a runner reports while it works. Only "answer" and an error's message can hold personal text. */
export type RunEvent = { label: string } & (
  | { type: "start"; model: string }
  | { type: "answer"; text: string }
  | { type: "retry"; attempt: number; maxAttempts: number; error: RunError }
  | {
      type: "done";
      seconds: number;
      host?: string;
      tokensIn?: number;
      tokensOut?: number;
      cost?: number;
    }
  | { type: "failed"; seconds: number; error: RunError }
);

export type RunLog = (event: RunEvent) => void;

/** A failed model request. The message can quote the provider, so a private log takes only `code`. */
export class RunError extends Error {
  constructor(
    message: string,
    /** An HTTP status, or a word such as "timeout" */
    readonly code: number | string,
    /** Whether the same request may work later */
    readonly retryable: boolean,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** The default log: step, time, tokens, cost and error code, never personal text. */
export const quietLog: RunLog = (event) => {
  const { label, type } = event;
  if (type === "done") {
    const { seconds, tokensIn = "?", tokensOut = "?", cost = "?" } = event;
    console.log(
      `${label}: done in ${seconds.toFixed(1)}s, ${tokensIn} tokens in, ${tokensOut} out, $${cost}`,
    );
  } else if (type === "retry") {
    console.warn(
      `${label}: attempt ${event.attempt}/${event.maxAttempts} failed (${event.error.code})`,
    );
  } else if (type === "failed") {
    console.error(`${label}: failed after ${event.seconds.toFixed(1)}s (${event.error.code})`);
  }
};
