import { useState } from "react";
import { readJobLink } from "../features/api/client";
import type { PositionText } from "../lib/position";
import { InlineText } from "./InlineForm";
import { Button } from "./ui/button";

/** Fills a new position from the ad behind a link */
export function JobLink({
  link,
  onLink,
  onRead,
  onReplace,
}: {
  link: string;
  onLink: (value: string) => void;
  /** Fills what is empty; false if some typed text stayed */
  onRead: (ad: PositionText) => boolean;
  onReplace: (ad: PositionText) => void;
}) {
  const [state, setState] = useState<"idle" | "reading" | "filled">("idle");
  const [error, setError] = useState<string | null>(null);
  /** An ad that didn't go into the form completely */
  const [waiting, setWaiting] = useState<PositionText | null>(null);
  const reading = state === "reading";

  async function read() {
    if (reading || !link.trim()) return;
    setState("reading");
    setError(null);
    setWaiting(null);
    try {
      const { company, jobTitle, content } = await readJobLink(link.trim());
      const ad = { company, jobTitle, text: content };
      if (!onRead(ad)) setWaiting(ad);
      setState("filled");
    } catch (err) {
      setError((err as Error).message);
      setState("idle");
    }
  }

  return (
    <div>
      <InlineText
        label="Link to the job ad"
        placeholder="Paste a link, or fill in the form below"
        value={link}
        onChange={onLink}
        onEnter={read}
      />
      <Button
        type="button"
        variant="link"
        size="inline"
        onClick={read}
        disabled={reading || !link.trim()}
      >
        {reading ? "Reading the ad..." : "Fill in from the link"}
      </Button>
      <p role="status" className="text-[15px] text-muted-foreground empty:hidden">
        {reading && "This can take up to a minute."}
        {state === "filled" &&
          (waiting
            ? "What you typed is still here, so only the empty fields were filled in."
            : "This is the part of the ad that matters in an interview, without pay and benefits. Check that nothing is missing.")}
      </p>
      {waiting && (
        <Button
          type="button"
          variant="link"
          size="inline"
          onClick={() => {
            onReplace(waiting);
            setWaiting(null);
          }}
        >
          Replace my text with the ad
        </Button>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
