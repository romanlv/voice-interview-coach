import type { AgentState } from "../hooks/types";

export const AGENT_STATE_STYLE: Record<
  AgentState,
  { color: string; label: string; dotColor: string }
> = {
  LISTENING: { color: "text-emerald-400", label: "Listening", dotColor: "bg-emerald-400" },
  THINKING: { color: "text-yellow-400", label: "Thinking...", dotColor: "bg-yellow-400" },
  SPEAKING: { color: "text-blue-400", label: "Speaking", dotColor: "bg-blue-400" },
};
