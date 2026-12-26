import { requestJson, sendJson } from "./request.ts";
import type {
  Mode,
  PromptRequest,
  SessionEndRequest,
  SessionParams,
  SessionSummary,
} from "./types";

// Slightly above the backend's own limits: prompt = up to 60s waiting on a profile update + 150s
// agent run; session end = 120s summary run
const PROMPT_TIMEOUT_MS = 240_000;
const SESSION_END_TIMEOUT_MS = 180_000;
const TOKEN_TIMEOUT_MS = 15_000;
const FILE_TIMEOUT_MS = 15_000;

export interface PromptResponse {
  prompt: string;
  greeting: string;
}

/** Setup form values → request fields; the form uses "" for an unset position */
export const toSessionParams = (config: {
  candidate: string;
  interviewer: string;
  position: string;
  positionDescription: string;
  mode: Mode;
}): SessionParams => ({
  candidate: config.candidate,
  interviewer: config.interviewer,
  position: config.position || undefined,
  positionDescription: config.positionDescription || undefined,
  mode: config.mode,
});

export async function fetchPrompt(req: PromptRequest): Promise<PromptResponse> {
  const action = "Preparing the interview";
  const data = await sendJson<Partial<PromptResponse>>(
    "POST",
    "api/prompt",
    req,
    PROMPT_TIMEOUT_MS,
    action,
  );
  if (typeof data.prompt !== "string" || typeof data.greeting !== "string") {
    throw new Error(`${action} failed: unexpected server response.`);
  }
  return { prompt: data.prompt, greeting: data.greeting };
}

// What Deepgram uses when the server doesn't say
const DEFAULT_TOKEN_SECONDS = 30;

export interface VoiceToken {
  token: string;
  expiresInSeconds: number;
}

export async function fetchDeepgramToken(): Promise<VoiceToken> {
  const action = "Connecting to the voice service";
  const data = await requestJson<{ access_token?: unknown; expires_in?: unknown }>(
    "api/deepgram-token",
    {},
    TOKEN_TIMEOUT_MS,
    action,
  );
  if (typeof data.access_token !== "string") {
    throw new Error(`${action} failed: unexpected server response.`);
  }
  return {
    token: data.access_token,
    expiresInSeconds: typeof data.expires_in === "number" ? data.expires_in : DEFAULT_TOKEN_SECONDS,
  };
}

/** Saves the transcript and returns its analysis; null when the transcript saved but analysis failed. */
export function endSession(req: SessionEndRequest): Promise<SessionSummary | null> {
  return sendJson("POST", "api/session/end", req, SESSION_END_TIMEOUT_MS, "Saving the session");
}

export const fetchSampleResume = () =>
  requestJson<{ name: string; content: string }>(
    "api/sample-resume",
    {},
    FILE_TIMEOUT_MS,
    "Loading the sample",
  );
