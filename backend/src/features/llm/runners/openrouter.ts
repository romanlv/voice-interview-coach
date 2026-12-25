import { logDone, logStart, logText, logToolError } from "./log.ts";
import type { AgentRunner, ModelConfig } from "./types.ts";

// Runs in Bun and in a Cloudflare Worker: only fetch and web APIs here, no files or process.env

const API_URL = "https://openrouter.ai/api/v1/chat/completions";
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 1_000;
// Reasoning counts towards it too; the longest answer (a 200-line profile) needs about 5,000
const DEFAULT_MAX_OUTPUT_TOKENS = 16_000;
const SORTS = ["price", "throughput", "latency"] as const;

const NO_TOOLS_NOTE =
  "You have no file tools in this run. Work only from the files included in the message.";

export interface OpenRouterSettings {
  apiKey: string;
  /** 0: no limit */
  maxOutputTokens: number;
  /** Only use hosts that neither keep nor train on the data */
  zeroDataRetention: boolean;
  /** Unset: OpenRouter's own balance of price and uptime */
  sort?: (typeof SORTS)[number];
}

/** Takes the environment as an argument: process.env in Bun, the `env` binding in a Worker. */
export function parseOpenRouterSettings(
  env: Record<string, string | undefined>,
): OpenRouterSettings {
  const apiKey = env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is required for openrouter models");

  const maxTokens = env.MAX_OUTPUT_TOKENS || String(DEFAULT_MAX_OUTPUT_TOKENS);
  if (!/^\d+$/.test(maxTokens)) {
    throw new Error(`MAX_OUTPUT_TOKENS must be a whole number (0 = no limit), got "${maxTokens}"`);
  }
  const zdr = env.OPENROUTER_ZDR || "true";
  if (zdr !== "true" && zdr !== "false") {
    throw new Error(`OPENROUTER_ZDR must be true or false, got "${zdr}"`);
  }
  const sort = env.OPENROUTER_SORT || undefined;
  if (sort !== undefined && !SORTS.includes(sort as (typeof SORTS)[number])) {
    throw new Error(`OPENROUTER_SORT must be one of ${SORTS.join(", ")}, got "${sort}"`);
  }
  return {
    apiKey,
    maxOutputTokens: Number(maxTokens),
    zeroDataRetention: zdr === "true",
    sort: sort as OpenRouterSettings["sort"],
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

class OpenRouterError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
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

/** One plain completion per task, without tools: everything the model needs is in the message. */
export function createOpenRouterRunner(
  { model, effort }: ModelConfig,
  settings: OpenRouterSettings,
  // Wrapped because a Worker's fetch fails when called detached from the global object
  fetchImpl: Fetch = (url, init) => fetch(url, init),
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
      throw new OpenRouterError(
        `OpenRouter error ${code}: ${error?.message ?? "unreadable response"}`,
        isRetryable(code) || (res.ok && !data),
      );
    }
    return data;
  }

  return async ({ systemPrompt, message, label, timeoutMs, signal }) => {
    logStart(label, `openrouter:${model}`);
    const startedAt = Date.now();
    const abort = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);

    const body = JSON.stringify({
      model,
      messages: [
        { role: "system", content: `${systemPrompt}\n\n${NO_TOOLS_NOTE}` },
        { role: "user", content: message },
      ],
      ...(maxOutputTokens > 0 && { max_tokens: maxOutputTokens }),
      // OpenRouter maps a level the model lacks to the nearest one it has
      ...(effort && { reasoning: { effort } }),
      ...(Object.keys(provider).length > 0 && { provider }),
    });

    try {
      for (let attempt = 1; ; attempt++) {
        try {
          const { choices, usage, provider: host } = await complete(body, abort);
          const choice = choices?.[0];
          if (choice?.finish_reason === "length") {
            throw new OpenRouterError(
              "the answer was cut off at the output limit (MAX_OUTPUT_TOKENS)",
              false,
            );
          }
          const text = choice?.message?.content ?? "";
          if (!text.trim() || choice?.finish_reason === "error") {
            throw new OpenRouterError("the model returned no final answer", true);
          }
          logText(text);
          logText(
            `${host ?? "unknown host"}: ${usage?.prompt_tokens ?? "?"} tokens in, ${usage?.completion_tokens ?? "?"} out, $${usage?.cost ?? "?"}`,
          );
          logDone(startedAt);
          return text;
        } catch (err) {
          // Anything that isn't ours is a network failure, worth another try
          const retryable = !(err instanceof OpenRouterError) || err.retryable;
          if (abort.aborted || !retryable || attempt === MAX_ATTEMPTS) throw err;
          logToolError("api", `retry ${attempt}/${MAX_ATTEMPTS - 1}: ${(err as Error).message}`);
          await sleep(RETRY_DELAY_MS * attempt, abort);
        }
      }
    } catch (err) {
      if (abort.aborted)
        throw new Error(`${label}: aborted (${String(abort.reason)})`, { cause: err });
      throw new Error(`${label}: ${(err as Error).message}`, { cause: err });
    }
  };
}
