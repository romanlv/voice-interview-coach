import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { ClientMessage } from "../features/connection/protocol";
import { nudgeContent, wrapUpAtSeconds, wrapUpInstruction } from "./pacing-rules";
import type { SystemEntryKind } from "./types";

const SILENCE_TIMEOUT_MS = 15_000;
// The agent normally starts answering within a few seconds of the user's turn;
// past this it has probably dropped the turn (e.g. too short to respond to)
const THINKING_STALL_MS = 10_000;
// At time-up the agent may be mid-sentence; let it finish, but not forever
const TIME_UP_GRACE_MS = 20_000;
const TICK_MS = 1000;

type Timer = ReturnType<typeof setTimeout>;

interface SessionPacingOptions {
  /** Returns false when the message couldn't be sent (socket not open) */
  send: (msg: ClientMessage) => boolean;
  log: (kind: SystemEntryKind, content: string) => void;
  /** True when the floor is the user's: agent listening and its audio fully played out */
  isAwaitingUser: () => boolean;
  onTick: (elapsedSeconds: number) => void;
  /** The agent never started answering the user's turn */
  onThinkingStalled: () => void;
  onTimeUp: () => void;
}

// Wall clock, not tick count — background tabs throttle intervals
const secondsSince = (startTime: number) => Math.floor((Date.now() - startTime) / 1000);

/**
 * Keeps a session moving: nudges a silent user, tells the agent to wrap up
 * near the time limit, and reports when time is up.
 */
export function useSessionPacing(options: SessionPacingOptions) {
  // Timers outlive renders; they must always see the latest callbacks
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });

  // Every timer callback checks this so nothing fires after stop()
  const activeRef = useRef(false);
  const startTimeRef = useRef(0);
  const durationRef = useRef<number | null>(null);
  // Counts nudges the agent actually spoke, not ones Deepgram may still refuse
  const nudgesSpokenRef = useRef(0);
  const wrapUpSentRef = useRef(false);
  // "pending": the limit passed and we're waiting for the agent to finish its turn
  const timeUpRef = useRef<"pending" | "ended" | null>(null);
  const silenceTimerRef = useRef<Timer | null>(null);
  const stallTimerRef = useRef<Timer | null>(null);
  const graceTimerRef = useRef<Timer | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearTurnTimers = useCallback(() => {
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
    silenceTimerRef.current = null;
    stallTimerRef.current = null;
  }, []);

  const clearGraceTimer = useCallback(() => {
    if (graceTimerRef.current) clearTimeout(graceTimerRef.current);
    graceTimerRef.current = null;
  }, []);

  const endForTimeUp = useCallback(() => {
    clearGraceTimer();
    if (!activeRef.current || timeUpRef.current === "ended") return;
    timeUpRef.current = "ended";
    optionsRef.current.onTimeUp();
  }, [clearGraceTimer]);

  const armSilenceTimer = useCallback(() => {
    clearTurnTimers();
    if (!activeRef.current) return;
    silenceTimerRef.current = setTimeout(() => {
      silenceTimerRef.current = null;
      const opts = optionsRef.current;
      if (!activeRef.current || !opts.isAwaitingUser()) return;
      const content = nudgeContent(nudgesSpokenRef.current);
      // Logged and counted by onNudgeSpoken once Deepgram echoes it back
      if (content) opts.send({ type: "InjectAgentMessage", message: content });
    }, SILENCE_TIMEOUT_MS);
  }, [clearTurnTimers]);

  // Agent finished (or gave up) and the user is expected to answer
  const onAgentDone = useCallback(() => {
    if (timeUpRef.current === "pending") endForTimeUp();
    else armSilenceTimer();
  }, [endForTimeUp, armSilenceTimer]);

  const checkTime = useCallback(() => {
    const opts = optionsRef.current;
    const elapsed = secondsSince(startTimeRef.current);
    opts.onTick(elapsed);

    const duration = durationRef.current;
    if (!duration) return;

    if (!wrapUpSentRef.current && elapsed >= wrapUpAtSeconds(duration)) {
      const content = wrapUpInstruction(elapsed, duration);
      // UpdatePrompt steers the LLM silently; InjectAgentMessage would speak it aloud
      if (opts.send({ type: "UpdatePrompt", prompt: content })) {
        wrapUpSentRef.current = true;
        opts.log("wrap-up", content);
      }
    }

    if (timeUpRef.current === null && elapsed >= duration * 60) {
      if (opts.isAwaitingUser()) {
        endForTimeUp();
      } else {
        // onAgentDone ends it once the agent's turn is over
        timeUpRef.current = "pending";
        graceTimerRef.current = setTimeout(endForTimeUp, TIME_UP_GRACE_MS);
      }
    }
  }, [endForTimeUp]);

  const stop = useCallback(() => {
    activeRef.current = false;
    clearTurnTimers();
    clearGraceTimer();
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, [clearTurnTimers, clearGraceTimer]);

  const start = useCallback(
    (startTime: number, durationMinutes: number | null) => {
      stop();
      activeRef.current = true;
      startTimeRef.current = startTime;
      durationRef.current = durationMinutes;
      nudgesSpokenRef.current = 0;
      wrapUpSentRef.current = false;
      timeUpRef.current = null;
      tickRef.current = setInterval(checkTime, TICK_MS);
      // The greeting may already have finished before the session went live,
      // in which case no onAgentDone will come to arm it
      armSilenceTimer();
    },
    [stop, checkTime, armSilenceTimer],
  );

  const setDuration = useCallback(
    (durationMinutes: number | null) => {
      durationRef.current = durationMinutes;
      if (timeUpRef.current === "pending") {
        // Extended while waiting out the agent's last turn: keep going instead
        clearGraceTimer();
        timeUpRef.current = null;
      }
      if (timeUpRef.current === "ended") return;
      if (!activeRef.current) return;

      // Re-arm wrap-up only if the new threshold is still ahead of us
      const elapsed = secondsSince(startTimeRef.current);
      if (durationMinutes && elapsed >= wrapUpAtSeconds(durationMinutes)) return;
      if (wrapUpSentRef.current) {
        // The wrap-up instruction lives in the prompt now — retract it
        const content =
          "Time update: the session was extended. Ignore the earlier time check and continue the conversation normally. Do not mention this instruction.";
        const opts = optionsRef.current;
        if (opts.send({ type: "UpdatePrompt", prompt: content }))
          opts.log("wrap-up-cancelled", content);
      }
      wrapUpSentRef.current = false;
    },
    [clearGraceTimer],
  );

  // Deepgram echoed an injected nudge, so the agent is actually saying it
  const onNudgeSpoken = useCallback((content: string) => {
    optionsRef.current.log("silence-nudge", content);
    nudgesSpokenRef.current++;
  }, []);

  // The user is engaged again, so nudges start over from the gentle one
  const onUserSpeaking = useCallback(() => {
    nudgesSpokenRef.current = 0;
    clearTurnTimers();
  }, [clearTurnTimers]);

  // No nudging while the agent is thinking; if it never answers, hand the floor back
  const onUserTurnEnd = useCallback(() => {
    clearTurnTimers();
    if (!activeRef.current) return;
    stallTimerRef.current = setTimeout(() => {
      stallTimerRef.current = null;
      if (!activeRef.current) return;
      optionsRef.current.onThinkingStalled();
      onAgentDone();
    }, THINKING_STALL_MS);
  }, [clearTurnTimers, onAgentDone]);

  useEffect(() => stop, [stop]);

  return useMemo(
    () => ({
      start,
      stop,
      setDuration,
      onNudgeSpoken,
      onUserSpeaking,
      onUserTurnEnd,
      onAgentSpeaking: clearTurnTimers,
      onAgentDone,
    }),
    [
      start,
      stop,
      setDuration,
      onNudgeSpoken,
      onUserSpeaking,
      onUserTurnEnd,
      clearTurnTimers,
      onAgentDone,
    ],
  );
}
