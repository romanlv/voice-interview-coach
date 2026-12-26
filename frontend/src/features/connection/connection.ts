import type { CallEvent } from "../../../../shared/call.ts";
import type { SessionConfig, TranscriptEntry } from "../../hooks/types";
import type { EndReason } from "../api/types";

/** What happens during a call. Both versions report it in the online version's words. */
export type CallUpdate = Exclude<CallEvent, { type: "Ready" | "Failed" }>;

export interface CallHandlers {
  /** The interviewer's voice: linear16 mono, 24 kHz */
  onAudio: (chunk: ArrayBuffer) => void;
  onUpdate: (update: CallUpdate) => void;
  /** The connection closed on its own */
  onLost: (detail: string) => void;
}

export interface FinishedCall {
  config: SessionConfig;
  startTime: number;
  endReason: EndReason;
  durationMinutes: number | null;
  transcript: TranscriptEntry[];
}

/** A running call. Aborting the signal it was opened with closes it. */
export interface CallConnection {
  /** The limit that applies; null for none */
  durationMinutes: number | null;
  /** When it becomes too late to change the voice (epoch ms); null for never */
  voiceLockedAt: number | null;
  /** The server keeps the time and says when it's up, so the page must not */
  timedByServer: boolean;
  /** The candidate's voice: linear16 mono, 16 kHz */
  sendAudio: (chunk: ArrayBuffer) => void;
  /** Breaks a silence. `spoken` counts the nudges since the candidate last spoke. */
  nudge: (spoken: number) => void;
  changeVoice: (voice: string) => void;
  /** Steers the interviewer without a word being spoken; false if it couldn't be sent */
  instruct: (text: string) => boolean;
  /**
   * Ends the call if it still runs, and saves it. Gives the saved session's name if the server
   * tells it, or null. Works after the connection is lost, too.
   */
  finish: (call: FinishedCall) => Promise<string | null>;
}

/** Rejects with an Error whose message can be shown. The microphone must be ready by then. */
export type OpenCall = (
  config: SessionConfig,
  handlers: CallHandlers,
  signal: AbortSignal,
) => Promise<CallConnection>;
