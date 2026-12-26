import type { EndReason, Mode } from "./session-params.ts";
import type { ErrorCode } from "./space.ts";

// The online call: browser <-> Durable Object. The Durable Object talks to Deepgram itself, so the
// browser never gets the key, the prompt or Deepgram's settings.
//
//   1. POST /api/session/start           checks the limits and writes the prompt; can take a minute
//   2. WebSocket /api/session/call?id=…  connects the call, once per session
//
// Audio is binary both ways, as with Deepgram: linear16 mono, 16 kHz up and 24 kHz down.

/** POST /api/session/start */
export interface StartRequest {
  /** A built-in interviewer or a saved one's id */
  interviewer: string;
  /** A saved job's id */
  position?: string;
  mode: Mode;
  /** Null means all minutes left. More than what is left is cut to it. */
  durationMinutes: number | null;
  voice: string;
  /** IANA name, e.g. "Europe/Berlin" */
  timeZone: string;
}

export interface StartResponse {
  id: string;
  /** The limit that applies; null if the minutes are unlimited and none was asked for */
  durationMinutes: number | null;
}

/** GET /api/session/<id>: what became of a call whose socket dropped before Ended */
export interface CallState {
  /** "running" also covers a call that hasn't connected yet, or whose loss isn't noticed yet */
  state: "running" | "saved" | "over";
  /** The saved session's name; null unless "saved" */
  session: string | null;
}

/** Everything a browser may send besides audio. Anything else is ignored, and so is too much of it. */
export type CallAction =
  /** At least every 10 seconds when no audio is sent; 30 seconds of silence count as a lost call */
  | { type: "KeepAlive" }
  /** Nobody is speaking: say the next nudge. The server picks the words and knows when to stop. */
  | { type: "Nudge" }
  /** At most every 3 seconds; answered with VoiceChanged */
  | { type: "ChangeVoice"; voice: string }
  /** Answered with Ended */
  | { type: "End" };

/** App events in the transcript; the online server writes them itself */
export type SystemLineKind =
  | "silence-nudge"
  | "wrap-up"
  | "injection-refused"
  | "connection-lost"
  | "error"
  | "warning";

/** Everything the server sends besides audio */
export type CallEvent =
  /** The voice service is ready and the time has started. Send audio from now on. */
  | { type: "Ready"; durationMinutes: number | null }
  // The same names as Deepgram's own events, but with these fields only
  | { type: "ConversationText"; role: "user" | "assistant"; content: string }
  | { type: "UserStartedSpeaking" }
  | { type: "AgentThinking" }
  | { type: "AgentStartedSpeaking" }
  | { type: "AgentAudioDone" }
  /** Already saved in the transcript. A spoken nudge comes only as this, not as ConversationText. */
  | { type: "SystemLine"; kind: SystemLineKind; content: string }
  | { type: "VoiceChanged"; voice: string }
  /** The time is up: send End once the interviewer has finished speaking. Within 20 seconds the server ends it. */
  | { type: "TimeUp" }
  /** The call never started. The socket closes after it. */
  | { type: "Failed"; code: ErrorCode; error: string }
  /** The transcript is saved. The socket closes after it. */
  | { type: "Ended"; reason: EndReason; session: string | null };
