import { useState } from "react";
import { cn } from "@/lib/utils";
import { type Example, fetchExample } from "../../features/api/space.ts";
import { useLoad } from "../../hooks/useLoad";
import { shortDate } from "../../lib/format";
import { humanize } from "../../lib/library";
import { hrefFor } from "../../lib/router";
import { parseTranscript } from "../../lib/transcript";
import { Markdown } from "../Markdown";
import { LoadFailed, Loading } from "../Page";
import { Scored, ScoreTitle } from "../SessionPage";
import { TranscriptLines } from "../TranscriptLines";
import { Button } from "../ui/button";

const VIEWS = ["Feedback", "Transcript", "Coach's notes", "Resume"] as const;

/** A finished session of a made-up person, for people who want to look first. */
export function ExamplePage({ backLabel }: { backLabel: string }) {
  const example = useLoad(fetchExample, "example");
  return (
    <main className="mx-auto flex w-full max-w-[1056px] flex-1 flex-col gap-6 px-6 pt-4 pb-14 sm:px-12 sm:pt-6">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 rounded-[20px] bg-panel px-6 py-5">
        <p className="flex-1 basis-60">
          <strong className="font-semibold">This is an example.</strong>{" "}
          {example.data ? humanize(example.data.name) : "The person"} is made up.
        </p>
        <Button asChild>
          <a href={hrefFor({ page: "home" })}>{backLabel}</a>
        </Button>
      </div>
      {example.error && <LoadFailed message={example.error} onRetry={example.reload} />}
      {example.data && <Views example={example.data} />}
      {!example.data && !example.error && <Loading />}
    </main>
  );
}

function Views({ example }: { example: Example }) {
  const [view, setView] = useState<(typeof VIEWS)[number]>("Feedback");
  const [session] = example.sessions;
  const who = humanize(session.interviewer ?? "Interviewer");
  return (
    <>
      <div role="group" aria-label="Parts of the example" className="-mx-6 overflow-x-auto px-6">
        <div className="flex w-max gap-6">
          {VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={v === view}
              onClick={() => setView(v)}
              className={cn(
                "min-h-11 border-b-2 font-semibold whitespace-nowrap",
                v === view ? "border-foreground" : "border-transparent text-muted-foreground",
              )}
            >
              {v}
            </button>
          ))}
        </div>
      </div>
      {view === "Feedback" && session.summary && (
        <>
          <ScoreTitle
            score={session.summary.score}
            title={`${who} interview`}
            detail={shortDate(session.date)}
          />
          <Scored summary={session.summary} />
        </>
      )}
      <div className="max-w-2xl">
        {view === "Transcript" && (
          <TranscriptLines lines={parseTranscript(session.transcript).lines} interviewer={who} />
        )}
        {view === "Coach's notes" && (
          <Markdown>{example.profile.replace(/^\s*# .*\n/, "")}</Markdown>
        )}
        {view === "Resume" && <Markdown>{example.resume}</Markdown>}
      </div>
    </>
  );
}
