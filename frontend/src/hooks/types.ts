import type { Mode } from "../features/api/types";

export type ConnectionState = "disconnected" | "connecting" | "connected";
export type AgentState = "LISTENING" | "THINKING" | "SPEAKING";

export interface SessionConfig {
  ttsVoice: string;
  candidate: string;
  interviewer: string;
  position: string;
  positionDescription: string;
  mode: Mode;
  durationMinutes: number | null;
}

/** What a client-side `system` entry records: something we told the agent, or heard from Deepgram */
export type SystemEntryKind =
  | "silence-nudge"
  | "wrap-up"
  | "wrap-up-cancelled"
  | "injection-refused"
  | "connection-lost"
  | "error"
  | "warning";

export type TranscriptEntry =
  | { id: number; role: "user" | "assistant"; content: string; at: number }
  | { id: number; role: "system"; kind: SystemEntryKind; content: string; at: number };

/** System entries carry their kind as a prefix, both on screen and in the saved history */
export const formatEntryContent = (entry: TranscriptEntry) =>
  entry.role === "system" ? `[${entry.kind}] ${entry.content}` : entry.content;
