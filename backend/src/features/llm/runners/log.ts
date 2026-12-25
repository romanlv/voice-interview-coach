import type { RunLog } from "../../../../../shared/runner.ts";

// Console tracing shared by the runners: what the agent reads and thinks, as it happens

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);

export const logStart = (label: string, backend: string) =>
  console.log(cyan(`\n▸ ${label}`) + dim(` (${backend})`));

export const logDone = (startedAt: number) =>
  console.log(cyan(`  ✓ done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s\n`));

export function logToolCall(name: string, args: Record<string, unknown>) {
  const preview = Object.entries(args)
    .map(([k, v]) => `${k}=${clip(typeof v === "string" ? v : JSON.stringify(v), 80)}`)
    .join(" ");
  console.log(dim(`  ↳ ${yellow(name)} ${preview}`));
}

export const logToolError = (name: string, message: string) =>
  console.log(dim(`  ✗ ${name}: ${message.split("\n")[0]}`));

export const logText = (text: string) => console.log(dim(`  💭 ${clip(text, 200)}`));

/** The same tracing for runners in shared/. It prints answers, so it is only for a local server. */
export const verboseLog: RunLog = (event) => {
  switch (event.type) {
    case "start":
      return logStart(event.label, event.model);
    case "answer":
      return logText(event.text);
    case "retry":
      return logToolError(
        "api",
        `attempt ${event.attempt}/${event.maxAttempts}: ${event.error.message}`,
      );
    case "done": {
      const { host = "unknown host", tokensIn = "?", tokensOut = "?", cost = "?" } = event;
      logText(`${host}: ${tokensIn} tokens in, ${tokensOut} out, $${cost}`);
      return logDone(Date.now() - event.seconds * 1000);
    }
    case "failed":
      return logToolError("api", event.error.message);
  }
};
