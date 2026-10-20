import { AIMessage } from "@langchain/core/messages";
import type { createDeepAgent } from "deepagents";

function extractText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((b: any) => b.type === "text")
      .map((b: any) => b.text)
      .join("");
  }
  return "";
}

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

// Deep agents loop model→tools; a sane cap turns a looping agent into an error
const RECURSION_LIMIT = 25;

/**
 * Run agent with streaming to log reasoning and tool calls in real-time.
 * Returns the final message content. Aborts after timeoutMs (or when `signal` fires, e.g. the
 * client went away) so a hung run fails instead of hanging.
 */
export async function runAgent(
  agent: ReturnType<typeof createDeepAgent>,
  messages: Array<{ role: string; content: string }>,
  label: string,
  { timeoutMs, signal }: { timeoutMs: number; signal?: AbortSignal },
): Promise<string> {
  console.log(cyan(`\n▸ ${label}`));
  const start = Date.now();

  const stream = await agent.stream(
    { messages },
    {
      streamMode: "updates",
      recursionLimit: RECURSION_LIMIT,
      signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]),
    },
  );

  let lastContent = "";

  for await (const chunk of stream) {
    // chunk is { [nodeName]: { messages: [...] } }
    for (const [node, update] of Object.entries(chunk)) {
      const msgs = (update as any)?.messages;
      if (!Array.isArray(msgs)) continue;

      for (const msg of msgs) {
        // Tool calls from the agent
        if (msg.tool_calls?.length) {
          for (const tc of msg.tool_calls) {
            const args = tc.args ?? {};
            const name = tc.name as string;

            if (name === "write_todos") {
              const todos = args.todos as any[];
              if (Array.isArray(todos)) {
                console.log(dim(`  ☐ ${yellow("todos")}`));
                for (const t of todos) {
                  const status = t.status === "completed" ? "✓" : "○";
                  console.log(
                    dim(`    ${status} ${t.content ?? t.description ?? JSON.stringify(t)}`),
                  );
                }
              }
            } else if (name === "read_file") {
              console.log(dim(`  ↳ ${yellow("read")} ${args.file_path}`));
            } else if (name === "write_file") {
              console.log(dim(`  ↳ ${yellow("write")} ${args.file_path}`));
            } else if (name === "ls") {
              console.log(dim(`  ↳ ${yellow("ls")} ${args.path || "/"}`));
            } else {
              const preview = Object.entries(args)
                .map(([k, v]) => {
                  const s = typeof v === "string" ? v : JSON.stringify(v);
                  return `${k}=${s.length > 80 ? s.slice(0, 80) + "…" : s}`;
                })
                .join(" ");
              console.log(dim(`  ↳ ${yellow(name)} ${preview}`));
            }
          }
        }

        // Tool results — just show errors, skip verbose output
        if (msg.name && msg.content && node === "tools") {
          const content =
            typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content);
          if (content.startsWith("Error")) {
            console.log(dim(`  ✗ ${msg.name}: ${content.split("\n")[0]}`));
          }
        }

        // AI text response (reasoning / final answer)
        const text = AIMessage.isInstance(msg) ? extractText(msg.content) : "";
        if (text) {
          // Only a turn without tool calls is the final answer; earlier turns are narration
          if (!msg.tool_calls?.length) lastContent = text;
          // Log first 200 chars of reasoning as preview
          const preview = text.length > 200 ? text.slice(0, 200) + "…" : text;
          console.log(dim(`  💭 ${preview}`));
        }
      }
    }
  }

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(cyan(`  ✓ done in ${elapsed}s\n`));

  if (!lastContent.trim()) throw new Error(`${label}: agent returned no final answer`);
  return lastContent;
}
