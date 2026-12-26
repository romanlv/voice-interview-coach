/** Flat "key: value" facts by lower-case key */
export type Facts = Partial<Record<string, string>>;

// "---", any lines, "---", at the very start of the file
const BLOCK =
  /^(\u{FEFF}?---[ \t]*(\r?\n))((?:(?!---[ \t]*\r?(?:\n|$))[^\n]*\n)*)(---[ \t]*(?:\r?\n|$))/u;
const KEY_LINE = /^([A-Za-z_][\w-]*)[ \t]*:(?:[ \t]([\s\S]*))?$/;
// Blank lines, comments, and lists or nested values that another app may have written
const OTHER_LINE = /^\s*$|^\s*#|^\s+\S|^-\s/;

const keyValue = (line: string) => KEY_LINE.exec(line.trimEnd());

function splitFile(file: string) {
  const match = BLOCK.exec(file);
  if (!match) return null;
  const [whole, open = "", eol = "\n", body = "", close = ""] = match;
  const lines = body.split("\n").slice(0, -1);
  // Text between two horizontal rules also looks like a block, but isn't made of facts
  const isFacts =
    lines.some(keyValue) && lines.every((l) => keyValue(l) !== null || OTHER_LINE.test(l));
  return isFacts ? { open, eol, lines, close, rest: file.slice(whole.length) } : null;
}

const unquote = (s: string) => /^(["'])([\s\S]*)\1$/.exec(s)?.[2] ?? s;

/**
 * Splits a file into the optional block of facts at its top and the text below it. Without a block,
 * everything is text. Only flat lines are read; anything else in the block is ignored.
 */
export function parseFacts(file: string): { facts: Facts; text: string } {
  const parts = splitFile(file);
  if (!parts) return { facts: {}, text: file };
  const facts = new Map<string, string>();
  for (const line of parts.lines) {
    const [, key, value = ""] = keyValue(line) ?? [];
    // The first one counts, which is also the one setFacts changes
    if (key && !facts.has(key.toLowerCase())) facts.set(key.toLowerCase(), unquote(value.trim()));
  }
  return { facts: Object.fromEntries(facts), text: parts.rest };
}

/** A line break in a value would start a new fact; quotes around it would be dropped on reading */
const toLine = (value: string) => {
  const line = value.replace(/\s+/gu, " ").trim();
  return unquote(line) === line ? line : `"${line}"`;
};

/**
 * Sets facts by lower-case key, and removes those set to null or "". Everything else in the file
 * stays exactly as it was, unless `text` replaces what is below the facts.
 */
export function setFacts(
  file: string,
  changes: Partial<Record<string, string | null>>,
  text?: string,
): string {
  const parts = splitFile(file);
  const eol = parts?.eol ?? "\n";
  const cr = eol.slice(0, -1);
  const lines = parts ? [...parts.lines] : [];
  for (const [key, raw] of Object.entries(changes)) {
    const value = toLine(raw ?? "");
    const at = lines.findIndex((l) => keyValue(l)?.[1]?.toLowerCase() === key);
    const name = keyValue(lines[at] ?? "")?.[1] ?? key;
    const next = value ? [`${name}: ${value}${cr}`] : [];
    if (at !== -1) lines.splice(at, 1, ...next);
    else lines.push(...next);
  }
  const rest = text ?? parts?.rest ?? file;
  if (!lines.some(keyValue)) return rest;
  const block = lines.map((l) => `${l}\n`).join("");
  if (parts) return `${parts.open}${block}${parts.close}${rest}`;
  const bom = /^\u{FEFF}/u.exec(rest)?.[0] ?? "";
  return `${bom}---\n${block}---\n${rest.slice(bom.length)}`;
}
