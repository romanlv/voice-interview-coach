import { type OpenRouterSettings, parseOpenRouterSettings } from "../../shared/openrouter.ts";
import type { Effort, ModelConfig } from "../../shared/runner.ts";
import type { OnlineConfig } from "../../shared/space.ts";

/** Everything the server accepts at most in one request, even with the limits below turned off */
export const MAX_BODY_BYTES = 1_000_000;
export const HARD_MAX_CHARS = 250_000;

export interface Settings {
  allowNewSpaces: boolean;
  contact: string | null;
  /** Null when the bot check is off */
  turnstile: { siteKey: string; secretKey: string } | null;
  limits: OnlineConfig["limits"];
  /** Per space, for good; null means no limit */
  usage: { voiceMinutes: number | null; starts: number | null; resumeUploads: number | null };
}

/** What only an interview needs */
export interface InterviewSettings {
  deepgramKey: string;
  model: ModelConfig;
  openRouter: OpenRouterSettings;
}

type RawSettings = Partial<Record<string, unknown>>;

/** Its message names a setting, never a visitor's text, so it may be logged */
export class SettingsError extends Error {}

// Only a missing or empty value means the default, so that a plain 0 or false counts
const isUnset = (value: unknown) => value === undefined || value === null || value === "";

/** A limit; 0 or false turns it off, which gives null. */
function limit(env: RawSettings, name: string, fallback: number): number | null {
  const raw = env[name];
  if (isUnset(raw)) return fallback;
  if (raw === false || raw === "false") return null;
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
  if (!Number.isInteger(value) || value < 0) {
    throw new SettingsError(`${name} must be a whole number, or 0 for no limit`);
  }
  return value || null;
}

function flag(env: RawSettings, name: string, fallback: boolean): boolean {
  const raw = env[name];
  if (isUnset(raw)) return fallback;
  if (raw === true || raw === "true" || raw === 1 || raw === "1") return true;
  if (raw === false || raw === "false" || raw === 0 || raw === "0") return false;
  throw new SettingsError(`${name} must be true or false`);
}

function text(env: RawSettings, name: string): string | null {
  const raw = env[name];
  if (isUnset(raw)) return null;
  if (typeof raw !== "string") throw new SettingsError(`${name} must be text`);
  return raw.trim() || null;
}

function required(env: RawSettings, name: string): string {
  const value = env[name];
  if (typeof value !== "string" || !value) throw new SettingsError(`${name} is missing`);
  return value;
}

const MODEL_PREFIX = "openrouter:";
const EFFORTS: readonly Effort[] = ["low", "medium", "high"];

/** The keys and the model; throws on a missing or invalid one. */
export function parseInterviewSettings(source: object): InterviewSettings {
  const env = source as RawSettings;
  const spec = text(env, "LLM_MODEL") ?? `${MODEL_PREFIX}deepseek/deepseek-v4.1-flash-1214`;
  if (!spec.startsWith(MODEL_PREFIX) || spec === MODEL_PREFIX) {
    throw new SettingsError(`LLM_MODEL must start with "${MODEL_PREFIX}"`);
  }
  const effortName = text(env, "LLM_EFFORT");
  const effort = EFFORTS.find((e) => e === effortName);
  if (effortName && !effort) {
    throw new SettingsError(`LLM_EFFORT must be one of ${EFFORTS.join(", ")}`);
  }
  let openRouter: OpenRouterSettings;
  try {
    openRouter = parseOpenRouterSettings(env);
  } catch (err) {
    throw new SettingsError((err as Error).message);
  }
  return {
    deepgramKey: required(env, "DEEPGRAM_API_KEY"),
    model: { provider: "openrouter", model: spec.slice(MODEL_PREFIX.length), effort },
    openRouter,
  };
}

/** Reads the settings from wrangler.jsonc and the secrets; throws on an invalid one. */
export function parseSettings(source: object): Settings {
  const env = source as RawSettings;
  return {
    allowNewSpaces: flag(env, "ALLOW_NEW_SPACES", true),
    contact: text(env, "CONTACT"),
    turnstile: flag(env, "TURNSTILE_ENABLED", true)
      ? {
          siteKey: required(env, "TURNSTILE_SITE_KEY"),
          secretKey: required(env, "TURNSTILE_SECRET_KEY"),
        }
      : null,
    limits: {
      resumeChars: limit(env, "MAX_RESUME_CHARS", 30_000),
      jobChars: limit(env, "MAX_JOB_DESCRIPTION_CHARS", 20_000),
      interviewerChars: limit(env, "MAX_INTERVIEWER_CHARS", 5_000),
      savedFiles: limit(env, "MAX_SAVED_FILES", 30),
    },
    usage: {
      voiceMinutes: limit(env, "MAX_VOICE_MINUTES", 30),
      starts: limit(env, "MAX_INTERVIEW_STARTS", 10),
      resumeUploads: limit(env, "MAX_RESUME_UPLOADS", 20),
    },
  };
}
