import type { EndReason } from "../features/api/types";
import type { AgentState, ConnectionState, SessionConfig, TranscriptEntry } from "./types";

export interface VoiceSessionState {
  connectionState: ConnectionState;
  agentState: AgentState;
  transcript: TranscriptEntry[];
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
  | { type: "ADD_TRANSCRIPT"; entry: TranscriptEntry }
  | { type: "SET_ELAPSED"; seconds: number }
  | { type: "SET_DURATION"; durationMinutes: number | null }
  | { type: "SET_ERROR"; message: string | null };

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
      return { ...state, agentState: action.agentState };

    case "ADD_TRANSCRIPT":
      return { ...state, transcript: [...state.transcript, action.entry] };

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
