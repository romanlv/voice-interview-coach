import { DEFAULT_DURATION_MINUTES } from "../constants";

/** Minutes with a button of their own; null is no limit. Any other number is a custom length. */
export const LENGTHS: (number | null)[] = [5, 10, 15, 30, null];
export const ONLINE_LENGTHS = [5, 10, 15, 20, 30];

const MAX_MINUTES = 120;

/** The longest length to type, given the minutes left online (null: no such limit) */
export const maxMinutes = (left: number | null) =>
  Math.min(MAX_MINUTES, Math.max(1, left ?? MAX_MINUTES));

/** The length a call will get: the server cuts it to the minutes left online */
export const cutLength = (length: number | null, left: number | null) =>
  left === null || left < 1 ? length : Math.min(length ?? left, left);

/** The number someone typed, null unless it is a whole number from 1 to max */
export function parseMinutes(text: string, max = MAX_MINUTES): number | null {
  const minutes = /^\d+$/.test(text.trim()) ? Number(text) : 0;
  return minutes >= 1 && minutes <= max ? minutes : null;
}

/** Empty isn't wrong: the length from before still counts */
export const isWrongLength = (text: string, max?: number) =>
  text.trim() !== "" && parseMinutes(text, max) === null;

const NO_LIMIT = "none";
export const saveLength = (minutes: number | null) =>
  minutes === null ? NO_LIMIT : String(minutes);
export const readLength = (raw: string) =>
  // "null" is how earlier builds saved "no limit"
  raw === NO_LIMIT || raw === "null" ? null : (parseMinutes(raw) ?? DEFAULT_DURATION_MINUTES);
