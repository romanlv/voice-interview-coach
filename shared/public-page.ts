// Reads a web page whose address a stranger typed. The address must be a public one, also after a
// redirect, so that nobody can use the server to look into the network it runs in.

const MAX_LINK_CHARS = 2_000;
const MAX_REDIRECTS = 5;
const MAX_PAGE_BYTES = 4_000_000;
const PAGE_TIMEOUT_MS = 20_000;

const HEADERS = {
  Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
  "Accept-Language": "en,*;q=0.5",
  "User-Agent": "Mozilla/5.0 (compatible; InterviewCoach)",
};

/** The link can't be used. The message has nothing from the link or its page, so it can be shown and logged. */
export class LinkError extends Error {}

export const PASTE_INSTEAD = "Please copy the text of the ad and paste it instead";
const cannotOpen = () => new LinkError(`This page couldn't be opened. ${PASTE_INSTEAD}`);
const notPublic = () => new LinkError("This isn't the address of a public web page");

/**
 * Sends one GET request without following redirects. It must throw a LinkError, before connecting,
 * if one of the host's addresses isn't public: see checkAddresses.
 */
export type OpenPage = (
  url: URL,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Response>;

/** Names that only mean something inside a network */
const PRIVATE_NAME = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|home\.arpa)$/;

/** The address to read, or a LinkError. The host's own addresses still have to be checked. */
export function parsePageUrl(link: string, base?: URL): URL {
  let url: URL;
  try {
    const text = link.trim();
    if (!text || text.length > MAX_LINK_CHARS) throw new Error("length");
    // People also paste "jobs.example.com/123"
    url = new URL(base || /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`, base);
  } catch {
    throw new LinkError("This isn't a web address");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new LinkError("The link must start with https:// or http://");
  }
  // URL drops the port if it is the normal one
  if (url.port || url.username || url.password) throw notPublic();
  const host = url.hostname.replace(/\.$/, "").toLowerCase();
  // URL turns every way to write an IPv4 address into four numbers. A job ad has a name instead.
  const isAddress = host.startsWith("[") || /^[\d.]+$/.test(host);
  if (isAddress || !host.includes(".") || PRIVATE_NAME.test(host)) throw notPublic();
  url.hash = "";
  return url;
}

/** IPv4 ranges that aren't public: first address and prefix length */
const PRIVATE_IPV4: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  // Multicast and reserved
  ["224.0.0.0", 3],
];

function ipv4Number(address: string): number | null {
  const parts = address.split(".");
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) {
    return null;
  }
  return parts.reduce((n, p) => n * 256 + Number(p), 0);
}

/** Whether an IP address is on the public internet. Anything unclear isn't. */
export function isPublicAddress(address: string): boolean {
  const ipv4 = ipv4Number(address);
  if (ipv4 !== null) {
    return !PRIVATE_IPV4.some(([start, bits]) => {
      const size = 2 ** (32 - bits);
      return Math.floor(ipv4 / size) === Math.floor((ipv4Number(start) ?? 0) / size);
    });
  }
  // Public IPv6 is 2000::/3. The exceptions inside it can hide an IPv4 address or are for examples.
  const [first = "", second = ""] = address.toLowerCase().split(":");
  if (!/^[23][\da-f]{3}$/.test(first)) return false;
  if (first === "2002" || first === "3fff") return false;
  return !(first === "2001" && (parseInt(second || "0", 16) < 0x200 || second === "db8"));
}

/** Throws a LinkError unless the host has addresses and all of them are public. */
export function checkAddresses(addresses: string[]): void {
  if (addresses.length === 0) throw cannotOpen();
  if (!addresses.every(isPublicAddress)) throw notPublic();
}

function statusError(status: number): LinkError {
  if (status === 404 || status === 410) {
    return new LinkError("This page doesn't exist. The ad may be closed");
  }
  // 999 is LinkedIn's
  return [401, 403, 429, 999].includes(status)
    ? new LinkError(`This site doesn't let the app read the page. ${PASTE_INSTEAD}`)
    : cannotOpen();
}

async function readText(res: Response): Promise<string> {
  const type = res.headers.get("content-type") ?? "";
  if (!/^(text\/(html|plain)|application\/xhtml\+xml)\b/i.test(type.trim())) {
    throw new LinkError(`This link isn't a web page with text. ${PASTE_INSTEAD}`);
  }
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  while (reader) {
    // oxlint-disable-next-line no-await-in-loop -- a stream is read in order
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_PAGE_BYTES) throw new LinkError(`This page is too large. ${PASTE_INSTEAD}`);
    chunks.push(value as Uint8Array<ArrayBuffer>);
  }
  const bytes = await new Blob(chunks).arrayBuffer();
  const start = new TextDecoder("windows-1252").decode(bytes.slice(0, 2_000));
  const charset =
    /charset=["']?([\w-]+)/i.exec(type) ?? /<meta[^>]{0,200}charset=["']?([\w-]+)/i.exec(start);
  try {
    return new TextDecoder((charset?.[1] ?? "utf-8") as "utf-8").decode(bytes);
  } catch {
    // An alphabet that doesn't exist
    return new TextDecoder().decode(bytes);
  }
}

export interface Page {
  text: string;
  isHtml: boolean;
}

/** Follows a link to its page. Every failure except the caller's own abort is a LinkError. */
export async function readPage(link: string, open: OpenPage, signal?: AbortSignal): Promise<Page> {
  const timeout = AbortSignal.timeout(PAGE_TIMEOUT_MS);
  // Also ends whatever is still arriving when this function is done
  const finished = new AbortController();
  const abort = AbortSignal.any([timeout, finished.signal, ...(signal ? [signal] : [])]);
  let url = parsePageUrl(link);
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      // oxlint-disable-next-line no-await-in-loop -- each address comes from the answer before
      const res = await open(url, { headers: HEADERS, signal: abort });
      const next = res.status >= 300 && res.status < 400 && res.headers.get("location");
      if (next) {
        url = parsePageUrl(next, url);
        continue;
      }
      if (!res.ok) throw statusError(res.status);
      const isHtml = !/^\s*text\/plain/i.test(res.headers.get("content-type") ?? "");
      // oxlint-disable-next-line no-await-in-loop -- this is the last round
      return { text: await readText(res), isHtml };
    }
    throw cannotOpen();
  } catch (err) {
    if (err instanceof LinkError || signal?.aborted) throw err;
    if (timeout.aborted) {
      throw new LinkError(`This page took too long to answer. ${PASTE_INSTEAD}`);
    }
    // The original error can contain the link, so it isn't passed on
    throw cannotOpen();
  } finally {
    finished.abort();
  }
}
