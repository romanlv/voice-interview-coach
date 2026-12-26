import { AIMessage } from "@langchain/core/messages";
import { type BackendProtocolV2, createDeepAgent, FilesystemBackend } from "deepagents";
import { initChatModel } from "langchain";
import { DATA_DIR } from "../../storage/paths.ts";
import { logDone, logStart, logText, logToolCall, logToolError } from "./log.ts";
import type { AgentRunner, Effort, ModelConfig } from "../../../../../shared/runner.ts";

// Deep agents loop model→tools; a sane cap turns a looping agent into an error
const RECURSION_LIMIT = 25;

const READ_ONLY_ERROR = "File tools are read-only; the app writes files itself.";

/**
 * The app owns every write (profile.md goes through the per-candidate queue), so agents only read.
 * An allowlist, not a subclass: deepagents offers a tool for every method a backend has, so a
 * mutator added upstream (as `delete` was) must not be inherited by accident.
 */
export function readOnlyBackend(rootDir: string): BackendProtocolV2 {
  const fs = new FilesystemBackend({ rootDir, virtualMode: true });
  return {
    ls: (path) => fs.ls(path),
    read: (path, offset, limit) => fs.read(path, offset, limit),
    readRaw: (path) => fs.readRaw(path),
    grep: (pattern, path, glob, maxCount) => fs.grep(pattern, path ?? undefined, glob, maxCount),
    glob: (pattern, path) => fs.glob(pattern, path),
    write: () => ({ error: READ_ONLY_ERROR }),
    edit: () => ({ error: READ_ONLY_ERROR }),
  };
}

// Reasoning settings differ per provider, and are only sent when LLM_EFFORT asks for them
function providerFields(provider: string, effort: Effort | undefined): Record<string, unknown> {
  if (!effort) return {};
  switch (provider) {
    case "anthropic":
      // Current Claude models reject sampling params; effort is the depth control
      return { thinking: { type: "adaptive" }, outputConfig: { effort } };
    case "openai":
      return { reasoning: { effort } };
    default:
      return {};
  }
}

function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("");
}

/** Runs tasks through a deepagents loop on any LangChain chat model (API-key providers). */
export function createLangChainRunner({ provider, model, effort }: ModelConfig): AgentRunner {
  // initChatModel imports the provider package on first use (e.g. @langchain/openai for "openai"),
  // so a missing package fails the run that needs it rather than server startup
  let chatModel: ReturnType<typeof initChatModel> | undefined;
  const getChatModel = () =>
    (chatModel ??= initChatModel(`${provider}:${model}`, {
      maxRetries: 2,
      ...providerFields(provider, effort),
    }).catch((err) => {
      chatModel = undefined; // retry the import next time instead of caching the failure
      throw err;
    }));

  return async ({ systemPrompt, message, files, label, timeoutMs, signal }) => {
    logStart(label, `${provider}:${model}`);
    const startedAt = Date.now();

    const abort = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
    let finalText = "";
    try {
      const agent = createDeepAgent({
        model: await getChatModel(),
        backend: readOnlyBackend(DATA_DIR),
        systemPrompt,
      });
      const stream = await agent.stream(
        {
          messages: [
            {
              role: "user",
              content: files
                ? [
                    { type: "text", text: message },
                    ...files.map(({ type, base64: data }) => ({
                      type: type === "application/pdf" ? "file" : "image",
                      mimeType: type,
                      data,
                      // OpenAI requires a name for a PDF
                      metadata: { filename: "document" },
                    })),
                  ]
                : message,
            },
          ],
        },
        {
          streamMode: "updates",
          recursionLimit: RECURSION_LIMIT,
          signal: abort,
        },
      );

      for await (const chunk of stream) {
        // chunk is { [nodeName]: { messages: [...] } }
        for (const [node, update] of Object.entries(chunk)) {
          const msgs = (update as { messages?: unknown })?.messages;
          if (!Array.isArray(msgs)) continue;

          for (const msg of msgs) {
            for (const tc of msg.tool_calls ?? []) logToolCall(tc.name, tc.args ?? {});

            if (node === "tools" && msg.name && typeof msg.content === "string") {
              if (msg.content.startsWith("Error")) logToolError(msg.name, msg.content);
            }

            const text = AIMessage.isInstance(msg) ? extractText(msg.content) : "";
            if (text) {
              // Only a turn without tool calls is the final answer; earlier turns are narration
              if (!msg.tool_calls?.length) finalText = text;
              logText(text);
            }
          }
        }
      }
    } catch (err) {
      if (abort.aborted)
        throw new Error(`${label}: aborted (${String(abort.reason)})`, { cause: err });
      throw err;
    }

    if (!finalText.trim()) throw new Error(`${label}: agent returned no final answer`);
    logDone(startedAt);
    return finalText;
  };
}
