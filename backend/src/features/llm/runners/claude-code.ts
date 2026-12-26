import {
  createSdkMcpServer,
  query,
  type SDKUserMessage,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { listVirtualDir, readVirtualFile } from "../virtual-fs.ts";
import { logDone, logStart, logText, logToolCall, logToolError } from "./log.ts";
import type { AgentRunner, ModelConfig, TaskFile } from "../../../../../shared/runner.ts";

// Model turns, not messages; plenty for "maybe read an older session, then answer"
const MAX_TURNS = 25;

const SERVER = "data";
const TOOL_NAMES = ["read_file", "ls"] as const;

const text = (s: string, isError = false) => ({
  content: [{ type: "text" as const, text: s }],
  ...(isError && { isError: true }),
});

// Same read-only, "/"-rooted view of data/ the LangChain runner's tools give. One per query: an
// SDK MCP server connects to a single transport, so a shared one drops out of overlapping runs
const createDataServer = () =>
  createSdkMcpServer({
    name: SERVER,
    tools: [
      tool(
        "read_file",
        'Read a file from the data directory, e.g. "/candidates/{slug}/sessions/2026-03-09-1331.md".',
        { path: z.string().describe("Absolute path starting with /") },
        async ({ path }) => {
          try {
            const content = await readVirtualFile(path);
            return content === null ? text(`File not found: ${path}`, true) : text(content);
          } catch (err) {
            return text(String((err as Error).message), true);
          }
        },
      ),
      tool(
        "ls",
        'List a directory in the data directory, e.g. "/candidates/{slug}/sessions". Directories end with "/".',
        { path: z.string().describe("Absolute path starting with /") },
        async ({ path }) => {
          try {
            const entries = await listVirtualDir(path);
            if (entries === null) return text(`Directory not found: ${path}`, true);
            return text(entries.join("\n") || "(empty)");
          } catch (err) {
            return text(String((err as Error).message), true);
          }
        },
      ),
    ],
  });

/**
 * Credentials: CLAUDE_CODE_OAUTH_TOKEN (from `claude setup-token`, bills the subscription) or
 * ANTHROPIC_API_KEY. When the subscription token is set, an API key in the environment (kept for
 * the `anthropic:` provider, say) is hidden from the CLI so it can't quietly bill the API instead.
 * ANTHROPIC_AUTH_TOKEN is always dropped: the CLI sends it as a gateway bearer, which the API
 * refuses for subscription tokens.
 */
function cliEnv(): Record<string, string | undefined> {
  const { ANTHROPIC_AUTH_TOKEN: _bearer, ...env } = process.env;
  if (env.CLAUDE_CODE_OAUTH_TOKEN) delete env.ANTHROPIC_API_KEY;
  return {
    // Requests occasionally get no response headers at all; headers normally arrive in seconds
    // (thinking happens after them), so give up on a silent attempt quickly and let the CLI retry
    CLAUDE_STREAM_FIRST_BYTE_TIMEOUT_MS: "15000",
    ...env,
    CLAUDE_AGENT_SDK_CLIENT_APP: "voice-interview-coach",
  };
}

/** Files can only be sent as a stream of messages, which here has just one. */
async function* withFiles(message: string, files: TaskFile[]): AsyncGenerator<SDKUserMessage> {
  yield {
    type: "user",
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [
        { type: "text", text: message },
        ...files.map(({ type, base64: data }) =>
          type === "application/pdf"
            ? ({ type: "document", source: { type: "base64", media_type: type, data } } as const)
            : ({ type: "image", source: { type: "base64", media_type: type, data } } as const),
        ),
      ],
    },
  };
}

/** Runs tasks through the Claude Agent SDK, which can bill a Claude subscription (personal use). */
export function createClaudeCodeRunner({ model, effort }: ModelConfig): AgentRunner {
  return async ({ systemPrompt, message, files, label, timeoutMs, signal }) => {
    logStart(
      label,
      `claude-code:${model}${process.env.CLAUDE_CODE_OAUTH_TOKEN ? " (subscription)" : ""}`,
    );
    const startedAt = Date.now();

    const abortController = new AbortController();
    const abort = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
    const onAbort = () => abortController.abort(abort.reason);
    if (abort.aborted) onAbort();
    else abort.addEventListener("abort", onAbort, { once: true });

    try {
      const run = query({
        prompt: files ? withFiles(message, files) : message,
        options: {
          model,
          effort,
          systemPrompt,
          // Isolated from Claude Code itself: no built-in tools, no settings/CLAUDE.md/hooks
          // from disk, no session files — only the read-only data tools below
          tools: [],
          settingSources: [],
          persistSession: false,
          mcpServers: { [SERVER]: createDataServer() },
          strictMcpConfig: true, // ignore any MCP servers configured for the user's own Claude Code
          allowedTools: TOOL_NAMES.map((t) => `mcp__${SERVER}__${t}`),
          permissionMode: "dontAsk",
          maxTurns: MAX_TURNS,
          abortController,
          env: cliEnv(),
        },
      });

      for await (const msg of run) {
        if (msg.type === "assistant") {
          for (const block of msg.message.content) {
            if (block.type === "tool_use") {
              logToolCall(
                block.name.replace(`mcp__${SERVER}__`, ""),
                block.input as Record<string, unknown>,
              );
            } else if (block.type === "text" && block.text.trim()) {
              logText(block.text);
            }
          }
        } else if (msg.type === "user" && Array.isArray(msg.message.content)) {
          for (const block of msg.message.content) {
            if (block.type === "tool_result" && block.is_error) {
              logToolError("tool", JSON.stringify(block.content));
            }
          }
        } else if (msg.type === "system" && msg.subtype === "api_retry") {
          logToolError(
            "api",
            `retry ${msg.attempt}/${msg.max_retries} in ${Math.round(msg.retry_delay_ms / 1000)}s (status ${msg.error_status ?? "none"})`,
          );
        } else if (
          msg.type === "rate_limit_event" &&
          msg.rate_limit_info.status === "rejected" &&
          msg.rate_limit_info.overageStatus !== "allowed" &&
          msg.rate_limit_info.overageStatus !== "allowed_warning"
        ) {
          // Subscription limit hit with no overage to fall back on: the CLI would wait it out,
          // so fail now with when it resets
          const { rateLimitType, resetsAt } = msg.rate_limit_info;
          const resets = resetsAt ? new Date(resetsAt * 1000).toLocaleString() : "unknown";
          throw new Error(
            `${label}: Claude plan limit reached (${rateLimitType ?? "unknown"}), resets ${resets}`,
          );
        } else if (msg.type === "result") {
          if (msg.subtype !== "success" || msg.is_error) {
            const detail = "errors" in msg ? msg.errors?.join("; ") : msg.result;
            throw new Error(
              `${label}: agent run failed (${msg.subtype}): ${detail || "no detail"}`,
            );
          }
          if (!msg.result.trim()) throw new Error(`${label}: agent returned no final answer`);
          logDone(startedAt);
          return msg.result;
        }
      }
      throw new Error(`${label}: agent ended without a result`);
    } catch (err) {
      if (abort.aborted)
        throw new Error(`${label}: aborted (${String(abort.reason)})`, { cause: err });
      throw err;
    } finally {
      abort.removeEventListener("abort", onAbort);
    }
  };
}
