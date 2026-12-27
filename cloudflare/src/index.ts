import {
  BOT_CHECK_HEADER,
  type LinkResponse,
  type NewSpaceRequest,
  type OnlineConfig,
  type OpenLinkRequest,
} from "../../shared/space.ts";
import { parseFileContent } from "../../shared/file-params.ts";
import { EXAMPLE, SAMPLE_RESUME } from "./example.ts";
import {
  badRequest,
  fail,
  isLocal,
  isSameOrigin,
  noSpace,
  notFound,
  ok,
  readJson,
  serverError,
  TOO_LARGE,
  tooLong,
} from "./http.ts";
import {
  formatLink,
  hashSecret,
  type Key,
  newSecret,
  parseKey,
  readCookie,
  setCookie,
} from "./link.ts";
import { readLink } from "./job-link.ts";
import { parseName } from "./names.ts";
import { readResumeUpload } from "./resume-upload.ts";
import { HARD_MAX_CHARS, parseSettings, type Settings } from "./settings.ts";
import { checkTurnstile } from "./turnstile.ts";

export { UserSpace } from "./user-space.ts";

/** The space a key names, or null if no space can have that id */
function findSpace(env: Cloudflare.Env, key: Key | null) {
  if (!key) return null;
  try {
    return env.USER_SPACE.get(env.USER_SPACE.idFromString(key.spaceId));
  } catch {
    return null;
  }
}

const checkKey = async (env: Cloudflare.Env, key: Key | null) =>
  (key && (await findSpace(env, key)?.check(key.secret))) || { valid: false, empty: false };

function config(env: Cloudflare.Env): OnlineConfig {
  const { allowNewSpaces, contact, turnstile, limits } = parseSettings(env);
  return {
    mode: "online",
    newSpaces: allowNewSpaces,
    turnstileSiteKey: turnstile?.siteKey ?? null,
    contact,
    limits,
  };
}

/** The answer to a visitor without a space who may not have one, or null if they may. */
async function refuseNewVisitor(
  { allowNewSpaces, turnstile }: Settings,
  token: unknown,
): Promise<Response | null> {
  if (!allowNewSpaces) return fail(403, "closed", "This copy is closed to new visitors");
  if (!turnstile) return null;
  const result = await checkTurnstile(token, turnstile.secretKey);
  if (result === "failed") {
    return fail(403, "bot_check_failed", "The bot check didn't pass. Please try again");
  }
  return result === "down"
    ? fail(503, "bot_check_down", "The bot check isn't working right now")
    : null;
}

/** Each file costs a model request, so whoever has no space yet needs a bot check for it. */
const readUpload = (request: Request, env: Cloudflare.Env) =>
  readResumeUpload(request, env, async () =>
    (await checkKey(env, readCookie(request))).valid
      ? null
      : refuseNewVisitor(parseSettings(env), request.headers.get(BOT_CHECK_HEADER)),
  );

const readJobAd = (request: Request, env: Cloudflare.Env) =>
  readLink(request, env, async () =>
    (await checkKey(env, readCookie(request))).valid ? null : noSpace(),
  );

async function createSpace(request: Request, env: Cloudflare.Env): Promise<Response> {
  const url = new URL(request.url);
  const settings = parseSettings(env);
  const { limits } = settings;
  const body = await readJson(request);
  if (body === TOO_LARGE) return tooLong();
  const fields = (body ?? {}) as Partial<Record<keyof NewSpaceRequest, unknown>>;
  const name = parseName(fields.name);
  if (!name) return badRequest("The name is missing or too long");
  const resume = parseFileContent({ content: fields.resume }, limits.resumeChars ?? HARD_MAX_CHARS);
  if ("error" in resume) return resume.tooLong ? tooLong(resume.error) : badRequest(resume.error);

  // This device's own space: it keeps its used minutes, also after its data was deleted
  const current = readCookie(request);
  const { valid, empty } = await checkKey(env, current);
  if (current && valid) {
    if (!empty || !(await findSpace(env, current)?.refill(current.secret, name, resume.content))) {
      return fail(409, "has_space", "This device already has a space");
    }
    return ok({ link: formatLink(url, current) } satisfies LinkResponse);
  }

  const refusal = await refuseNewVisitor(settings, fields.turnstileToken);
  if (refusal) return refusal;
  const id = env.USER_SPACE.newUniqueId();
  const key = { spaceId: id.toString(), secret: newSecret() };
  await env.USER_SPACE.get(id).create(await hashSecret(key.secret), name, resume.content);
  return ok({ link: formatLink(url, key) } satisfies LinkResponse, {
    "Set-Cookie": setCookie(url, key),
  });
}

/** Opens a private link on this device. */
async function openLink(request: Request, env: Cloudflare.Env): Promise<Response> {
  const body = await readJson(request);
  const { link, switch: confirmed } = (typeof body === "object" && body ? body : {}) as Partial<
    Record<keyof OpenLinkRequest, unknown>
  >;
  const key = parseKey(link);
  if (!key || !(await checkKey(env, key)).valid) {
    return fail(401, "bad_link", "This link doesn't work. It may be incomplete or replaced");
  }
  const current = readCookie(request);
  if (current && current.spaceId !== key.spaceId && confirmed !== true) {
    const { valid, empty } = await checkKey(env, current);
    if (valid && !empty) return fail(409, "other_space", "This device already has another space");
  }
  return ok({}, { "Set-Cookie": setCookie(new URL(request.url), key) });
}

async function route(request: Request, env: Cloudflare.Env): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return notFound();
  if (url.protocol !== "https:" && !isLocal(url)) return badRequest("Use https");
  const reads = request.method === "GET";
  // A WebSocket is a GET that another site could open with the visitor's cookie
  const changes = !reads || request.headers.has("Upgrade");
  if (changes && !isSameOrigin(request)) return badRequest("This request came from another site");

  // None of these answers has a visitor's saved data. Only the job link needs a space.
  switch (`${request.method} ${url.pathname}`) {
    case "GET /api/config":
      return ok(config(env));
    case "GET /api/example":
      return ok(EXAMPLE);
    case "GET /api/sample-resume":
      return ok(SAMPLE_RESUME);
    case "POST /api/resume-file":
      return readUpload(request, env);
    case "POST /api/job-link":
      return readJobAd(request, env);
    case "POST /api/space":
      return createSpace(request, env);
    case "POST /api/link":
      return openLink(request, env);
  }
  return findSpace(env, readCookie(request))?.fetch(request) ?? noSpace();
}

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (err) {
      return serverError("Request", err);
    }
  },
} satisfies ExportedHandler<Cloudflare.Env>;
