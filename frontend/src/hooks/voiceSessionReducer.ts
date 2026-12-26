import type { EndReason } from "../features/api/types";
import {
  type CaptionState,
  captionTurn,
  interviewerSaid,
  noCaptions,
  youSaid,
} from "../lib/captions";
import type { AgentState, ConnectionState, SessionConfig, TranscriptEntry } from "./types";

export interface VoiceSessionState {
  connectionState: ConnectionState;
  agentState: AgentState;
  transcript: TranscriptEntry[];
  captions: CaptionState;
  /** Setup choices for the session; durationMinutes here is the starting limit */
  activeConfig: SessionConfig | null;
  /** Live limit, adjustable mid-session */
  durationMinutes: number | null;
  elapsedSeconds: number;
  /** Latest Deepgram Error, shown until dismissed */
  error: string | null;
  /** Set once when the session ends on its own (time up, dropped connection) */
  endedBy: EndReason | null;
}

export const initialState: VoiceSessionState = {
  connectionState: "disconnected",
  agentState: "LISTENING",
  transcript: [],
  captions: noCaptions,
  activeConfig: null,
  durationMinutes: null,
  elapsedSeconds: 0,
  error: null,
  endedBy: null,
};

export type VoiceSessionAction =
  | { type: "CONNECT_START" }
  | { type: "CONNECT_SUCCESS"; config: SessionConfig }
  | { type: "DISCONNECT" }
  | { type: "SESSION_ENDED"; reason: EndReason }
  | { type: "SET_AGENT_STATE"; agentState: AgentState }
  /** audioFrom: where the audio of something the interviewer says starts */
  | { type: "ADD_TRANSCRIPT"; entry: TranscriptEntry; audioFrom?: number }
  | { type: "REPLY_RECEIVED"; audioEnd: number }
  | { type: "SET_ELAPSED"; seconds: number }
  | { type: "SET_DURATION"; durationMinutes: number | null }
  | { type: "SET_ERROR"; message: string | null };

function addCaption(
  captions: CaptionState,
  entry: TranscriptEntry,
  audioFrom: number,
): CaptionState {
  if (entry.role === "user") return youSaid(captions, entry.content);
  const nudge = entry.role === "system" && entry.kind === "silence-nudge";
  if (entry.role === "system" && !nudge) return captions;
  return interviewerSaid(captions, entry.content, audioFrom, nudge);
}

export function voiceSessionReducer(
  state: VoiceSessionState,
  action: VoiceSessionAction,
): VoiceSessionState {
  switch (action.type) {
    case "CONNECT_START":
      return { ...initialState, connectionState: "connecting" };

    case "CONNECT_SUCCESS":
      return {
        ...state,
        connectionState: "connected",
        activeConfig: action.config,
        durationMinutes: action.config.durationMinutes,
      };

    // Keep transcript and config so a dropped session can still be saved;
    // CONNECT_START clears them for the next session
    case "DISCONNECT":
      return { ...state, connectionState: "disconnected", agentState: "LISTENING" };

    case "SESSION_ENDED":
      // First reason wins: a drop right after time-up is still a time-up
      return state.endedBy ? state : { ...state, endedBy: action.reason };

    case "SET_AGENT_STATE":
      return {
        ...state,
        agentState: action.agentState,
        captions: captionTurn(state.captions, state.agentState, action.agentState),
      };

    case "ADD_TRANSCRIPT":
      return {
        ...state,
        transcript: [...state.transcript, action.entry],
        captions: addCaption(state.captions, action.entry, action.audioFrom ?? 0),
      };

    case "REPLY_RECEIVED":
      return { ...state, captions: { ...state.captions, end: action.audioEnd } };

    case "SET_ELAPSED":
      return { ...state, elapsedSeconds: action.seconds };

    case "SET_DURATION":
      return { ...state, durationMinutes: action.durationMinutes };

    case "SET_ERROR":
      return { ...state, error: action.message };

    default:
      return state;
  }
}
