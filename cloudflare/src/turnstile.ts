const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 10_000;
const MAX_TOKEN_CHARS = 2048;

/** Asks Cloudflare whether the page's bot check passed. A token works once. */
export async function checkTurnstile(
  token: unknown,
  secretKey: string,
): Promise<"passed" | "failed" | "down"> {
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN_CHARS) return "failed";
  try {
    const res = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret: secretKey, response: token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const result = await res.json<{ success?: unknown; "error-codes"?: unknown }>();
    if (result.success === true) return "passed";
    // A wrong secret key is our mistake, not the visitor's
    const codes = Array.isArray(result["error-codes"]) ? result["error-codes"] : [];
    const ours = codes.filter((c) => /^(missing|invalid)-input-secret$|^internal-error$/.test(c));
    if (ours.length === 0) return "failed";
    console.error(`Bot check failed: ${ours.join(", ")}`);
    return "down";
  } catch {
    console.error("Bot check failed: no answer from Turnstile");
    return "down";
  }
}
