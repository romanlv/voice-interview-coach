import type { ErrorCode } from "../../shared/space.ts";
import { MAX_BODY_BYTES, SettingsError } from "./settings.ts";

// Everything under /api belongs to one visitor or changes with the settings
const HEADERS = { "Cache-Control": "no-store" };

export const ok = (body: unknown = {}, headers: Record<string, string> = {}) =>
  Response.json(body, { headers: { ...HEADERS, ...headers } });

export const fail = (status: number, code: ErrorCode, error: string) =>
  Response.json({ error, code }, { status, headers: HEADERS });

export const badRequest = (error: string) => fail(400, "bad_request", error);
export const notFound = () => fail(404, "not_found", "Not found");
/** The same for no link, an unknown space and a wrong secret */
export const noSpace = () => fail(401, "no_space", "Open your private link, or start a new space");
export const tooLong = (error = "The text is too long") => fail(413, "too_long", error);

/** Logs only our own words: other error messages can quote what a visitor wrote. */
export function serverError(step: string, err: unknown): Response {
  const reason = err instanceof SettingsError ? err.message : err instanceof Error ? err.name : "";
  console.error(`${step} failed: ${reason || "unknown error"}`);
  return fail(500, "server_error", "Something went wrong on the server");
}

export const TOO_LARGE = Symbol("too large");

/** The whole body; TOO_LARGE as soon as it is over the limit. */
export async function readBytes(
  request: Request,
  max: number,
): Promise<Uint8Array<ArrayBuffer> | typeof TOO_LARGE> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > max) return TOO_LARGE;
    chunks.push(chunk);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

/** The JSON body; null if there is none or it isn't JSON, TOO_LARGE if it is over the hard limit. */
export async function readJson(request: Request): Promise<unknown> {
  if (!request.body || !request.headers.get("Content-Type")?.startsWith("application/json")) {
    return null;
  }
  const bytes = await readBytes(request, MAX_BODY_BYTES);
  if (bytes === TOO_LARGE) return TOO_LARGE;
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
export const isLocal = (url: URL) => LOCAL_HOSTS.includes(url.hostname);

/** Browsers send Origin with every request that isn't GET or HEAD, and pages can't fake it. */
export const isSameOrigin = (request: Request) =>
  request.headers.get("Origin") === new URL(request.url).origin;
