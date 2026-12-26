import type { StartRequest } from "../../shared/call.ts";
import { personaText, type TextFile } from "../../shared/documents.ts";
import { createOpenRouterRunner } from "../../shared/openrouter.ts";
import { MODES } from "../../shared/session-params.ts";
import type { SessionRecord } from "../../shared/session-record.ts";
import { promptTask, readPrompt } from "../../shared/tasks.ts";
import { findVoice } from "../../shared/voices.ts";
import { PERSONAS } from "./personas.ts";
import type { InterviewSettings } from "./settings.ts";
import type { NewSession } from "./store.ts";

const MAX_ID_CHARS = 80;

const isTimeZone = (value: unknown): value is string => {
  if (typeof value !== "string" || !value || value.length > MAX_ID_CHARS) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const isId = (value: unknown): value is string =>
  typeof value === "string" && value !== "" && value.length <= MAX_ID_CHARS;

/** Null if the request is malformed. Whether the ids exist is checked later. */
export function parseStart(body: unknown): StartRequest | null {
  if (typeof body !== "object" || body === null) return null;
  const { interviewer, position, mode, durationMinutes, voice, timeZone } = body as Record<
    keyof StartRequest,
    unknown
  >;
  const validMode = MODES.find((m) => m === mode);
  const validVoice = findVoice(voice);
  const noPosition = position === undefined || position === null || position === "";
  if (!isId(interviewer) || !validMode || !validVoice || !isTimeZone(timeZone)) return null;
  if (!noPosition && !isId(position)) return null;
  const noLimit = durationMinutes === null || durationMinutes === undefined;
  if (!noLimit && !(Number.isInteger(durationMinutes) && Number(durationMinutes) >= 1)) return null;
  return {
    interviewer,
    position: noPosition ? undefined : position,
    mode: validMode,
    durationMinutes: noLimit ? null : Number(durationMinutes),
    voice: validVoice,
    timeZone,
  };
}

export const readPersona = (file: TextFile) =>
  personaText(file, async (id) => PERSONAS.get(id) ?? null);

/** Everything of a space that the prompt is written from */
export interface PromptSources {
  candidate: string;
  interviewer: TextFile;
  resume: string | null;
  notes: string | null;
  /** Newest first */
  sessions: SessionRecord[];
}

/** Asks the model for the voice agent's prompt. Throws a RunError if it fails. */
export async function writePrompt(
  { interviewer, position, jobText, mode, limitMinutes }: NewSession,
  sources: PromptSources,
  { model, openRouter }: InterviewSettings,
  signal: AbortSignal,
): Promise<string> {
  const persona = await readPersona(sources.interviewer);
  const task = promptTask(
    {
      candidate: sources.candidate,
      interviewer,
      position: position ?? undefined,
      mode,
      durationMinutes: limitMinutes ?? undefined,
    },
    {
      profile: sources.notes,
      resume: sources.resume,
      persona,
      position: jobText,
      sessions: sources.sessions,
    },
  );
  return readPrompt(await createOpenRouterRunner(model, openRouter)({ ...task, signal }), mode);
}
