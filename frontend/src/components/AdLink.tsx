import { ExternalLink } from "lucide-react";

/** Opens the job ad where it was found */
export function AdLink({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex min-h-11 items-center gap-1.5 self-start font-semibold underline underline-offset-[3px]"
    >
      <span className="wrap-anywhere">
        Original ad on {new URL(url).hostname.replace(/^www\./, "")}
      </span>
      <ExternalLink className="size-4 shrink-0" aria-hidden />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
