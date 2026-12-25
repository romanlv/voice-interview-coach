import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import * as api from "../features/api/client";
import type { EndReason, HistoryMessage, SessionSummary } from "../features/api/types";
import {
  acquireMic,
  getMicAnalyser,
  initAudioContext,
  startStreaming,
  stopMicrophone,
} from "../features/audio/mic-capture";
import { TTSPlayer } from "../features/audio/tts-player";
import { buildAgentSettings } from "../features/connection/agent-settings";
import {
  type AgentEvent,
  type ClientMessage,
  EVT_AGENT_AUDIO_DONE,
  EVT_AGENT_STARTED_SPEAKING,
  EVT_AGENT_THINKING,
  EVT_CONVERSATION_TEXT,
  EVT_ERROR,
  EVT_INJECTION_REFUSED,
  EVT_USER_STARTED_SPEAKING,
  EVT_WARNING,
  WARN_INJECTION_REFUSED_PREFIX,
} from "../features/connection/protocol";
import {
  type AgentState,
  formatEntryContent,
  type SessionConfig,
  type SystemEntryKind,
  type TranscriptEntry,
} from "./types";
import { useSessionPacing } from "./useSessionPacing";
import { initialState, type VoiceSessionState, voiceSessionReducer } from "./voiceSessionReducer";

const AGENT_URL = "wss://agent.deepgram.com/v1/agent/converse";
// Deepgram closes a socket that gets neither audio nor a KeepAlive for ~10s
const KEEPALIVE_INTERVAL_MS = 8_000;
const CONNECT_TIMEOUT_MS = 15_000;

let nextId = 0;

/** The backend's history format */
const toHistory = (transcript: TranscriptEntry[]): HistoryMessage[] =>
  transcript.map((e) => ({ role: e.role, content: formatEntryContent(e) }));

/** Deepgram Error/Warning payloads have used both `description` and `message` */
const describeAgentNotice = (data: AgentEvent) =>
  `${data.description || data.message || "(no description)"}${data.code ? ` (${data.code})` : ""}`;

function describeStartupError(err: unknown, agentError: string | null): string {
  // getUserMedia failures
  if (err instanceof DOMException) {
    switch (err.name) {
      case "NotAllowedError":
      case "SecurityError":
        return "Microphone access was blocked. Allow microphone access for this site in your browser settings, then try again.";
      case "NotFoundError":
        return "No microphone was found. Connect one and try again.";
      case "NotReadableError":
        return "Your microphone couldn't be started. It may be in use by another app.";
    }
  }
  // Deepgram usually explains a rejected session in an Error message before closing
  if (agentError) return `The voice service reported an error: ${agentError}`;
  return err instanceof Error ? err.message : "Something went wrong while starting the interview.";
}

interface VoiceSessionOptions {
  /** Called once when the session ends without the user asking: time up or connection lost */
  onSessionEnded: (reason: EndReason) => void;
}

export function useVoiceSession({ onSessionEnded }: VoiceSessionOptions) {
  const [state, dispatch] = useReducer(voiceSessionReducer, initialState);
  // Socket and timer callbacks outlive renders and must read current values
  const stateRef = useRef<VoiceSessionState>(initialState);
  useLayoutEffect(() => {
    stateRef.current = state;
  });
  // stateRef only catches up on the next render, but socket events can arrive
  // back to back; agent-state guards read this, kept in step by setAgentState
  const agentStateRef = useRef<AgentState>(initialState.agentState);
  const onSessionEndedRef = useRef(onSessionEnded);
  useLayoutEffect(() => {
    onSessionEndedRef.current = onSessionEnded;
  });

  const [agentAnalyser, setAgentAnalyser] = useState<AnalyserNode | null>(null);
  const [userAnalyser, setUserAnalyser] = useState<AnalyserNode | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const ttsRef = useRef<TTSPlayer>(new TTSPlayer());
  const startTimeRef = useRef<number>(0);
  // Bumped by teardown so an in-flight connect() knows it has been superseded
  const connectGenRef = useRef(0);
  // Only a session that finished connecting can be "dropped"
  const liveRef = useRef(false);
  // The user and an automatic end can race; only one save goes out per session
  const endPromiseRef = useRef<Promise<SessionSummary | null> | null>(null);
  const lastAgentErrorRef = useRef<string | null>(null);
  // Injected agent messages are logged as system entries; skip their assistant echo
  const pendingEchoesRef = useRef<string[]>([]);
  // Drop in-flight TTS frames from a response the user barged in on
  const discardAudioRef = useRef<boolean>(false);
  const keepAliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const waitingForAgentAudioDrainRef = useRef<boolean>(false);
  // Agent state is LISTENING both while the user talks and while the floor sits silent
  const userSpeakingRef = useRef<boolean>(false);

  const setAgentState = useCallback((agentState: AgentState) => {
    agentStateRef.current = agentState;
    dispatch({ type: "SET_AGENT_STATE", agentState });
  }, []);

  const addSystemEntry = useCallback((kind: SystemEntryKind, content: string) => {
    dispatch({
      type: "ADD_TRANSCRIPT",
      entry: { id: nextId++, role: "system", kind, content, at: Date.now() },
    });
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    if (msg.type !== "KeepAlive") console.log(msg);
    ws.send(JSON.stringify(msg));
    if (msg.type === "InjectAgentMessage") pendingEchoesRef.current.push(msg.message);
    return true;
  }, []);

  const pacing = useSessionPacing({
    send,
    log: addSystemEntry,
    isAwaitingUser: () =>
      agentStateRef.current === "LISTENING" &&
      !userSpeakingRef.current &&
      !waitingForAgentAudioDrainRef.current &&
      ttsRef.current.remainingTime() <= 0,
    onTick: (seconds) => dispatch({ type: "SET_ELAPSED", seconds }),
    onThinkingStalled: () => {
      if (agentStateRef.current === "THINKING") setAgentState("LISTENING");
    },
    onTimeUp: () => dispatch({ type: "SESSION_ENDED", reason: "time" }),
  });

  // Notified from an effect, not inline, so the callback sees the final
  // transcript (e.g. the connection-lost entry) when it saves the session
  useEffect(() => {
    if (state.endedBy) onSessionEndedRef.current(state.endedBy);
  }, [state.endedBy]);

  useEffect(() => {
    const tts = ttsRef.current;

    tts.onPlayStart = () => {
      setAgentState("SPEAKING");
      pacing.onAgentSpeaking();
    };

    tts.onPlayStop = () => {
      if (!waitingForAgentAudioDrainRef.current) return;
      waitingForAgentAudioDrainRef.current = false;
      setAgentState("LISTENING");
      pacing.onAgentDone();
    };

    return () => {
      tts.onPlayStart = null;
      tts.onPlayStop = null;
    };
  }, [pacing, setAgentState]);

  // Deepgram refuses an injection either as InjectionRefused or as a Warning.
  // Nothing pending means this one was already handled (or the user's turn
  // cleared it), so a refusal reported twice is only acted on once.
  const handleInjectionRefused = useCallback(
    (detail: string) => {
      if (pendingEchoesRef.current.length === 0) return;
      // The refused message will never be echoed
      pendingEchoesRef.current.shift();
      addSystemEntry("injection-refused", detail);
      // Try again after another silence, unless a turn is under way: re-arming
      // would also clear the stall timer of a pending reply, or nudge mid-answer
      if (agentStateRef.current === "LISTENING" && !userSpeakingRef.current) pacing.onAgentDone();
    },
    [pacing, addSystemEntry],
  );

  const handleMessage = useCallback(
    (event: MessageEvent) => {
      // Frames still queued on a socket we've torn down must not touch the next session
      if (event.currentTarget !== wsRef.current) return;
      // Binary = TTS audio from Deepgram agent
      if (event.data instanceof ArrayBuffer) {
        if (!discardAudioRef.current) ttsRef.current.playChunk(event.data);
        return;
      }

      let data: AgentEvent;
      try {
        data = JSON.parse(event.data);
      } catch (error) {
        console.error("Error parsing message:", error);
        return;
      }

      switch (data.type) {
        case EVT_CONVERSATION_TEXT: {
          const role = data.role === "assistant" ? "assistant" : "user";
          const content = data.content ?? "";
          if (role === "assistant") {
            discardAudioRef.current = false;
            const echoIdx = pendingEchoesRef.current.indexOf(content);
            if (echoIdx !== -1) {
              pendingEchoesRef.current.splice(echoIdx, 1);
              // Only now is the nudge known to be spoken; pacing logs it as a system entry
              pacing.onNudgeSpoken(content);
              break;
            }
          }
          dispatch({
            type: "ADD_TRANSCRIPT",
            entry: { id: nextId++, role, content, at: Date.now() },
          });
          if (role === "user") {
            userSpeakingRef.current = false;
            // Echoes arrive right after injection — anything still pending won't match
            pendingEchoesRef.current = [];
            // User text only arrives once Flux has detected end of turn, so the
            // agent is now working on its reply — unless its audio already owns the state
            if (agentStateRef.current !== "SPEAKING") {
              setAgentState("THINKING");
              pacing.onUserTurnEnd();
            }
          }
          break;
        }

        case EVT_AGENT_THINKING:
          // Can arrive mid-reply (e.g. around a function call); the reply's audio still owns the state
          if (agentStateRef.current === "SPEAKING") break;
          setAgentState("THINKING");
          pacing.onUserTurnEnd();
          break;

        case EVT_USER_STARTED_SPEAKING:
          userSpeakingRef.current = true;
          setAgentState("LISTENING");
          discardAudioRef.current = true;
          waitingForAgentAudioDrainRef.current = false;
          ttsRef.current.stop();
          pacing.onUserSpeaking();
          break;

        case EVT_AGENT_STARTED_SPEAKING:
          discardAudioRef.current = false;
          setAgentState("SPEAKING");
          waitingForAgentAudioDrainRef.current = false;
          pacing.onAgentSpeaking();
          break;

        case EVT_AGENT_AUDIO_DONE:
          // The user barged in on this reply: its audio was dropped and the
          // floor is already theirs, so there's no silence to time
          if (discardAudioRef.current) {
            waitingForAgentAudioDrainRef.current = false;
            break;
          }
          // Wait until local playback is fully drained before opening the
          // response window for silence nudges.
          waitingForAgentAudioDrainRef.current = true;
          if (ttsRef.current.remainingTime() <= 0) {
            waitingForAgentAudioDrainRef.current = false;
            setAgentState("LISTENING");
            pacing.onAgentDone();
          }
          break;

        case EVT_INJECTION_REFUSED:
          handleInjectionRefused(data.message || "(no message)");
          break;

        case EVT_WARNING:
          console.warn("Deepgram warning:", data);
          if (data.code?.startsWith(WARN_INJECTION_REFUSED_PREFIX)) {
            handleInjectionRefused(describeAgentNotice(data));
          } else {
            addSystemEntry("warning", describeAgentNotice(data));
          }
          break;

        case EVT_ERROR: {
          console.error("Deepgram error:", data);
          const message = describeAgentNotice(data);
          lastAgentErrorRef.current = message;
          addSystemEntry("error", message);
          dispatch({ type: "SET_ERROR", message });
          // A failed reply would otherwise leave the agent "thinking" forever
          if (agentStateRef.current === "THINKING") {
            setAgentState("LISTENING");
            pacing.onAgentDone();
          }
          break;
        }
      }
    },
    [pacing, addSystemEntry, setAgentState, handleInjectionRefused],
  );

  // Release everything a session holds. Leaves reducer state (transcript, config) intact.
  const teardown = useCallback(() => {
    connectGenRef.current++;
    liveRef.current = false;
    pacing.stop();
    // The DISCONNECT / CONNECT_START that follows resets the reducer's copy
    agentStateRef.current = "LISTENING";
    waitingForAgentAudioDrainRef.current = false;
    userSpeakingRef.current = false;
    discardAudioRef.current = false;
    pendingEchoesRef.current = [];
    if (keepAliveRef.current) {
      clearInterval(keepAliveRef.current);
      keepAliveRef.current = null;
    }
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws && ws.readyState !== WebSocket.CLOSED) ws.close(1000, "User disconnected");
    ttsRef.current.stop();
    stopMicrophone();
    setAgentAnalyser(null);
    setUserAnalyser(null);
  }, [pacing]);

  const disconnect = useCallback(() => {
    teardown();
    dispatch({ type: "DISCONNECT" });
  }, [teardown]);

  /** Rejects with an Error whose message can be shown to the user as-is. */
  const connect = useCallback(
    async (config: SessionConfig) => {
      teardown();
      const generation = connectGenRef.current;
      const superseded = () => generation !== connectGenRef.current;
      const assertCurrent = () => {
        if (superseded()) throw new Error("The connection closed while starting the interview.");
      };
      dispatch({ type: "CONNECT_START" });
      endPromiseRef.current = null;
      lastAgentErrorRef.current = null;

      try {
        // 1. Audio contexts and mic first. The contexts must be created
        //    synchronously inside the click's user activation (Safari), and
        //    asking for the mic before the socket opens keeps the permission
        //    prompt from running over the greeting. The stream is held by
        //    mic-capture, so teardown stops it on any failure from here on.
        const [, , micStream] = await Promise.all([
          ttsRef.current.init(),
          initAudioContext(),
          acquireMic(),
        ]);
        assertCurrent();
        setAgentAnalyser(ttsRef.current.getAnalyser());

        // 2. Check voice access before the slow, paid prompt. This token isn't kept:
        //    it would expire while the prompt is being written.
        await api.fetchDeepgramToken();
        assertCurrent();

        // 3. System prompt and greeting
        const { prompt, greeting } = await api.fetchPrompt({
          ...api.toSessionParams(config),
          durationMinutes: config.durationMinutes || undefined,
        });

        // 4. Deepgram token
        const token = await api.fetchDeepgramToken();
        assertCurrent();

        // 5. Connect to Deepgram Voice Agent
        const ws = new WebSocket(AGENT_URL, ["bearer", token]);
        ws.binaryType = "arraybuffer";
        wsRef.current = ws;

        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(
            () => reject(new Error("Timed out connecting to the voice service.")),
            CONNECT_TIMEOUT_MS,
          );
          ws.addEventListener("open", () => {
            clearTimeout(timeout);
            ws.send(
              JSON.stringify(buildAgentSettings({ prompt, greeting, voice: config.ttsVoice })),
            );
            // Don't wait a full interval: mic audio only starts flowing after this resolves
            ws.send(JSON.stringify({ type: "KeepAlive" } satisfies ClientMessage));
            resolve();
          });
          ws.addEventListener("error", (e) => {
            console.error("WebSocket error:", e);
            clearTimeout(timeout);
            reject(new Error("Couldn't connect to the voice service."));
          });
          ws.addEventListener("message", handleMessage);
          ws.addEventListener("close", (e) => {
            clearTimeout(timeout);
            // No-op once resolved; covers a close before open
            reject(new Error(`The voice service closed the connection (${e.code}).`));
            // A late close from a previous socket must not tear down the current session
            if (wsRef.current !== ws) return;
            const wasLive = liveRef.current;
            console.warn(`WebSocket closed unexpectedly: ${e.code} ${e.reason}`);
            addSystemEntry(
              "connection-lost",
              `Connection closed (${e.code}${e.reason ? `: ${e.reason}` : ""})`,
            );
            teardown();
            dispatch({ type: "DISCONNECT" });
            // Before that, connect() is still running and reports the failure itself
            if (wasLive) dispatch({ type: "SESSION_ENDED", reason: "dropped" });
          });
        });
        assertCurrent();

        // 6. KeepAlive
        keepAliveRef.current = setInterval(
          () => send({ type: "KeepAlive" }),
          KEEPALIVE_INTERVAL_MS,
        );

        // 7. Stream the already-granted microphone to Deepgram
        await startStreaming(micStream, (buffer: ArrayBuffer) => {
          if (ws.readyState === WebSocket.OPEN) ws.send(buffer);
        });
        assertCurrent();
        setUserAnalyser(getMicAnalyser());

        startTimeRef.current = Date.now();
        liveRef.current = true;
        pacing.start(startTimeRef.current, config.durationMinutes);
        dispatch({ type: "CONNECT_SUCCESS", config });
      } catch (error) {
        console.error("Connection error:", error);
        // Otherwise whoever superseded us (teardown, socket close, a newer connect) owns cleanup
        if (!superseded()) disconnect();
        throw new Error(describeStartupError(error, lastAgentErrorRef.current), { cause: error });
      }
    },
    [handleMessage, teardown, disconnect, addSystemEntry, send, pacing],
  );

  // Release mic/socket if the component unmounts mid-session
  useEffect(() => teardown, [teardown]);

  const endSession = useCallback(
    (endReason: EndReason): Promise<SessionSummary | null> => {
      if (endPromiseRef.current) return endPromiseRef.current;
      const { activeConfig, transcript, durationMinutes } = stateRef.current;
      if (!activeConfig) return Promise.resolve(null);

      disconnect();

      endPromiseRef.current =
        transcript.length === 0
          ? Promise.resolve(null)
          : api.endSession({
              ...api.toSessionParams(activeConfig),
              startTime: startTimeRef.current,
              endReason,
              durationMinutes: durationMinutes || undefined,
              history: toHistory(transcript),
            });
      return endPromiseRef.current;
    },
    [disconnect],
  );

  const setDuration = useCallback(
    (durationMinutes: number | null) => {
      dispatch({ type: "SET_DURATION", durationMinutes });
      pacing.setDuration(durationMinutes);
    },
    [pacing],
  );

  const dismissError = useCallback(() => dispatch({ type: "SET_ERROR", message: null }), []);

  return {
    connectionState: state.connectionState,
    agentState: state.agentState,
    transcript: state.transcript,
    activeConfig: state.activeConfig,
    durationMinutes: state.durationMinutes,
    elapsedSeconds: state.elapsedSeconds,
    error: state.error,
    agentAnalyser,
    userAnalyser,
    connect,
    endSession,
    setDuration,
    dismissError,
  };
}
