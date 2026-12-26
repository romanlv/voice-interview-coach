// The private link is https://<site>/#<space id>.<secret>. Browsers never send what follows "#", and
// the cookie holds the same two parts.

export interface Key {
  spaceId: string;
  secret: string;
}

const KEY = /^([0-9a-f]{64})\.([\w-]{43})$/;
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export function parseKey(text: unknown): Key | null {
  const [, spaceId, secret] = (typeof text === "string" && KEY.exec(text)) || [];
  return spaceId && secret ? { spaceId, secret } : null;
}

const formatKey = ({ spaceId, secret }: Key) => `${spaceId}.${secret}`;

export const formatLink = (url: URL, key: Key) => `${url.origin}/#${formatKey(key)}`;

/** 32 random bytes in URL-safe base64 */
export function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** The secret is random and long, so a plain fast hash is enough */
export const hashSecret = (secret: string): Promise<ArrayBuffer> =>
  crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));

// Browsers accept the "__Host-" prefix, which ties a cookie to exactly this site, only over https
const cookieName = (url: URL) => (url.protocol === "https:" ? "__Host-space" : "space");

export const setCookie = (url: URL, key: Key) =>
  `${cookieName(url)}=${formatKey(key)}; Path=/; Max-Age=${ONE_YEAR_SECONDS}; HttpOnly; Secure; SameSite=Strict`;

export function readCookie(request: Request): Key | null {
  const prefix = `${cookieName(new URL(request.url))}=`;
  const cookies = request.headers.get("Cookie")?.split(/;\s*/) ?? [];
  return parseKey(cookies.find((c) => c.startsWith(prefix))?.slice(prefix.length));
}
