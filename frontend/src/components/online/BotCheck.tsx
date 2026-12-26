import { useEffect, useRef, useState } from "react";

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface Turnstile {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | null = null;

/** Loads Cloudflare's script once, only when the form is open. A failed load can be tried again. */
function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.addEventListener("load", () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile is missing")),
    );
    script.addEventListener("error", () => {
      script.remove();
      loading = null;
      reject(new Error("Turnstile didn't load"));
    });
    document.head.append(script);
  });
  return loading;
}

/**
 * Cloudflare's check that a person is using the page. A token works once, so give this a new `key`
 * after every request that used one.
 */
export function BotCheck({
  siteKey,
  onToken,
}: {
  siteKey: string;
  /** Null when the token has expired */
  onToken: (token: string | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let widget: string | null = null;
    let gone = false;
    loadTurnstile().then(
      (turnstile) => {
        if (gone || !box.current) return;
        widget = turnstile.render(box.current, {
          sitekey: siteKey,
          size: "flexible",
          theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
          callback: (token: string) => {
            setFailed(false);
            onToken(token);
          },
          "expired-callback": () => onToken(null),
          "error-callback": () => setFailed(true),
        });
      },
      () => setFailed(true),
    );
    return () => {
      gone = true;
      if (widget) window.turnstile?.remove(widget);
    };
  }, [siteKey, onToken]);

  return (
    <div>
      <div ref={box} className="min-h-[65px] max-[348px]:-mx-3.5" />
      {failed && (
        <p role="alert" className="mt-2 text-destructive">
          The check that you're a person didn't load. Turn off your ad blocker for this page, or try
          another browser.
        </p>
      )}
    </div>
  );
}
