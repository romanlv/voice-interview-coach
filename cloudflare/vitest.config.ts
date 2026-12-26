import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      // Cloudflare's published test keys
      miniflare: {
        bindings: {
          TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
          TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
          CONTACT: "",
          MAX_INTERVIEW_STARTS: 10,
          // In place of the real ones in .dev.vars
          DEEPGRAM_API_KEY: "test-deepgram-key",
          OPENROUTER_API_KEY: "test-openrouter-key",
        },
      },
    }),
  ],
  test: { include: ["test/**/*.test.ts"] },
});
