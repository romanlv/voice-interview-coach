// Runs under Bun after the frontend is built: writes the headers for its files, which Cloudflare
// sends without starting the Worker. The page's one inline script is allowed by its hash.
import { resolve } from "node:path";

const DIST = resolve(import.meta.dirname, "../../frontend/dist");
const TURNSTILE = "https://challenges.cloudflare.com";

const html = await Bun.file(resolve(DIST, "index.html")).text();
const hashes = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
  ([, code = ""]) => `'sha256-${new Bun.CryptoHasher("sha256").update(code).digest("base64")}'`,
);

const policy = [
  "default-src 'none'",
  // Also covers the microphone's audio worklet
  `script-src 'self' ${hashes.join(" ")} ${TURNSTILE}`,
  // The menus add style elements of their own
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  // The API and the call's WebSocket
  "connect-src 'self'",
  `frame-src ${TURNSTILE}`,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

await Bun.write(
  resolve(DIST, "_headers"),
  `/*
  Content-Security-Policy: ${policy}
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  Permissions-Policy: microphone=(self), camera=(), geolocation=()
`,
);
