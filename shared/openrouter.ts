import {
  type AgentRunner,
  type ModelConfig,
  quietLog,
  RunError,
  type RunLog,
  type TaskFile,
} from "./runner.ts";

const API_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1_000;
// Reasoning counts towards it too; the longest answer (a 200-line profile) needs about 5,000
const DEFAULT_MAX_OUTPUT_TOKENS = 16_000;
const SORTS = ["price", "throughput", "latency"] as const;

const NO_TOOLS_NOTE =
  "You have no file tools in this run. Work only from the files included in the message.";

// OpenRouter turns a PDF into text before the model sees it. Without this it would use an engine that
// costs more and sends the file to one more company.
const PDF_PLUGIN = { id: "file-parser", pdf: { engine: "cloudflare-ai" } };

const toContentPart = ({ type, base64 }: TaskFile) => {
  const url = `data:${type};base64,${base64}`;
  return type === "application/pdf"
    ? { type: "file", file: { filename: "document.pdf", file_data: url } }
    : { type: "image_url", image_url: { url } };
};

export interface OpenRouterSettings {
  apiKey: string;
  /** 0: no limit */
  maxOutputTokens: number;
  /** Only use hosts that neither keep nor train on the data */
  zeroDataRetention: boolean;
  /** Unset: OpenRouter's own balance of price and uptime */
  sort?: (typeof SORTS)[number];
}

/** Values are strings in process.env, but can be plain numbers and booleans in a Worker's `env`. */
type OpenRouterEnv =
  | Record<string, unknown>
  | {
      OPENROUTER_API_KEY?: unknown;
      MAX_OUTPUT_TOKENS?: unknown;
      OPENROUTER_ZDR?: unknown;
      OPENROUTER_SORT?: unknown;
    };

/** Only a missing or empty setting means "use the default"; a plain 0 or false is a value. */
const settingOr = (value: unknown, fallback: string) =>
  value === undefined || value === null || value === "" ? fallback : String(value);

/** Takes the environment as an argument: process.env in Bun, the `env` binding in a Worker. */
export function parseOpenRouterSettings(env: OpenRouterEnv): OpenRouterSettings {
  const apiKey = env.OPENROUTER_API_KEY;
  if (typeof apiKey !== "string" || !apiKey) {
    throw new Error("OPENROUTER_API_KEY is required for openrouter models");
  }
  // 0 and false both turn a setting off
  const maxTokens = settingOr(env.MAX_OUTPUT_TOKENS, String(DEFAULT_MAX_OUTPUT_TOKENS));
  if (maxTokens !== "false" && !/^\d+$/.test(maxTokens)) {
    throw new Error(`MAX_OUTPUT_TOKENS must be a whole number (0 = no limit), got "${maxTokens}"`);
  }
  const zdr = settingOr(env.OPENROUTER_ZDR, "true");
  if (!["true", "false", "0"].includes(zdr)) {
    throw new Error(`OPENROUTER_ZDR must be true or false, got "${zdr}"`);
  }
  const sortName = settingOr(env.OPENROUTER_SORT, "false");
  const sort = SORTS.find((s) => s === sortName);
  if (!sort && sortName !== "false" && sortName !== "0") {
    throw new Error(`OPENROUTER_SORT must be one of ${SORTS.join(", ")}, got "${sortName}"`);
  }
  return {
    apiKey,
    maxOutputTokens: maxTokens === "false" ? 0 : Number(maxTokens),
    zeroDataRetention: zdr === "true",
    sort,
  };
}

interface Completion {
  provider?: string;
  error?: { code?: number | string; message?: string };
  choices?: {
    finish_reason?: string;
    message?: { content?: string | null };
    error?: { code?: number | string; message?: string };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
}

const isRetryable = (status: number) => status === 408 || status === 429 || status >= 500;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

interface OpenRouterOptions {
  log?: RunLog;
  /** Requests per task, counting the first; 1 when the caller does its own retrying */
  maxAttempts?: number;
  fetchImpl?: Fetch;
}

/**
 * One plain completion per task, without tools: everything the model needs is in the message.
 * Failures are thrown as RunError.
 */
export function createOpenRouterRunner(
  { model, effort }: ModelConfig,
  settings: OpenRouterSettings,
  {
    log = quietLog,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    // Wrapped because a Worker's fetch fails when called detached from the global object
    fetchImpl = (url, init) => fetch(url, init),
  }: OpenRouterOptions = {},
): AgentRunner {
  const { apiKey, maxOutputTokens, zeroDataRetention, sort } = settings;
  const provider = {
    ...(zeroDataRetention && { data_collection: "deny", zdr: true }),
    ...(sort && { sort }),
  };

  async function complete(body: string, signal: AbortSignal): Promise<Completion> {
    const res = await fetchImpl(API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body,
      signal,
    });
    const text = await res.text();
    let data: Completion | null = null;
    try {
      data = JSON.parse(text) as Completion | null;
    } catch {
      // Not JSON, e.g. a gateway's error page; reported below
    }
    // A host can also fail after the 200 was sent, so the body decides, not just the status
    const error = data?.error ?? data?.choices?.[0]?.error;
    if (!res.ok || error || !data) {
      const code = Number(error?.code) || res.status;
      throw new RunError(
        `OpenRouter error ${code}: ${error?.message ?? "unreadable response"}`,
        res.ok && !data ? "unreadable" : code,
        isRetryable(code) || (res.ok && !data),
      );
    }
    return data;
  }

  return async ({ systemPrompt, message, files = [], label, timeoutMs, signal }) => {
    log({ type: "start", label, model: `openrouter:${model}` });
    const startedAt = Date.now();
    const seconds = () => (Date.now() - startedAt) / 1000;
    const abort = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);

    const body = JSON.stringify({
      model,
      messages: [
        { role: "system", content: `${systemPrompt}\n\n${NO_TOOLS_NOTE}` },
        {
          role: "user",
          content:
            files.length > 0
              ? [{ type: "text", text: message }, ...files.map(toContentPart)]
              : message,
        },
      ],
      ...(files.some((f) => f.type === "application/pdf") && { plugins: [PDF_PLUGIN] }),
      ...(maxOutputTokens > 0 && { max_tokens: maxOutputTokens }),
      // OpenRouter maps a level the model lacks to the nearest one it has
      ...(effort && { reasoning: { effort } }),
      ...(Object.keys(provider).length > 0 && { provider }),
    });

    // Every failure leaves here as a RunError, so callers and logs have a code to go by
    const toRunError = (err: unknown): RunError => {
      if (abort.aborted) {
        const code = signal?.aborted ? "aborted" : "timeout";
        const message = `${label}: aborted (${String(abort.reason)})`;
        return new RunError(message, code, code === "timeout", { cause: err });
      }
      // Anything that isn't ours is a network failure, worth another try
      const { code, retryable } =
        err instanceof RunError ? err : { code: "network", retryable: true };
      return new RunError(`${label}: ${(err as Error).message}`, code, retryable, { cause: err });
    };

    async function attemptOnce(): Promise<string> {
      const { choices, usage, provider: host } = await complete(body, abort);
      const choice = choices?.[0];
      if (choice?.finish_reason === "length") {
        const reason = "the answer was cut off at the output limit (MAX_OUTPUT_TOKENS)";
        throw new RunError(reason, "cut_off", false);
      }
      const text = choice?.message?.content ?? "";
      if (!text.trim() || choice?.finish_reason === "error") {
        throw new RunError("the model returned no final answer", "no_answer", true);
      }
      log({ type: "answer", label, text });
      log({
        type: "done",
        label,
        seconds: seconds(),
        host,
        tokensIn: usage?.prompt_tokens,
        tokensOut: usage?.completion_tokens,
        cost: usage?.cost,
      });
      return text;
    }

    for (let attempt = 1; ; attempt++) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- a retry only follows a failure
        if (attempt > 1) await sleep(RETRY_DELAY_MS * (attempt - 1), abort);
        // oxlint-disable-next-line no-await-in-loop -- as above
        return await attemptOnce();
      } catch (err) {
        const error = toRunError(err);
        if (abort.aborted || !error.retryable || attempt >= maxAttempts) {
          log({ type: "failed", label, seconds: seconds(), error });
          throw error;
        }
        log({ type: "retry", label, attempt, maxAttempts, error });
      }
    }
  };
}
