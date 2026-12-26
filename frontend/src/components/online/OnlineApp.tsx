import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import App from "../../App";
import { ApiError, SPACE_LOST } from "../../features/api/request.ts";
import { fetchLink, fetchSpace, type OnlineConfig, openLink } from "../../features/api/space.ts";
import { navigate, parseRoute, useHash } from "../../lib/router";
import { BareHeader, LoadFailed, Loading, Notice } from "../Page";
import { Button } from "../ui/button";
import { ExamplePage } from "./ExamplePage";
import { PrivateLink } from "./PrivateLink";
import { StartPage } from "./StartPage";

declare global {
  interface Window {
    /** What followed "#" in a private link; index.html moves it here from the address bar */
    privateLink?: string;
  }
}

type View =
  | { at: "loading" }
  | { at: "failed"; message: string }
  | { at: "start"; refill: boolean; lost: boolean }
  | { at: "created"; link: string }
  | { at: "other-space"; link: string }
  | { at: "bad-link" }
  | { at: "deleted" }
  /** visit: a new number makes the app start afresh */
  | { at: "space"; name: string; visit: number };

/** Remembered choices that belong to the deleted or replaced data; the appearance and captions stay */
function forgetChoices() {
  try {
    for (const key of ["candidate", "mode", "durationMinutes", "voices", "orbs"]) {
      localStorage.removeItem(key);
    }
  } catch {
    // Storage blocked, so nothing was remembered
  }
}

/**
 * Opens the link this page was opened with, if any, then finds this device's space. Gives the
 * space's name, or what to show instead.
 */
async function findSpace(confirmed: boolean): Promise<string | View> {
  const link = window.privateLink;
  if (link !== undefined) {
    try {
      await openLink({ link, switch: confirmed });
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code === "other_space") return { at: "other-space", link: await fetchLink() };
      // After any other failure the link is kept, so that trying again uses it
      if (code !== "bad_link") throw err;
      window.privateLink = undefined;
      return { at: "bad-link" };
    }
    window.privateLink = undefined;
    if (confirmed) forgetChoices();
  }
  const space = await fetchSpace();
  return space?.name || { at: "start", refill: space !== null, lost: false };
}

/** The online version: finds or opens this device's private space, then shows the app in it. */
export function OnlineApp({ config }: { config: OnlineConfig }) {
  const [view, setView] = useState<View>({ at: "loading" });
  const busy = useRef(false);
  const visits = useRef(0);
  const hash = useHash();

  const load = useCallback(
    (confirmed = false) =>
      findSpace(confirmed).then(
        (space) =>
          setView(
            typeof space === "string"
              ? { at: "space", name: space, visit: ++visits.current }
              : space,
          ),
        (err: Error) => setView({ at: "failed", message: err.message }),
      ),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    // A link pasted into a tab that already shows the app
    const onHash = () => {
      if (!location.hash || location.hash.startsWith("#/")) return;
      const link = location.hash.slice(1);
      history.replaceState(null, "", location.pathname + location.search);
      if (busy.current) return;
      window.privateLink = link;
      setView({ at: "loading" });
      void load();
    };
    // The data was deleted, or the link replaced, on another device
    const onLost = () => {
      setView((v) => {
        if (v.at !== "space" || busy.current) return v;
        return { at: "start", refill: false, lost: true };
      });
    };
    addEventListener("hashchange", onHash);
    addEventListener(SPACE_LOST, onLost);
    return () => {
      removeEventListener("hashchange", onHash);
      removeEventListener(SPACE_LOST, onLost);
    };
  }, [load]);

  const onBusyChange = useCallback((now: boolean) => {
    busy.current = now;
  }, []);
  const onDeleted = useCallback(() => {
    forgetChoices();
    navigate({ page: "home" });
    setView({ at: "deleted" });
  }, []);
  const reload = () => {
    setView({ at: "loading" });
    void load();
  };

  const settled = view.at === "space" || view.at === "start";
  if (settled && parseRoute(hash).page === "example") {
    return (
      <Frame>
        <ExamplePage
          backLabel={
            view.at === "space"
              ? "Back to my space"
              : config.newSpaces || view.refill
                ? "Use my resume"
                : "Back"
          }
        />
      </Frame>
    );
  }
  switch (view.at) {
    case "space":
      return <App key={view.visit} online={{ name: view.name, config, onDeleted, onBusyChange }} />;
    case "start":
      return (
        <Frame>
          {view.lost && (
            <div className="mx-auto w-full max-w-md px-6 pt-4">
              <Notice title="This space is no longer open here">
                Its data was deleted or its link was replaced, maybe on another device.
              </Notice>
            </div>
          )}
          <StartPage
            config={config}
            refill={view.refill}
            onCreated={(link) => setView({ at: "created", link })}
            onHasSpace={reload}
          />
        </Frame>
      );
    case "created":
      return (
        <Message
          title="Save your private link"
          text="It opens your space on any device, for example your phone. This browser remembers it too."
        >
          <PrivateLink link={view.link} />
          <Button variant="dark" className="sm:self-start" onClick={reload}>
            Continue
          </Button>
        </Message>
      );
    case "other-space":
      return (
        <Message
          title="Switch to this space?"
          text="This device already has another space. If you switch, you need its link to come back. Save it first:"
        >
          <PrivateLink link={view.link} />
          <div className="flex flex-wrap gap-3">
            <Button variant="dark" onClick={() => load(true)}>
              Switch space
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                window.privateLink = undefined;
                reload();
              }}
            >
              Stay here
            </Button>
          </div>
        </Message>
      );
    case "bad-link":
      return (
        <Message
          title="This link doesn't work"
          text="It may be incomplete, or it stopped working because the data was deleted. Check that you copied all of it."
        >
          <Button variant="dark" className="self-start" onClick={reload}>
            Continue without it
          </Button>
        </Message>
      );
    case "deleted":
      return (
        <Message
          title="Your data is deleted"
          text="Your old private link no longer works. For up to 30 days, the site owner could still restore the data from Cloudflare's history."
        >
          <Button variant="dark" className="self-start" onClick={reload}>
            Start again
          </Button>
        </Message>
      );
    case "failed":
      return (
        <Frame>
          <main className="mx-auto w-full max-w-xl px-6 pt-6">
            <LoadFailed message={view.message} onRetry={reload} />
          </main>
        </Frame>
      );
    case "loading":
      return (
        <Frame>
          <main className="mx-auto w-full max-w-xl px-6 pt-6">
            <Loading />
          </main>
        </Frame>
      );
  }
}

const Frame = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-dvh flex-col">
    <BareHeader />
    {children}
  </div>
);

function Message({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <Frame>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-6 pt-8 pb-14">
        <div>
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-lg text-muted-foreground">{text}</p>
        </div>
        {children}
      </main>
    </Frame>
  );
}
