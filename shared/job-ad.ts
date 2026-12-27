import { extractTagged } from "./output.ts";
import { LinkError, type OpenPage, type Page, PASTE_INSTEAD, readPage } from "./public-page.ts";
import type { AgentRunner } from "./runner.ts";
import { jobAdTask } from "./tasks.ts";

// Finds the job ad in a web page. The model only chooses which lines to keep, so the result has the
// ad's own words, and text hidden in a page can't add anything. Tests on real ads: docs/job-link.md

/** What the model gets to read at most; the longest real page had 16,000 */
const MAX_TEXT_CHARS = 100_000;
/** Less than this isn't an ad, only a title or a message */
const MIN_AD_CHARS = 200;
/** Longer lines are split into sentences, because some ads are one long paragraph */
const MAX_LINE_CHARS = 300;
const MAX_NAME_CHARS = 120;

export interface JobAd {
  /** "" if the page doesn't say */
  company: string;
  /** "" if the page doesn't say */
  jobTitle: string;
  content: string;
}

const noAd = () =>
  new LinkError(
    `No complete job ad was found on this page. It may be closed, need a login or load its text later. ${PASTE_INSTEAD}`,
  );

// --- HTML to text ---

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  ndash: "–",
  mdash: "—",
  bull: "•",
  middot: "·",
  hellip: "…",
  eacute: "é",
  euro: "€",
  trade: "™",
  reg: "®",
};

const decodeEntities = (text: string) =>
  text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w{2,8});/gi, (all, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name] ?? all;
    const code = Number(name.slice(1).replace(/^x/i, "0x"));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

/** Their content isn't text to read */
const SKIPPED = new Set(["script", "style", "svg", "noscript", "template"]);
const BREAKS =
  /^(address|article|aside|blockquote|br|dd|div|dl|dt|footer|header|hr|main|nav|ol|p|pre|section|table|title|tr|ul)$/;

/** Where the tag that starts at `from` ends. A ">" inside a quoted value doesn't count. */
function tagEnd(html: string, from: number): number {
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (c === ">") return i + 1;
    if ((c === '"' || c === "'") && /[=\s]/.test(html[i - 1] ?? "")) {
      const close = html.indexOf(c, i + 1);
      if (close === -1) return html.length;
      i = close;
    }
  }
  return html.length;
}

/**
 * The text of a page and its JSON-LD blocks. It goes through the page once, because patterns that
 * search for each closing tag can take minutes on a page made to be slow.
 */
export function readHtml(html: string): { text: string; data: string[] } {
  const out: string[] = [];
  const data: string[] = [];
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    const end = open === -1 ? html.length : open;
    out.push(html.slice(at, end).replace(/\s+/g, " "));
    if (open === -1) break;
    if (html.startsWith("<!--", open)) {
      const close = html.indexOf("-->", open + 4);
      at = close === -1 ? html.length : close + 3;
      continue;
    }
    const tag = /^<(\/?)([a-z][a-z\d]*)/i.exec(html.slice(open, open + 20));
    if (!tag && !/[!?/]/.test(html[open + 1] ?? "")) {
      // "a < b"
      out.push("<");
      at = open + 1;
      continue;
    }
    at = tagEnd(html, open + 1);
    const name = tag?.[2]?.toLowerCase() ?? "";
    const closes = tag?.[1] === "/";
    if (!closes && SKIPPED.has(name) && html[at - 2] !== "/") {
      const closing = new RegExp(`</${name}`, "gi");
      closing.lastIndex = at;
      const close = closing.exec(html)?.index ?? html.length;
      if (name === "script" && /ld\+json/i.test(html.slice(open, at))) {
        data.push(html.slice(at, close));
      }
      at = close === html.length ? close : tagEnd(html, close + 1);
    } else if (/^h[1-6]$/.test(name)) out.push(closes ? "\n" : "\n## ");
    else if (name === "li") out.push(closes ? "\n" : "\n- ");
    else if (BREAKS.test(name)) out.push("\n");
  }
  return { text: tidy(decodeEntities(out.join(""))), data };
}

/** One paragraph, heading or list item per line, without empty ones */
const tidy = (text: string) =>
  text
    .split("\n")
    .map((line) => line.replace(/\s+/gu, " ").trim())
    // A list item often has its text in a block of its own
    .reduce<string[]>((lines, line) => {
      const last = lines.at(-1);
      if (line && last && /^(-|##)$/.test(last)) lines[lines.length - 1] = `${last} ${line}`;
      else if (line) lines.push(line);
      return lines;
    }, [])
    .map((line) => line.replace(/^((-|##) )+(?=(-|##) )/, ""))
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .join("\n");

// --- Structured data ---

interface Posting {
  company: string;
  title: string;
  text: string;
}

const asText = (value: unknown) => (typeof value === "string" ? value : "");

/** A description can be HTML, HTML with its tags written as entities, or plain text. */
function descriptionText(description: string): string {
  const html = /<\w/.test(description) ? description : decodeEntities(description);
  return /<\w/.test(html) ? readHtml(html).text : tidy(html);
}

/** The page's JobPosting, or null if it has none or several, as a list of jobs does. */
export function readPosting(blocks: string[]): Posting | null {
  const found: Record<string, unknown>[] = [];
  const collect = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(collect);
    if (typeof value !== "object" || value === null) return;
    const item = value as Record<string, unknown>;
    if ([item["@type"]].flat().includes("JobPosting")) found.push(item);
    else collect(item["@graph"]);
  };
  for (const block of blocks) {
    try {
      // Some sites leave line breaks inside the strings
      collect(JSON.parse(block.replace(/[\n\r\t]/g, " ")));
    } catch {
      // Broken data is the same as none
    }
  }
  const [posting] = found;
  if (!posting || found.length > 1) return null;
  const employer = posting.hiringOrganization;
  const company = asText(employer) || asText((employer as { name?: unknown } | null)?.name);
  return {
    company: tidy(decodeEntities(company)),
    title: tidy(decodeEntities(asText(posting.title))),
    text: descriptionText(asText(posting.description)),
  };
}

// --- Choosing the lines ---

/** Only letters and numbers, to find a text again in spite of other spaces and punctuation */
const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The page's text, after whatever only its structured data has. Either can lack parts of the ad. */
function combine(page: string, posting: Posting | null): string {
  if (!posting) return page;
  const onPage = letters(page);
  const missing = posting.text.split("\n").filter((line) => !onPage.includes(letters(line)));
  return [...missing, page].join("\n");
}

interface Piece {
  text: string;
  /** The line it came from; the pieces of one line are joined again */
  line: number;
}

const toPieces = (text: string): Piece[] =>
  text
    .split("\n")
    .flatMap((line, i) =>
      (line.length > MAX_LINE_CHARS ? line.split(/(?<=[.!?:;])\s+/) : [line])
        .filter((piece) => piece.trim())
        .map((piece) => ({ text: piece, line: i })),
    );

/** "1-3, 7" as a set of numbers. Anything else is a broken answer, not a shorter ad. */
function parseNumbers(answer: string, max: number): Set<number> {
  const numbers = new Set<number>();
  for (const part of answer.split(/[,\n]/)) {
    if (!part.trim()) continue;
    const [, from, to = from] = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/.exec(part) ?? [];
    const first = Number(from);
    const last = Number(to);
    if (!from || first < 1 || last < first || last > max) {
      throw new Error("The model's answer has invalid line numbers");
    }
    for (let n = first; n <= last; n++) numbers.add(n);
  }
  return numbers;
}

function joinPieces(pieces: Piece[]): string {
  let text = "";
  let previous: Piece | undefined;
  for (const piece of pieces) {
    const isHeading = piece.text.startsWith("## ");
    const inList = piece.text.startsWith("- ") && previous?.text.startsWith("- ");
    const gap = piece.line === previous?.line ? " " : isHeading || !inList ? "\n\n" : "\n";
    text += (previous ? gap : "") + piece.text;
    previous = piece;
  }
  return text;
}

/** A name from the model, if the page has it too; else "" for the user to fill in */
function checkedName(answer: string, tag: string, source: string): string {
  const match = new RegExp(`<${tag}>([^<]*)</${tag}>`, "i").exec(answer);
  const name = decodeEntities(match?.[1] ?? "")
    .replace(/\s+/gu, " ")
    .trim();
  const isReal = letters(name) !== "" && source.includes(letters(name));
  return isReal && name.length <= MAX_NAME_CHARS ? name : "";
}

/** The part of a page that matters in an interview. Throws a LinkError if it has no job ad. */
export async function findJobAd(
  page: Page,
  run: AgentRunner,
  signal?: AbortSignal,
): Promise<JobAd> {
  const { text: pageText, data } = page.isHtml
    ? readHtml(page.text)
    : { text: tidy(page.text), data: [] };
  const posting = readPosting(data);
  // Before anything slower is done with it
  if (pageText.length + (posting?.text.length ?? 0) > MAX_TEXT_CHARS) {
    throw new LinkError(`This page has too much text for a job ad. ${PASTE_INSTEAD}`);
  }
  const text = combine(pageText, posting);
  if (text.length < MIN_AD_CHARS) throw noAd();

  const pieces = toPieces(text);
  const company = posting?.company ?? "";
  const title = posting?.title ?? "";
  const lines = pieces.map((piece) => piece.text);
  const answer = await run({ ...jobAdTask({ company, title, lines }), signal });
  // Strict: a cut-off list would look like a complete one
  const chosen = extractTagged(answer, "lines", { strict: true });
  if (/^none\.?$/i.test(chosen)) throw noAd();
  const numbers = parseNumbers(chosen, pieces.length);
  const content = joinPieces(pieces.filter((_, i) => numbers.has(i + 1)));
  if (content.length < MIN_AD_CHARS) throw noAd();
  const source = letters(`${company} ${title} ${text}`);
  return {
    company: checkedName(answer, "company", source),
    jobTitle: checkedName(answer, "title", source),
    content,
  };
}

/** Reads the ad behind a link and saves nothing. Throws a LinkError if the link is the problem. */
export const readJobLink = async (
  link: string,
  open: OpenPage,
  run: AgentRunner,
  signal?: AbortSignal,
): Promise<JobAd> => findJobAd(await readPage(link, open, signal), run, signal);
