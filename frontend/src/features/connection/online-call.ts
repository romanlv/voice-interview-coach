import type { CallAction, CallEvent } from "../../../../shared/call.ts";
import { fetchCallState, startSession } from "../api/space.ts";
import type { CallConnection, OpenCall } from "./connection.ts";
import { openSocket } from "./socket.ts";

const CONNECT_TIMEOUT_MS = 20_000;
// Ended comes once the transcript is saved, which doesn't wait for the score
const END_TIMEOUT_MS = 20_000;
// After a lost connection the server may take 30 seconds to notice
const LOOKUP_TIMEOUT_MS = 60_000;
const LOOKUP_INTERVAL_MS = 2_000;
// The server ignores a voice change that comes sooner after the last one
const VOICE_INTERVAL_MS = 3_200;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** After a lost connection the server ends and saves the call by itself. */
async function findSaved(id: string): Promise<string | null> {
  const deadline = Date.now() + LOOKUP_TIMEOUT_MS;
  for (;;) {
    const { state, session } = await fetchCallState(id);
    if (state !== "running") return session;
    if (Date.now() > deadline) {
      throw new Error("The server is still saving this call. Look for it in your sessions later.");
    }
    await sleep(LOOKUP_INTERVAL_MS);
  }
}

/** A call through the private space, which keeps the time, picks the nudges and saves the call. */
export const openOnlineCall: OpenCall = async (config, handlers, signal) => {
  const { id } = await startSession({
    interviewer: config.interviewer,
    position: config.position || undefined,
    mode: config.mode,
    durationMinutes: config.durationMinutes,
    voice: config.ttsVoice,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
  if (signal.aborted) throw new Error("The connection closed while starting the interview.");

  // Set as soon as the server has said how the call ended
  let ended: { session: string | null } | null = null;
  let finishing = false;
  let onReady: (durationMinutes: number | null) => void;
  let onFailed: (error: Error) => void;
  let onEnded: () => void;
  const ready = new Promise<number | null>((resolve, reject) => {
    onReady = resolve;
    onFailed = reject;
  });
  const over = new Promise<void>((resolve) => {
    onEnded = resolve;
  });

  // Has a signal of its own, because finish() still needs the socket after the page let go of it
  const open = new AbortController();
  const onAbort = () => {
    if (!finishing) open.abort();
  };
  signal.addEventListener("abort", onAbort);

  const socket = openSocket<CallEvent>({
    url: `${location.origin.replace(/^http/, "ws")}/api/session/call?id=${encodeURIComponent(id)}`,
    signal: open.signal,
    timeoutMs: CONNECT_TIMEOUT_MS,
    handlers: {
      onAudio: (chunk) => !finishing && handlers.onAudio(chunk),
      onUpdate: handlers.onUpdate,
      onLost: (detail) => {
        onFailed(new Error("The voice service closed the connection."));
        onEnded();
        if (!finishing) handlers.onLost(detail);
      },
    },
    onMessage: (event) => {
      switch (event.type) {
        case "Ready":
          onReady(event.durationMinutes);
          break;
        case "Failed":
          onFailed(new Error(event.error));
          break;
        case "Ended":
          ended = { session: event.session };
          onFailed(new Error("The call ended before it started."));
          socket.close();
          onEnded();
          if (!finishing) handlers.onUpdate(event);
          break;
        default:
          if (!finishing) handlers.onUpdate(event);
      }
    },
  });
  // Both can fail for the same reason; the first one is reported
  ready.catch(() => {});
  await socket.opened;
  const durationMinutes = await Promise.race([
    ready,
    sleep(CONNECT_TIMEOUT_MS).then(() => {
      throw new Error("Timed out connecting to the voice service.");
    }),
  ]);

  const send = (action: CallAction) => socket.send(action);
  let lastVoiceChange = 0;
  let voiceTimer: ReturnType<typeof setTimeout> | undefined;
  const changeVoice = (voice: string) => {
    // Of several quick choices, the last one counts
    clearTimeout(voiceTimer);
    const wait = lastVoiceChange + VOICE_INTERVAL_MS - Date.now();
    voiceTimer = setTimeout(
      () => {
        lastVoiceChange = Date.now();
        send({ type: "ChangeVoice", voice });
      },
      Math.max(0, wait),
    );
  };
  return {
    durationMinutes,
    voiceLockedAt: null,
    timedByServer: true,
    sendAudio: socket.sendAudio,
    nudge: () => send({ type: "Nudge" }),
    changeVoice,
    // The server does this by itself
    instruct: () => false,
    finish: async () => {
      finishing = true;
      if (!ended && send({ type: "End" })) await Promise.race([over, sleep(END_TIMEOUT_MS)]);
      socket.close();
      return ended ? ended.session : findSaved(id);
    },
  } satisfies CallConnection;
};
