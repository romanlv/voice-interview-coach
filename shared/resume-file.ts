import { MAX_RESUME_FILE_BYTES } from "./file-params.ts";
import { extractTagged } from "./output.ts";
import type { AgentRunner, TaskFile } from "./runner.ts";
import { resumeTask } from "./tasks.ts";

// Turns an uploaded resume into markdown. The model does the converting; this only gets each kind of
// file into a form it can read: text, a PDF or images.

// A real resume is far smaller; this stops a small zip from unpacking into gigabytes
const MAX_UNPACKED_BYTES = 20_000_000;
/** What the model gets to read at most */
const MAX_TEXT_CHARS = 200_000;
const MAX_SCANNED_PAGES = 10;
/** Smaller pictures in a PDF are logos and icons, not scanned pages */
const MIN_SCAN_BYTES = 20_000;

/** The file can't be used. The message has nothing from the file, so it can be shown and logged. */
export class ResumeFileError extends Error {}

export interface ConvertedResume {
  /** "" if the resume has none */
  name: string;
  /** The name in the letters A-Z, for a folder */
  plainName: string;
  /** Markdown, without the name and contact details */
  content: string;
}

const PASTE = "Please copy the text and paste it instead";
const unsupported = () => new ResumeFileError(`This kind of file isn't supported. ${PASTE}`);
const unreadable = () => new ResumeFileError(`No resume could be read from this file. ${PASTE}`);

type Content = { text: string } | { files: TaskFile[] };

const startsWith = (bytes: Uint8Array, start: number[], at = 0) =>
  start.every((byte, i) => bytes[at + i] === byte);
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** One character per byte, so positions in the text are positions in the file */
const toBinaryText = (bytes: Uint8Array) => new TextDecoder("windows-1252").decode(bytes);

// --- Zip files: .docx, .odt and .pptx ---

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- a stream is read in order
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_UNPACKED_BYTES) {
      void reader.cancel();
      throw new ResumeFileError("This file is too large");
    }
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

/** The names in a zip file, each with a way to read its text. */
function readZip(bytes: Uint8Array<ArrayBuffer>): Map<string, () => Promise<string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = new Map<string, () => Promise<string>>();
  // The list of files is at the end, after which only a short comment can follow
  let end = bytes.length - 22;
  while (end >= 0 && !startsWith(bytes, [0x50, 0x4b, 5, 6], end)) end--;
  if (end < 0) throw unreadable();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, async () => {
      const start =
        local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.slice(start, start + size);
      return new TextDecoder().decode(method === 0 ? data : await inflate(data));
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const xmlToText = (xml: string) =>
  xml
    // Word repeats a text box for old versions
    .replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "")
    .replace(/<w:numPr>/g, "- ")
    .replace(/<(w:tab|text:tab|w:ptab)\b[^>]*\/>/g, "\t")
    .replace(/<text:s\b[^>]*\/>/g, " ")
    .replace(/<(w:br|w:cr|a:br|text:line-break)\b[^>]*\/>|<\/(w:p|a:p|text:p|text:h)>/g, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[\da-f]+|\w+);/gi, (all, name: string) => {
      if (!name.startsWith("#")) return ENTITIES[name] ?? all;
      const code = Number(name.replace("#x", "0x").replace("#", ""));
      return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });

/** The parts with text. Contact details are often in a Word header. */
const TEXT_PARTS =
  /^(word\/(document|header\d*|footer\d*|footnotes)\.xml|content\.xml|ppt\/slides\/slide\d+\.xml)$/;

async function readOffice(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const entries = readZip(bytes);
  const names = [...entries.keys()].filter((name) => TEXT_PARTS.test(name));
  if (names.length === 0) throw unsupported();
  names.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const parts: string[] = [];
  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- one at a time, to unpack less at once
    parts.push(xmlToText((await entries.get(name)?.()) ?? ""));
  }
  return parts.join("\n\n");
}

// --- Other text ---

/**
 * An old .doc keeps its text as plain runs, in one or two bytes per character, between binary data.
 * The model leaves out the style names and other remains.
 */
function readOldWord(bytes: Uint8Array): string {
  const wide = new TextDecoder("utf-16le").decode(bytes);
  // Without the Asian alphabets, which is what binary data looks like in this encoding
  const wideRuns = wide.match(/[\t\r\n\x20-\x7e\xa0-\u{6ff}\u{2010}-\u{2122}]{8,}/gu) ?? [];
  const runs = toBinaryText(bytes).match(/[\t\r\n\x20-\x7e\xa0-\xff\u{2010}-\u{2122}]{8,}/gu) ?? [];
  return [...wideRuns, ...runs].join("\n").replace(/\r/g, "\n");
}

const cleanRtf = (rtf: string) =>
  rtf
    // Pictures and themes
    .replace(/[\da-f\s]{200,}/gi, " ")
    // Characters outside the file's own alphabet, each followed by a stand-in for old programs
    .replace(/\\[u](-?\d{1,5}) ?(\\'[\da-f]{2}|\?)?/g, (_, code: string) =>
      String.fromCharCode(Number(code)),
    );

const cleanHtml = (html: string) =>
  html
    .replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/"data:[^"]*"/g, '""');

function readPlainText(bytes: Uint8Array): string {
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder("utf-16le").decode(bytes);
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder("utf-16be").decode(bytes);
  // Text has no zero bytes
  if (bytes.includes(0)) throw unsupported();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return toBinaryText(bytes);
  }
}

// --- PDFs and images ---

const toFile = (type: TaskFile["type"], bytes: Uint8Array): TaskFile => ({
  type,
  // Newer than the type definitions here, but Bun and Workers both have it
  base64: (bytes as Uint8Array & { toBase64(): string }).toBase64(),
});

/** Scanners save each page as a JPEG, which sits in the PDF as it is. */
function scannedPages(bytes: Uint8Array): TaskFile[] {
  const text = toBinaryText(bytes);
  const pages: TaskFile[] = [];
  for (const { index, 0: start } of text.matchAll(/stream\r?\n(?=\xff\xd8\xff)/g)) {
    const from = index + start.length;
    const to = text.indexOf("endstream", from);
    if (to - from >= MIN_SCAN_BYTES) pages.push(toFile("image/jpeg", bytes.subarray(from, to)));
  }
  if (pages.length > MAX_SCANNED_PAGES) {
    throw new ResumeFileError(`This PDF has over ${MAX_SCANNED_PAGES} scanned pages`);
  }
  return pages;
}

const isPdf = (bytes: Uint8Array) => startsWith(bytes, ascii("%PDF"));

/** Goes by the content, because a name can be wrong or missing. */
async function readContent(bytes: Uint8Array<ArrayBuffer>): Promise<Content> {
  if (isPdf(bytes)) return { files: [toFile("application/pdf", bytes)] };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { files: [toFile("image/jpeg", bytes)] };
  if (startsWith(bytes, [0x89, ...ascii("PNG")])) return { files: [toFile("image/png", bytes)] };
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) {
    return { files: [toFile("image/webp", bytes)] };
  }
  if (startsWith(bytes, [0x50, 0x4b, 3, 4])) {
    try {
      return { text: await readOffice(bytes) };
    } catch (err) {
      // A damaged file fails in many ways
      throw err instanceof ResumeFileError ? err : unreadable();
    }
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) return { text: readOldWord(bytes) };
  const text = readPlainText(bytes);
  if (text.startsWith("{\\rtf")) return { text: cleanRtf(text) };
  return { text: /<(html|body|!doctype)\b/i.test(text) ? cleanHtml(text) : text };
}

/** A name is a convenience, so a missing one isn't an error. */
const readName = (answer: string, tag: string) =>
  (new RegExp(`<${tag}>([^<]*)</${tag}>`, "i").exec(answer)?.[1] ?? "").trim().slice(0, 80);

/** The model leaves these out; this is for the ones it misses. Dates and amounts don't match. */
const maskContacts = (text: string) =>
  text
    .replace(/[\w.%+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(
      /\+\d[\d ().-]{7,}\d|\(\d{3}\) ?\d{3}[ .-]\d{4}\b|\b\d{3}([ .-])\d{3}\1\d{4}\b/g,
      "[phone]",
    );

/** Leaves out the name where it is a heading or a line of its own, and masks it in sentences. */
export function removeName(text: string, name: string): string {
  // A middle initial may be in only one of the two
  const words = name.split(/[\s_-]+/).filter(Boolean);
  if (words.length === 0) return text;
  const full = words
    .map((w) => w.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/['’]/g, "['’]"))
    .join("[\\s_*-]+(?:\\p{L}\\.?[\\s_*-]+)?");
  const lead = `^[ \\t]*(#+[ \\t]*)?[*_]*${full}[*_]*(?!['’\\p{L}\\p{N}])`;
  const mask = new RegExp(`(?<![\\p{L}\\p{N}])${full}(?![\\p{L}\\p{N}])`, "giu");
  const withoutLines = text
    // "# Dana Kim | Engineer" keeps "Engineer"
    .replace(
      new RegExp(`${lead}(?:[ \\t]*(?:[,|·•:(]|[-–—][ \\t])[ \\t]*(.*))?$\\n*`, "gimu"),
      (_, _hashes: string | undefined, rest: string | undefined) =>
        rest?.trim() ? `${rest.trim()}\n\n` : "",
    )
    .trim();
  // A single name can be an ordinary word, such as "Will"
  return words.length > 1 ? withoutLines.replace(mask, "[name]") : withoutLines;
}

/** The resume as markdown. Throws a ResumeFileError if the file is the problem. */
export async function convertResume(
  bytes: Uint8Array<ArrayBuffer>,
  run: AgentRunner,
  signal?: AbortSignal,
): Promise<ConvertedResume> {
  if (bytes.length > MAX_RESUME_FILE_BYTES) throw new ResumeFileError("This file is over 5 MB");
  const content = await readContent(bytes);
  if ("text" in content) {
    if (!content.text.trim()) throw unreadable();
    if (content.text.length > MAX_TEXT_CHARS) {
      throw new ResumeFileError(`This file has too much text for a resume. ${PASTE}`);
    }
  }

  /** Null if the model finds no resume */
  const ask = async (what: Content): Promise<ConvertedResume | null> => {
    const answer = await run({ ...resumeTask(what), signal });
    // Strict: a cut-off resume would look like a complete one
    const resume = extractTagged(answer, "resume", { strict: true });
    if (resume === "NONE") return null;
    const name = readName(answer, "name");
    const plainName = readName(answer, "plain-name");
    const content = maskContacts(removeName(removeName(resume, name), plainName));
    // Only a name isn't a resume
    return content ? { name, plainName, content } : null;
  };

  const resume = await ask(content);
  if (resume) return resume;
  // Not every model sees the pictures in a PDF
  const scans = isPdf(bytes) ? scannedPages(bytes) : [];
  const scanned = scans.length > 0 ? await ask({ files: scans }) : null;
  if (scanned) return scanned;
  throw unreadable();
}
