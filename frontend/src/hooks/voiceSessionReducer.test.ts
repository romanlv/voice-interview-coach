import { describe, expect, test } from "bun:test";
import type { SessionConfig, TranscriptEntry } from "./types";
import { initialState, type VoiceSessionState, voiceSessionReducer } from "./voiceSessionReducer";

const config: SessionConfig = {
  ttsVoice: "thalia",
  candidate: "alice",
  interviewer: "bob",
  position: "",
  positionDescription: "",
  mode: "interview",
  durationMinutes: 15,
};

const entry: TranscriptEntry = { id: 1, role: "user", content: "hi", at: 0 };

const live: VoiceSessionState = {
  ...initialState,
  connectionState: "connected",
  agentState: "SPEAKING",
  activeConfig: config,
  durationMinutes: 20,
  elapsedSeconds: 42,
  transcript: [entry],
  error: "boom",
};

describe("voiceSessionReducer", () => {
  test("CONNECT_START clears everything from the previous session", () => {
    const next = voiceSessionReducer({ ...live, endedBy: "time" }, { type: "CONNECT_START" });
    expect(next).toEqual({ ...initialState, connectionState: "connecting" });
  });

  test("CONNECT_SUCCESS takes the starting limit from the config", () => {
    const next = voiceSessionReducer(initialState, { type: "CONNECT_SUCCESS", config });
    expect(next.connectionState).toBe("connected");
    expect(next.activeConfig).toBe(config);
    expect(next.durationMinutes).toBe(15);
  });

  test("DISCONNECT keeps transcript and config so a dropped session can be saved", () => {
    const next = voiceSessionReducer(live, { type: "DISCONNECT" });
    expect(next.connectionState).toBe("disconnected");
    expect(next.agentState).toBe("LISTENING");
    expect(next.transcript).toEqual([entry]);
    expect(next.activeConfig).toBe(config);
  });

  test("SESSION_ENDED: first reason wins", () => {
    const timeUp = voiceSessionReducer(live, { type: "SESSION_ENDED", reason: "time" });
    const dropped = voiceSessionReducer(timeUp, { type: "SESSION_ENDED", reason: "dropped" });
    expect(dropped.endedBy).toBe("time");
    expect(dropped).toBe(timeUp);
  });

  test("SET_AGENT_STATE", () => {
    const next = voiceSessionReducer(live, { type: "SET_AGENT_STATE", agentState: "THINKING" });
    expect(next.agentState).toBe("THINKING");
  });

  test("ADD_TRANSCRIPT appends without mutating", () => {
    const second: TranscriptEntry = { id: 2, role: "assistant", content: "hello", at: 1 };
    const next = voiceSessionReducer(live, { type: "ADD_TRANSCRIPT", entry: second });
    expect(next.transcript).toEqual([entry, second]);
    expect(live.transcript).toEqual([entry]);
  });

  test("SET_ELAPSED, SET_DURATION, SET_ERROR", () => {
    let next = voiceSessionReducer(live, { type: "SET_ELAPSED", seconds: 61 });
    next = voiceSessionReducer(next, { type: "SET_DURATION", durationMinutes: null });
    next = voiceSessionReducer(next, { type: "SET_ERROR", message: null });
    expect(next.elapsedSeconds).toBe(61);
    expect(next.durationMinutes).toBeNull();
    expect(next.error).toBeNull();
    // The live limit changes; the session's starting config doesn't
    expect(next.activeConfig?.durationMinutes).toBe(15);
  });
});
