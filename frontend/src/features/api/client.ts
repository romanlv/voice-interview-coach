import type { EndReason, HistoryMessage, Mode, SessionParams, SessionSummary } from "./types";

// Slightly above the backend's own limits: prompt = up to 60s waiting on a profile update + 90s
// agent run; session end = 120s summary run
const PROMPT_TIMEOUT_MS = 180_000;
const SESSION_END_TIMEOUT_MS = 180_000;
const TOKEN_TIMEOUT_MS = 15_000;
const CATALOG_TIMEOUT_MS = 10_000;
const FILE_TIMEOUT_MS = 15_000;

export interface PromptRequest extends SessionParams {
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
  positionDescription: string;
  mode: Mode;
}): SessionParams => ({
  candidate: config.candidate,
  interviewer: config.interviewer,
  position: config.position || undefined,
  positionDescription: config.positionDescription || undefined,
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

const sendJson = <T>(
  method: "POST" | "PUT",
  url: string,
  body: unknown,
  timeoutMs: number,
  action: string,
) =>
  requestJson<T>(
    url,
    {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    timeoutMs,
    action,
  );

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
  return sendJson("POST", "api/session/end", req, SESSION_END_TIMEOUT_MS, "Saving the session");
}

/** Files the user writes, by the same paths as in data/ */
export type FileKind = "resume" | "position";

const fileUrl = (kind: FileKind, name: string) =>
  kind === "resume"
    ? `api/files/candidates/${encodeURIComponent(name)}/resume.md`
    : `api/files/positions/${encodeURIComponent(name)}.md`;

export async function fetchFile(kind: FileKind, name: string): Promise<string> {
  const { content } = await requestJson<{ content: string }>(
    fileUrl(kind, name),
    {},
    FILE_TIMEOUT_MS,
    "Opening the file",
  );
  return content;
}

/** `create` fails if the name is taken; otherwise the file is replaced. */
export async function saveFile(
  kind: FileKind,
  name: string,
  content: string,
  { create }: { create: boolean },
): Promise<void> {
  const method = create ? "POST" : "PUT";
  await sendJson(method, fileUrl(kind, name), { content }, FILE_TIMEOUT_MS, "Saving");
}

export const fetchSampleResume = () =>
  requestJson<{ name: string; content: string }>(
    "api/sample-resume",
    {},
    FILE_TIMEOUT_MS,
    "Loading the sample",
  );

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
