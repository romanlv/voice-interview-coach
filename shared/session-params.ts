export const MODES = ["practice", "interview"] as const;
export type Mode = (typeof MODES)[number];

export const END_REASONS = ["user", "time", "dropped"] as const;
export type EndReason = (typeof END_REASONS)[number];

export interface SessionParams {
  candidate: string;
  interviewer: string;
  position?: string;
  /** Job description pasted in place of a saved position */
  positionDescription?: string;
  mode: Mode;
}

export interface PromptRequest extends SessionParams {
  durationMinutes?: number;
}

export interface HistoryMessage {
  /** "assistant", "user" or "system" (an app event) */
  role: string;
  content: string;
}

export interface SessionEndRequest extends SessionParams {
  history: HistoryMessage[];
  startTime: number;
  endReason: EndReason;
  durationMinutes?: number;
}

// Request checks for the local server, where names are also file names. They return null when the
// body is malformed (→ 400).

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// Slugs become file paths under data/ — reject anything that could traverse
export const isSlug = (s: unknown): s is string =>
  typeof s === "string" && /^[\w][\w .-]*$/.test(s) && !s.includes("..");

const optionalPositiveNumber = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;

const isHistory = (v: unknown): v is SessionEndRequest["history"] =>
  Array.isArray(v) && v.every((m) => typeof m?.role === "string" && typeof m?.content === "string");

function parseSessionParams(body: Record<string, unknown>): SessionParams | null {
  const { candidate, interviewer, position, positionDescription, mode } = body;
  if (!isSlug(candidate) || !isSlug(interviewer)) return null;
  // Position is optional; treat "" like absent
  const hasPosition = position !== undefined && position !== null && position !== "";
  if (hasPosition && !isSlug(position)) return null;
  const validMode = MODES.find((m) => m === mode);
  if (!validMode) return null;
  return {
    candidate,
    interviewer,
    position: hasPosition ? position : undefined,
    positionDescription:
      typeof positionDescription === "string" && positionDescription.trim()
        ? positionDescription
        : undefined,
    mode: validMode,
  };
}

export function parsePromptRequest(body: unknown): PromptRequest | null {
  if (!isRecord(body)) return null;
  const params = parseSessionParams(body);
  if (!params) return null;
  return {
    ...params,
    durationMinutes: optionalPositiveNumber(body.durationMinutes),
  };
}

export function parseSessionEndRequest(body: unknown): SessionEndRequest | null {
  if (!isRecord(body)) return null;
  const params = parseSessionParams(body);
  if (!params || !isHistory(body.history)) return null;
  const now = Date.now();
  // A missing, zero or future start time would produce a bogus filename and duration
  const startTime = optionalPositiveNumber(body.startTime);
  return {
    ...params,
    history: body.history,
    startTime: startTime && startTime <= now ? startTime : now,
    endReason: END_REASONS.find((r) => r === body.endReason) ?? "user",
    durationMinutes: optionalPositiveNumber(body.durationMinutes),
  };
}
