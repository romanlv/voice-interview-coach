import { buildAgentSettings } from "../../shared/agent-settings.ts";
import type { CallAction, CallEvent, SystemLineKind } from "../../shared/call.ts";
import { nudgeContent, wrapUpAtSeconds, wrapUpInstruction } from "../../shared/pacing.ts";
import type { EndReason } from "../../shared/session-params.ts";
import type { ErrorCode } from "../../shared/space.ts";
import { findVoice } from "../../shared/voices.ts";

const DEEPGRAM_URL = "https://agent.deepgram.com/v1/agent/converse";
const CONNECT_TIMEOUT_MS = 15_000;
const TICK_MS = 1_000;
export const SAVE_EVERY_SECONDS = 15;
/** Without audio or a KeepAlive from the browser for this long, the call counts as lost */
const LOST_AFTER_SECONDS = 30;
/** At time-up the interviewer may be mid-sentence */
const TIME_UP_GRACE_SECONDS = 20;
/** The page nudges after 15 seconds of silence */
const NUDGE_EVERY_SECONDS = 10;
/** Deepgram hangs up after about 10 seconds without a message */
const KEEP_ALIVE_AFTER_SECONDS = 5;
// 80 ms of 16 kHz audio is 2,560 bytes; anything much larger isn't our page
const MAX_AUDIO_BYTES = 16_384;
const MAX_ACTION_CHARS = 200;
/** 16 kHz, 16 bits */
const AUDIO_BYTES_PER_SECOND = 32_000;
/** How far audio may run ahead of real time, for example after a slow connection caught up */
const AUDIO_BURST_SECONDS = 10;
const CHANGE_VOICE_EVERY_SECONDS = 3;

/** The voice service didn't answer or refused us */
export class VoiceError extends Error {
  constructor(readonly code: Extract<ErrorCode, "voice_down" | "no_credit">) {
    super(code);
  }
}

/** Connects to Deepgram with the real key, which stays on the server. */
export async function openVoice(apiKey: string): Promise<WebSocket> {
  let res: Response;
  // The signal would also close the open WebSocket, so the timer must not outlive connecting
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), CONNECT_TIMEOUT_MS);
  try {
    res = await fetch(DEEPGRAM_URL, {
      headers: { Upgrade: "websocket", Authorization: `Token ${apiKey}` },
      signal: abort.signal,
    });
  } catch {
    console.error("Voice service: no connection");
    throw new VoiceError("voice_down");
  } finally {
    clearTimeout(timer);
  }
  if (!res.webSocket) {
    console.error(`Voice service: refused the connection (${res.status})`);
    throw new VoiceError(res.status === 402 ? "no_credit" : "voice_down");
  }
  return res.webSocket;
}

export interface CallOptions {
  prompt: string;
  greeting: string;
  voice: string;
  limitMinutes: number | null;
}

/** Where the call keeps its records */
export interface CallRecorder {
  /** The time starts; false if the session is gone */
  begin(): boolean;
  addLine(role: "user" | "assistant" | "system", text: string): void;
  /** Called about every 15 seconds and at the end, with the seconds since the last time */
  addSeconds(seconds: number): void;
  /** Returns the saved session's name */
  end(reason: EndReason): string | null;
  /** The call never started */
  failed(byVisitor: boolean): void;
}

type AgentEvent = { type?: unknown; role?: unknown; content?: unknown; code?: unknown };

const parse = (text: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** Deepgram's descriptions can quote our settings, so only a plain code is ever passed on. */
const codeOf = ({ code }: AgentEvent) =>
  typeof code === "string" && /^[A-Z_]{1,60}$/.test(code) ? ` (${code})` : "";

/** One call: passes audio both ways, and decides everything else itself. */
export class VoiceCall {
  readonly #agent: WebSocket;
  readonly #browser: WebSocket;
  readonly #options: CallOptions;
  readonly #recorder: CallRecorder;
  readonly #timer: ReturnType<typeof setInterval>;
  #state: "opening" | "live" | "over" = "opening";
  #startedAt = Date.now();
  #savedAt = 0;
  #lastHeard = Date.now();
  #lastToAgent = Date.now();
  #lastNudge = 0;
  /** Asked for, but not yet spoken or refused */
  #pendingNudge: string | null = null;
  #nudgesSpoken = 0;
  #wrapUpSent = false;
  #timeUpSent = false;
  #nextVoice: string | null = null;
  #lastVoiceChange = 0;
  #audioBytes = 0;

  constructor(agent: WebSocket, browser: WebSocket, options: CallOptions, recorder: CallRecorder) {
    this.#agent = agent;
    this.#browser = browser;
    this.#options = options;
    this.#recorder = recorder;
    for (const ws of [agent, browser]) {
      // The default is Blob, which can only be read asynchronously and could reorder audio
      ws.binaryType = "arraybuffer";
    }
    agent.addEventListener("message", ({ data }) => this.#fromAgent(data));
    browser.addEventListener("message", ({ data }) => this.#fromBrowser(data));
    for (const type of ["close", "error"] as const) {
      agent.addEventListener(type, () => this.#lost("The voice service closed the connection"));
      browser.addEventListener(type, () =>
        this.#lost("The page closed or lost its connection", true),
      );
    }
    agent.accept();
    browser.accept();
    const { prompt, greeting, voice } = options;
    this.#toAgent({ ...buildAgentSettings({ prompt, greeting, voice }), mip_opt_out: true });
    this.#timer = setInterval(() => this.#tick(), TICK_MS);
  }

  /** Stops at once and saves nothing but the time, because the visitor deleted their data. */
  cancel(): void {
    if (this.#state === "live") this.#saveSeconds();
    this.#close();
  }

  // --- From Deepgram ---

  #fromAgent(data: string | ArrayBuffer): void {
    if (this.#state === "over") return;
    if (typeof data !== "string") {
      if (this.#state === "live") this.#browser.send(data);
      return;
    }
    const event: AgentEvent = parse(data);
    if (this.#state === "opening") {
      if (event.type === "SettingsApplied") this.#begin();
      else if (event.type === "Error") this.#fail("voice_down", codeOf(event));
      return;
    }
    // Whatever isn't listed here stays on the server: other events can contain the prompt
    switch (event.type) {
      case "ConversationText":
        return this.#spoken(event.role === "assistant" ? "assistant" : "user", event.content);
      case "UserStartedSpeaking":
        this.#nudgesSpoken = 0;
        return this.#toBrowser({ type: event.type });
      case "AgentThinking":
      case "AgentStartedSpeaking":
      case "AgentAudioDone":
        return this.#toBrowser({ type: event.type });
      case "SpeakUpdated":
        if (this.#nextVoice) this.#toBrowser({ type: "VoiceChanged", voice: this.#nextVoice });
        this.#nextVoice = null;
        return;
      case "InjectionRefused":
        return this.#nudgeRefused();
      case "Warning":
        // Deepgram refuses a nudge in either way
        if (String(event.code).startsWith("INJECT_AGENT_MESSAGE_DURING"))
          return this.#nudgeRefused();
        return this.#systemLine("warning", `The voice service sent a warning${codeOf(event)}`);
      case "Error":
        console.error(`Voice service: error${codeOf(event)}`);
        return this.#systemLine("error", `The voice service reported an error${codeOf(event)}`);
    }
  }

  #spoken(role: "user" | "assistant", content: unknown): void {
    if (typeof content !== "string" || !content) return;
    if (role === "assistant" && content === this.#pendingNudge) {
      // Only now is the nudge known to be spoken
      this.#pendingNudge = null;
      this.#nudgesSpoken++;
      return this.#systemLine("silence-nudge", content);
    }
    if (role === "user") this.#pendingNudge = null;
    this.#recorder.addLine(role, content);
    this.#toBrowser({ type: "ConversationText", role, content });
  }

  #nudgeRefused(): void {
    if (this.#pendingNudge === null) return;
    this.#pendingNudge = null;
    this.#systemLine("injection-refused", "Someone was speaking, so the nudge was skipped");
  }

  // --- From the browser ---

  #fromBrowser(data: string | ArrayBuffer): void {
    if (this.#state === "over") return;
    this.#lastHeard = Date.now();
    if (this.#state !== "live") return;
    if (typeof data !== "string") {
      const allowed = (this.#elapsedSeconds() + AUDIO_BURST_SECONDS) * AUDIO_BYTES_PER_SECOND;
      if (data.byteLength > MAX_AUDIO_BYTES || this.#audioBytes + data.byteLength > allowed) return;
      this.#audioBytes += data.byteLength;
      this.#agent.send(data);
      this.#lastToAgent = Date.now();
      return;
    }
    if (data.length > MAX_ACTION_CHARS) return;
    const action = parse(data) as Partial<CallAction> & { voice?: unknown };
    if (action.type === "Nudge") this.#nudge();
    else if (action.type === "ChangeVoice") this.#changeVoice(findVoice(action.voice));
    else if (action.type === "End") this.#end(this.#isTimeUp() ? "time" : "user");
  }

  #nudge(): void {
    const message = nudgeContent(this.#nudgesSpoken);
    const waited = (Date.now() - this.#lastNudge) / 1000;
    if (!message || this.#pendingNudge !== null || waited < NUDGE_EVERY_SECONDS) return;
    this.#lastNudge = Date.now();
    this.#pendingNudge = message;
    this.#toAgent({ type: "InjectAgentMessage", message });
  }

  #changeVoice(voice: string | null): void {
    const waited = (Date.now() - this.#lastVoiceChange) / 1000;
    if (!voice || waited < CHANGE_VOICE_EVERY_SECONDS) return;
    this.#lastVoiceChange = Date.now();
    this.#nextVoice = voice;
    const { speak } = buildAgentSettings({ prompt: "", greeting: "", voice }).agent;
    this.#toAgent({ type: "UpdateSpeak", speak });
  }

  // --- Time ---

  #begin(): void {
    if (!this.#recorder.begin()) return this.#fail("session_over");
    this.#state = "live";
    this.#startedAt = this.#savedAt = this.#lastHeard = Date.now();
    this.#toBrowser({ type: "Ready", durationMinutes: this.#options.limitMinutes });
  }

  #elapsedSeconds = () => (Date.now() - this.#startedAt) / 1000;

  #isTimeUp(): boolean {
    const { limitMinutes } = this.#options;
    return limitMinutes !== null && this.#elapsedSeconds() >= limitMinutes * 60;
  }

  #tick(): void {
    if (this.#state === "opening") {
      if (Date.now() - this.#startedAt > CONNECT_TIMEOUT_MS) this.#fail("voice_down", " (timeout)");
      return;
    }
    const now = Date.now();
    if (now - this.#lastHeard > LOST_AFTER_SECONDS * 1000) {
      return this.#lost("Nothing was heard from the page");
    }
    if (now - this.#lastToAgent > KEEP_ALIVE_AFTER_SECONDS * 1000) {
      this.#toAgent({ type: "KeepAlive" });
    }
    if (now - this.#savedAt >= SAVE_EVERY_SECONDS * 1000) this.#saveSeconds();

    const { limitMinutes } = this.#options;
    if (limitMinutes === null) return;
    const elapsed = this.#elapsedSeconds();
    if (elapsed >= limitMinutes * 60 + TIME_UP_GRACE_SECONDS) return this.#end("time");
    if (this.#isTimeUp() && !this.#timeUpSent) {
      this.#timeUpSent = true;
      this.#toBrowser({ type: "TimeUp" });
    } else if (!this.#wrapUpSent && elapsed >= wrapUpAtSeconds(limitMinutes)) {
      this.#wrapUpSent = true;
      const prompt = wrapUpInstruction(Math.floor(elapsed), limitMinutes);
      // Added to the prompt, never spoken
      this.#toAgent({ type: "UpdatePrompt", prompt });
      this.#systemLine("wrap-up", prompt);
    }
  }

  #saveSeconds(): void {
    const now = Date.now();
    this.#recorder.addSeconds((now - this.#savedAt) / 1000);
    this.#savedAt = now;
  }

  // --- Ending ---

  #fail(code: ErrorCode, detail = ""): void {
    if (code === "voice_down") console.error(`Voice service: the call didn't start${detail}`);
    this.#recorder.failed(false);
    this.#toBrowser(failedEvent(code));
    this.#close();
  }

  #lost(reason: string, byVisitor = false): void {
    if (this.#state === "over") return;
    if (this.#state === "opening") {
      if (!byVisitor) return this.#fail("voice_down", " (closed)");
      this.#recorder.failed(true);
      return this.#close();
    }
    this.#systemLine("connection-lost", reason);
    this.#end("dropped");
  }

  #end(reason: EndReason): void {
    this.#saveSeconds();
    const session = this.#recorder.end(reason);
    this.#toBrowser({ type: "Ended", reason, session });
    this.#close();
  }

  #close(): void {
    this.#state = "over";
    clearInterval(this.#timer);
    for (const ws of [this.#agent, this.#browser]) {
      try {
        ws.close(1000);
      } catch {
        // Already closed
      }
    }
  }

  // --- Sending ---

  #systemLine(kind: SystemLineKind, content: string): void {
    this.#recorder.addLine("system", `[${kind}] ${content}`);
    this.#toBrowser({ type: "SystemLine", kind, content });
  }

  #toAgent(message: object): void {
    this.#agent.send(JSON.stringify(message));
    this.#lastToAgent = Date.now();
  }

  #toBrowser(event: CallEvent): void {
    try {
      this.#browser.send(JSON.stringify(event));
    } catch {
      // The browser is gone; the transcript is saved without it
    }
  }
}

const FAILED_TEXT: Partial<Record<ErrorCode, string>> = {
  session_over: "This interview was already used or replaced. Please start a new one",
  no_credit: "The demo has used up its credit",
  no_minutes: "All minutes of this space are used up",
  voice_down: "The voice service isn't answering right now. Please try again later",
};

export const failedEvent = (code: ErrorCode): Extract<CallEvent, { type: "Failed" }> => ({
  type: "Failed",
  code,
  error: FAILED_TEXT[code] ?? "The call couldn't start",
});
