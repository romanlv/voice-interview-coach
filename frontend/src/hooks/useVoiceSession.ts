import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { EndReason } from "../features/api/types";
import {
  acquireMic,
  getMicAnalyser,
  initAudioContext,
  startStreaming,
  stopMicrophone,
} from "../features/audio/mic-capture";
import { TTSPlayer } from "../features/audio/tts-player";
import type { CallConnection, CallUpdate, OpenCall } from "../features/connection/connection.ts";
import type { AgentState, SessionConfig, SystemEntryKind } from "./types";
import { useSessionPacing } from "./useSessionPacing";
import { initialState, type VoiceSessionState, voiceSessionReducer } from "./voiceSessionReducer";

let nextId = 0;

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
  /** How to reach the interviewer: directly, or through the online server */
  openCall: OpenCall;
  /** Called once when the session ends without the user asking: time up or connection lost */
  onSessionEnded: (reason: EndReason) => void;
}

export function useVoiceSession({ openCall, onSessionEnded }: VoiceSessionOptions) {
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
  /** The voice in this call, which can change during it */
  const [voice, setVoice] = useState<string | null>(null);
  /** How far into the call the voice can change. Locally, Deepgram ends the call on a later try. */
  const [voiceSeconds, setVoiceSeconds] = useState(0);

  // The latest call, kept after it ends so that it can still be saved
  const callRef = useRef<CallConnection | null>(null);
  // Aborted by teardown: closes the call, or stops one that is still being connected
  const openRef = useRef<AbortController | null>(null);
  const ttsRef = useRef<TTSPlayer>(new TTSPlayer());
  const startTimeRef = useRef<number>(0);
  // Only a session that finished connecting can be "dropped"
  const liveRef = useRef(false);
  // The user and an automatic end can race; only one save goes out per session
  const endPromiseRef = useRef<Promise<string | null> | null>(null);
  const lastAgentErrorRef = useRef<string | null>(null);
  // Drop in-flight TTS frames from a response the user barged in on
  const discardAudioRef = useRef<boolean>(false);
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
      audioFrom: ttsRef.current.receivedTime(),
    });
  }, []);

  const pacing = useSessionPacing({
    instruct: (text) => callRef.current?.instruct(text) ?? false,
    nudge: (spoken) => callRef.current?.nudge(spoken),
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

  const onAudio = useCallback((chunk: ArrayBuffer) => {
    if (!discardAudioRef.current) ttsRef.current.playChunk(chunk);
  }, []);

  const onSystemLine = useCallback(
    (kind: SystemEntryKind, content: string) => {
      if (kind === "silence-nudge") {
        discardAudioRef.current = false;
        // Pacing logs it as a system entry
        pacing.onNudgeSpoken(content);
        return;
      }
      addSystemEntry(kind, content);
      // Try again after another silence, unless a turn is under way: re-arming
      // would also clear the stall timer of a pending reply, or nudge mid-answer
      if (
        kind === "injection-refused" &&
        agentStateRef.current === "LISTENING" &&
        !userSpeakingRef.current
      ) {
        pacing.onAgentDone();
      }
      if (kind === "error") {
        lastAgentErrorRef.current = content;
        dispatch({ type: "SET_ERROR", message: content });
        // A failed reply would otherwise leave the agent "thinking" forever
        if (agentStateRef.current === "THINKING") {
          setAgentState("LISTENING");
          pacing.onAgentDone();
        }
      }
    },
    [pacing, addSystemEntry, setAgentState],
  );

  const onUpdate = useCallback(
    (update: CallUpdate) => {
      switch (update.type) {
        case "ConversationText": {
          const { role, content } = update;
          if (role === "assistant") discardAudioRef.current = false;
          dispatch({
            type: "ADD_TRANSCRIPT",
            entry: { id: nextId++, role, content, at: Date.now() },
            audioFrom: ttsRef.current.receivedTime(),
          });
          if (role === "user") {
            userSpeakingRef.current = false;
            // User text only arrives once Flux has detected end of turn, so the
            // agent is now working on its reply — unless its audio already owns the state
            if (agentStateRef.current !== "SPEAKING") {
              setAgentState("THINKING");
              pacing.onUserTurnEnd();
            }
          }
          break;
        }

        case "AgentThinking":
          // Can arrive mid-reply (e.g. around a function call); the reply's audio still owns the state
          if (agentStateRef.current === "SPEAKING") break;
          setAgentState("THINKING");
          pacing.onUserTurnEnd();
          break;

        case "UserStartedSpeaking":
          userSpeakingRef.current = true;
          setAgentState("LISTENING");
          discardAudioRef.current = true;
          waitingForAgentAudioDrainRef.current = false;
          ttsRef.current.stop();
          pacing.onUserSpeaking();
          break;

        case "AgentStartedSpeaking":
          discardAudioRef.current = false;
          setAgentState("SPEAKING");
          waitingForAgentAudioDrainRef.current = false;
          pacing.onAgentSpeaking();
          break;

        case "AgentAudioDone":
          // The user barged in on this reply: its audio was dropped and the
          // floor is already theirs, so there's no silence to time
          if (discardAudioRef.current) {
            waitingForAgentAudioDrainRef.current = false;
            break;
          }
          dispatch({ type: "REPLY_RECEIVED", audioEnd: ttsRef.current.receivedTime() });
          // Wait until local playback is fully drained before opening the
          // response window for silence nudges.
          waitingForAgentAudioDrainRef.current = true;
          if (ttsRef.current.remainingTime() <= 0) {
            waitingForAgentAudioDrainRef.current = false;
            setAgentState("LISTENING");
            pacing.onAgentDone();
          }
          break;

        case "SystemLine":
          onSystemLine(update.kind, update.content);
          break;

        case "VoiceChanged":
          setVoice(update.voice);
          break;

        case "TimeUp":
          pacing.onTimeLimit();
          break;

        case "Ended":
          dispatch({ type: "SESSION_ENDED", reason: update.reason });
          break;
      }
    },
    [pacing, setAgentState, onSystemLine],
  );

  // Release everything a session holds. Leaves reducer state (transcript, config) intact.
  const teardown = useCallback(() => {
    openRef.current?.abort();
    openRef.current = null;
    liveRef.current = false;
    pacing.stop();
    // The DISCONNECT / CONNECT_START that follows resets the reducer's copy
    agentStateRef.current = "LISTENING";
    waitingForAgentAudioDrainRef.current = false;
    userSpeakingRef.current = false;
    discardAudioRef.current = false;
    ttsRef.current.stop();
    stopMicrophone();
    setAgentAnalyser(null);
    setUserAnalyser(null);
  }, [pacing]);

  const disconnect = useCallback(() => {
    teardown();
    dispatch({ type: "DISCONNECT" });
  }, [teardown]);

  const onLost = useCallback(
    (detail: string) => {
      const wasLive = liveRef.current;
      addSystemEntry("connection-lost", detail);
      teardown();
      dispatch({ type: "DISCONNECT" });
      // Before that, connect() is still running and reports the failure itself
      if (wasLive) dispatch({ type: "SESSION_ENDED", reason: "dropped" });
    },
    [teardown, addSystemEntry],
  );

  /** Rejects with an Error whose message can be shown to the user as-is. */
  const connect = useCallback(
    async (config: SessionConfig) => {
      teardown();
      const open = new AbortController();
      openRef.current = open;
      callRef.current = null;
      const assertCurrent = () => {
        if (open.signal.aborted)
          throw new Error("The connection closed while starting the interview.");
      };
      dispatch({ type: "CONNECT_START" });
      setVoice(config.ttsVoice);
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

        // 2. The call itself
        const call = await openCall(config, { onAudio, onUpdate, onLost }, open.signal);
        assertCurrent();
        callRef.current = call;

        // 3. Stream the already-granted microphone
        await startStreaming(micStream, call.sendAudio);
        assertCurrent();
        setUserAnalyser(getMicAnalyser());

        startTimeRef.current = Date.now();
        const { durationMinutes, voiceLockedAt, timedByServer } = call;
        setVoiceSeconds(
          voiceLockedAt === null ? Infinity : (voiceLockedAt - startTimeRef.current) / 1000,
        );
        liveRef.current = true;
        pacing.start(startTimeRef.current, timedByServer ? null : durationMinutes);
        dispatch({ type: "CONNECT_SUCCESS", config: { ...config, durationMinutes } });
      } catch (error) {
        console.error("Connection error:", error);
        // Otherwise whoever superseded us (teardown, socket close, a newer connect) owns cleanup
        if (!open.signal.aborted) disconnect();
        throw new Error(describeStartupError(error, lastAgentErrorRef.current), { cause: error });
      }
    },
    [openCall, onAudio, onUpdate, onLost, teardown, disconnect, pacing],
  );

  // Release mic/socket if the component unmounts mid-session
  useEffect(() => teardown, [teardown]);

  /** Ends and saves the call; gives the saved session's name if the server tells it. */
  const endSession = useCallback(
    (endReason: EndReason): Promise<string | null> => {
      if (endPromiseRef.current) return endPromiseRef.current;
      const { activeConfig, transcript, durationMinutes } = stateRef.current;
      const call = callRef.current;
      if (!activeConfig || !call) return Promise.resolve(null);

      endPromiseRef.current = call.finish({
        config: activeConfig,
        startTime: startTimeRef.current,
        endReason,
        durationMinutes,
        transcript,
      });
      disconnect();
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

  const changeVoice = useCallback((next: string) => callRef.current?.changeVoice(next), []);

  const playedTime = useCallback(() => ttsRef.current.playedTime(), []);

  const dismissError = useCallback(() => dispatch({ type: "SET_ERROR", message: null }), []);

  return {
    connectionState: state.connectionState,
    agentState: state.agentState,
    transcript: state.transcript,
    captions: state.captions,
    /** Seconds of the interviewer's audio played so far, for the captions */
    playedTime,
    activeConfig: state.activeConfig,
    durationMinutes: state.durationMinutes,
    elapsedSeconds: state.elapsedSeconds,
    error: state.error,
    agentAnalyser,
    userAnalyser,
    voice,
    canChangeVoice: state.elapsedSeconds < voiceSeconds,
    connect,
    /** Stops a start in progress; its connect() then rejects */
    cancel: disconnect,
    changeVoice,
    endSession,
    setDuration,
    dismissError,
  };
}
