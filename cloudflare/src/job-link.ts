import { readJobLink } from "../../shared/job-ad.ts";
import { createOpenRouterRunner } from "../../shared/openrouter.ts";
import {
  checkAddresses,
  LinkError,
  type OpenPage,
  parsePageUrl,
} from "../../shared/public-page.ts";
import { RunError } from "../../shared/runner.ts";
import { badRequest, fail, ok, readJson, TOO_LARGE, tooLong } from "./http.ts";
import { parseInterviewSettings } from "./settings.ts";

const DNS_URL = "https://cloudflare-dns.com/dns-query";
/** The DNS numbers for an IPv4 and an IPv6 address */
const ADDRESS_TYPES = [1, 28];

async function findAddresses(host: string, signal: AbortSignal): Promise<string[]> {
  const answers = await Promise.all(
    ADDRESS_TYPES.map(async (type) => {
      const res = await fetch(`${DNS_URL}?name=${encodeURIComponent(host)}&type=${type}`, {
        headers: { Accept: "application/dns-json" },
        signal,
      });
      if (!res.ok) throw new Error("The DNS lookup failed");
      return (await res.json<{ Answer?: { type: number; data: string }[] }>()).Answer ?? [];
    }),
  );
  return answers
    .flat()
    .filter((a) => ADDRESS_TYPES.includes(a.type))
    .map((a) => a.data);
}

/**
 * A Worker can't choose which address it connects to, so a name could change between the check and
 * the request. On Cloudflare there is no private network behind it to reach.
 */
const openPublicPage: OpenPage = async (url, { headers, signal }) => {
  checkAddresses(await findAddresses(url.hostname, signal));
  return fetch(url.href, { headers, redirect: "manual", signal });
};

/**
 * Finds the job ad behind the link in the body and saves nothing: the visitor checks it first.
 * `refuse` runs just before the page is requested; its answer, if any, is the response.
 */
export async function readLink(
  request: Request,
  env: Cloudflare.Env,
  refuse: () => Promise<Response | null>,
): Promise<Response> {
  const body = await readJson(request);
  if (body === TOO_LARGE) return tooLong();
  const link = (body as { url?: unknown } | null)?.url;
  if (typeof link !== "string") return badRequest("The link is missing");
  try {
    parsePageUrl(link);
    const refusal = await refuse();
    if (refusal) return refusal;
    const { model, openRouter } = parseInterviewSettings(env);
    const run = createOpenRouterRunner(model, openRouter);
    return ok(await readJobLink(link, openPublicPage, run, request.signal));
  } catch (err) {
    if (err instanceof LinkError) return fail(400, "bad_job_link", err.message);
    const code = err instanceof RunError ? err.code : "no lines in the answer";
    console.error(`Job link failed (${code})`);
    return code === 402
      ? fail(503, "no_credit", "The demo has used up its credit")
      : fail(503, "model_down", "The model couldn't read it. Please try again");
  }
}
