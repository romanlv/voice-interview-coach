import type { EndReason, HistoryMessage, Mode, SessionParams, SessionSummary } from "./types";

// Slightly above the backend's own limits: prompt = up to 60s waiting on a profile update + 90s
// agent run; session end = 120s summary run
const PROMPT_TIMEOUT_MS = 180_000;
const SESSION_END_TIMEOUT_MS = 180_000;
const TOKEN_TIMEOUT_MS = 15_000;
const CATALOG_TIMEOUT_MS = 10_000;

export interface PromptRequest extends SessionParams {
  positionDescription?: string;
  durationMinutes?: number;
}

export interface PromptResponse {
  prompt: string;
  greeting: string;
}

export interface SessionEndRequest extends SessionParams {
  startTime: number;
  endReason: EndReason;
  durationMinutes?: number;
  history: HistoryMessage[];
}

/** Setup form values → request fields; the form uses "" for an unset position */
export const toSessionParams = (config: {
  candidate: string;
  interviewer: string;
  position: string;
  mode: Mode;
}): SessionParams => ({
  candidate: config.candidate,
  interviewer: config.interviewer,
  position: config.position || undefined,
  mode: config.mode,
});

/** fetch + JSON with a timeout; every failure becomes an Error whose message can be shown as-is. */
async function requestJson<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  action: string,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new Error(`${action} timed out. Please try again.`, { cause: err });
    }
    throw new Error(`${action} failed: couldn't reach the server.`, { cause: err });
  }
  if (!res.ok) {
    // The backend reports failures as { error }
    const detail: unknown = await res
      .json()
      .then((body) => body?.error)
      .catch(() => undefined);
    throw new Error(
      `${action} failed: ${typeof detail === "string" ? detail : `server error ${res.status}`}.`,
    );
  }
  return res.json();
}

const postJson = <T>(url: string, body: unknown, timeoutMs: number, action: string) =>
  requestJson<T>(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    timeoutMs,
    action,
  );

export async function fetchPrompt(req: PromptRequest): Promise<PromptResponse> {
  const action = "Preparing the interview";
  const data = await postJson<Partial<PromptResponse>>(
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

export async function fetchDeepgramToken(): Promise<string> {
  const action = "Connecting to the voice service";
  const data = await requestJson<{ access_token?: unknown }>(
    "api/deepgram-token",
    {},
    TOKEN_TIMEOUT_MS,
    action,
  );
  if (typeof data.access_token !== "string") {
    throw new Error(`${action} failed: unexpected server response.`);
  }
  return data.access_token;
}

/** Saves the transcript and returns its analysis; null when the transcript saved but analysis failed. */
export function endSession(req: SessionEndRequest): Promise<SessionSummary | null> {
  return postJson("api/session/end", req, SESSION_END_TIMEOUT_MS, "Saving the session");
}

export interface Catalog {
  candidates: string[];
  interviewers: string[];
  positions: string[];
}

export async function fetchCatalog(): Promise<Catalog> {
  const get = (name: keyof Catalog) =>
    requestJson<string[]>(`api/${name}`, {}, CATALOG_TIMEOUT_MS, `Loading ${name}`);
  const [candidates, interviewers, positions] = await Promise.all([
    get("candidates"),
    get("interviewers"),
    get("positions"),
  ]);
  return { candidates, interviewers, positions };
}
