declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import("./index.ts");
  }
  interface Env {
    USER_SPACE: DurableObjectNamespace<import("./user-space.ts").UserSpace>;
    TURNSTILE_SITE_KEY: string;
    TURNSTILE_SECRET_KEY: string;
    DEEPGRAM_API_KEY: string;
    OPENROUTER_API_KEY: string;
  }
}

declare module "*.md" {
  const text: string;
  export default text;
}
