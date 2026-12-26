import { useEffect } from "react";

/** Keeps a phone's screen on while mounted. Browsers drop the lock when the page is hidden. */
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        // Missing in older browsers and on pages without HTTPS
        const next = await navigator.wakeLock?.request("screen");
        if (done) await next?.release();
        else lock = next ?? null;
      } catch {
        // Refused, for example on low battery. The call works without it.
      }
    };
    void request();
    document.addEventListener("visibilitychange", request);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, []);
}
