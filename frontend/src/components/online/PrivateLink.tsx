import { Check, Copy, Share } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";

/** The link with copy and share, and what to know about it */
export function PrivateLink({ link }: { link: string }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => setCopied("yes"),
      () => setCopied("failed"),
    );
  const share = () =>
    // Rejects when the person closes the share menu
    navigator.share({ title: "My Interview Coach space", url: link }).catch(() => {});
  return (
    <div className="flex flex-col gap-5">
      <input
        readOnly
        aria-label="Your private link"
        value={link}
        onFocus={(e) => e.target.select()}
        className="min-h-13 w-full rounded-xl border border-input bg-background px-3.5 text-base text-ellipsis dark:bg-card"
      />
      <div className="flex flex-wrap gap-3">
        <Button onClick={copy}>
          {copied === "yes" ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied === "yes" ? "Copied" : "Copy link"}
        </Button>
        {"share" in navigator && (
          <Button variant="outline" onClick={share}>
            <Share aria-hidden /> Share
          </Button>
        )}
      </div>
      <p role="status" className="sr-only">
        {copied === "yes" && "Link copied"}
      </p>
      {copied === "failed" && (
        <p role="alert" className="text-destructive">
          Copying didn't work. Select the link and copy it yourself.
        </p>
      )}
      <ul className="flex flex-col gap-3 rounded-[20px] bg-panel p-6">
        <li>
          <strong className="font-semibold">Anyone with this link can open your space</strong> and
          read your resume, transcripts and feedback. Keep it to yourself.
        </li>
        <li>
          <strong className="font-semibold">A lost link can't be recovered.</strong> Save it
          somewhere safe, for example in your password manager.
        </li>
      </ul>
    </div>
  );
}
