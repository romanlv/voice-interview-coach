import { buildAgentSettings } from "../../../../shared/agent-settings.ts";
import { nudgeContent } from "../../../../shared/pacing.ts";
import { formatEntryContent, type TranscriptEntry } from "../../hooks/types";
import * as api from "../api/client";
import type { HistoryMessage } from "../api/types";
import type { CallConnection, CallHandlers, OpenCall } from "./connection.ts";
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
} from "./protocol";
import { openSocket } from "./socket.ts";

const AGENT_URL = "wss://agent.deepgram.com/v1/agent/converse";
const CONNECT_TIMEOUT_MS = 15_000;
// Changing the voice needs a token that is still valid when Deepgram gets the request
const TOKEN_MARGIN_MS = 5_000;

/** The backend's history format */
const toHistory = (transcript: TranscriptEntry[]): HistoryMessage[] =>
  transcript.map((e) => ({ role: e.role, content: formatEntryContent(e) }));

/** Deepgram Error/Warning payloads have used both `description` and `message` */
const describeAgentNotice = (data: AgentEvent) =>
  `${data.description || data.message || "(no description)"}${data.code ? ` (${data.code})` : ""}`;

/** Turns Deepgram's events into call updates */
function createTranslator({ onUpdate }: CallHandlers) {
  // Injected messages are reported as nudges; skip their assistant echo
  let pendingEchoes: string[] = [];

  // Deepgram refuses an injection either as InjectionRefused or as a Warning.
  // Nothing pending means this one was already handled (or the user's turn
  // cleared it), so a refusal reported twice is only acted on once.
  const onRefused = (detail: string) => {
    if (pendingEchoes.length === 0) return;
    // The refused message will never be echoed
    pendingEchoes.shift();
    onUpdate({ type: "SystemLine", kind: "injection-refused", content: detail });
  };

  const translate = (data: AgentEvent) => {
    switch (data.type) {
      case EVT_CONVERSATION_TEXT: {
        const role = data.role === "assistant" ? "assistant" : "user";
        const content = data.content ?? "";
        const echo = role === "assistant" ? pendingEchoes.indexOf(content) : -1;
        if (echo !== -1) {
          pendingEchoes.splice(echo, 1);
          // Only now is the nudge known to be spoken
          onUpdate({ type: "SystemLine", kind: "silence-nudge", content });
          break;
        }
        // Echoes arrive right after injection — anything still pending won't match
        if (role === "user") pendingEchoes = [];
        onUpdate({ type: "ConversationText", role, content });
        break;
      }
      case EVT_USER_STARTED_SPEAKING:
      case EVT_AGENT_THINKING:
      case EVT_AGENT_STARTED_SPEAKING:
      case EVT_AGENT_AUDIO_DONE:
        onUpdate({ type: data.type });
        break;
      case EVT_INJECTION_REFUSED:
        onRefused(data.message || "(no message)");
        break;
      case EVT_WARNING:
        console.warn("Deepgram warning:", data);
        if (data.code?.startsWith(WARN_INJECTION_REFUSED_PREFIX)) {
          onRefused(describeAgentNotice(data));
        } else {
          onUpdate({ type: "SystemLine", kind: "warning", content: describeAgentNotice(data) });
        }
        break;
      case EVT_ERROR:
        console.error("Deepgram error:", data);
        onUpdate({ type: "SystemLine", kind: "error", content: describeAgentNotice(data) });
        break;
    }
  };
  return { translate, expectEcho: (message: string) => void pendingEchoes.push(message) };
}

/** A call straight to Deepgram. The page keeps the time and sends the transcript to be saved. */
export const openLocalCall: OpenCall = async (config, handlers, signal) => {
  const assertCurrent = () => {
    if (signal.aborted) throw new Error("The connection closed while starting the interview.");
  };
  // Check voice access before the slow, paid prompt. This token isn't kept:
  // it could expire while the prompt is being written.
  await api.fetchDeepgramToken();
  assertCurrent();

  const { prompt, greeting } = await api.fetchPrompt({
    ...api.toSessionParams(config),
    durationMinutes: config.durationMinutes || undefined,
  });

  const requestedAt = Date.now();
  const { token, expiresInSeconds } = await api.fetchDeepgramToken();
  assertCurrent();

  const { translate, expectEcho } = createTranslator(handlers);
  const socket = openSocket<AgentEvent>({
    url: AGENT_URL,
    protocols: ["bearer", token],
    signal,
    timeoutMs: CONNECT_TIMEOUT_MS,
    handlers,
    onOpen: (sendFirst) =>
      sendFirst(buildAgentSettings({ prompt, greeting, voice: config.ttsVoice })),
    onMessage: translate,
  });
  await socket.opened;
  assertCurrent();

  const send = (message: ClientMessage) => {
    console.log(message);
    return socket.send(message);
  };
  return {
    durationMinutes: config.durationMinutes,
    voiceLockedAt: requestedAt + expiresInSeconds * 1000 - TOKEN_MARGIN_MS,
    timedByServer: false,
    sendAudio: socket.sendAudio,
    nudge: (spoken) => {
      const message = nudgeContent(spoken);
      if (message && send({ type: "InjectAgentMessage", message })) expectEcho(message);
    },
    changeVoice: (voice) => {
      const { speak } = buildAgentSettings({ prompt: "", greeting: "", voice }).agent;
      if (send({ type: "UpdateSpeak", speak })) handlers.onUpdate({ type: "VoiceChanged", voice });
    },
    // UpdatePrompt steers the LLM silently; InjectAgentMessage would speak it aloud
    instruct: (text) => send({ type: "UpdatePrompt", prompt: text }),
    finish: async (call) => {
      socket.close();
      if (call.transcript.length === 0) return null;
      await api.endSession({
        ...api.toSessionParams(call.config),
        startTime: call.startTime,
        endReason: call.endReason,
        durationMinutes: call.durationMinutes || undefined,
        history: toHistory(call.transcript),
      });
      return null;
    },
  } satisfies CallConnection;
};
