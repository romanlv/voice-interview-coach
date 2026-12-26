const MAX_NAME_CHARS = 80;

/** A name to show, in any alphabet, on one line; null if it is missing or too long. */
export function parseName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw
    .replace(/[\s\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .trim()
    .normalize("NFC");
  return name && [...name].length <= MAX_NAME_CHARS ? name : null;
}
