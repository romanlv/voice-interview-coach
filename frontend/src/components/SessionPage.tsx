import { useState } from "react";
import { cn } from "@/lib/utils";
import type { SessionSummary } from "../../../shared/output.ts";
import { parseTranscriptHeader } from "../../../shared/transcript.ts";
import { fetchSession, retrySession, type SavedSession } from "../features/api/library.ts";
import { useAllowance } from "../hooks/useAllowance";
import { useApp } from "../hooks/useApp";
import { useLoad } from "../hooks/useLoad";
import { shortDate } from "../lib/format";
import { compareScore, interviewerName, interviewersFor, positionName } from "../lib/library";
import { redirect, type Route } from "../lib/router";
import { parseTranscript } from "../lib/transcript";
import { cardClass } from "./Choices";
import { FileMenu } from "./FileMenu";
import { Markdown } from "./Markdown";
import { BackLink, Header, LoadFailed, Loading, Notice, Page } from "./Page";
import { StartButtons } from "./StartButtons";
import { StartError } from "./StartError";
import { TranscriptLines } from "./TranscriptLines";
import { Button } from "./ui/button";

interface SessionPageProps {
  name: string;
  view: "feedback" | "transcript";
  /** Where it was opened, if not from its position */
  from?: "feedback" | "filtered";
}

export default function SessionPage({ name, view, from }: SessionPageProps) {
  const { library } = useApp();
  // Loads again when scoring finishes, or when a failure is tried again
  const item = library.sessions.find((s) => s.name === name);
  const status = `${item?.scoreStatus}/${item?.notesStatus === "failed"}`;
  const session = useLoad(
    () =>
      library.candidate ? fetchSession(library.candidate, name) : new Promise<never>(() => {}),
    `${library.candidate}/${name}/${status}`,
  );
  const error = library.error ?? session.error;
  if (session.data && !error) {
    return <Session session={session.data} view={view} from={from} />;
  }
  return (
    <Page title="Session" back={{ page: "feedback" }} backLabel="Feedback">
      {error ? (
        <LoadFailed message={error} onRetry={library.error ? library.retry : session.reload} />
      ) : (
        <Loading />
      )}
    </Page>
  );
}

const VIEWS = [
  { id: "feedback", name: "Feedback" },
  { id: "transcript", name: "Transcript" },
] as const;

interface SessionProps {
  session: SavedSession;
  view: SessionPageProps["view"];
  from: SessionPageProps["from"];
}

function Session({ session, view, from }: SessionProps) {
  const { library } = useApp();
  const { interviewers, positions } = library;
  const left = useAllowance();
  const who = interviewerName(interviewers, session.interviewer);
  const position = positions.find((p) => p.id === session.position) ?? null;
  const hasPage = position || !session.position;
  const back: Route =
    from === "filtered"
      ? { page: "feedback", position: session.position ?? "none" }
      : from || !hasPage
        ? { page: "feedback" }
        : { page: "position", id: session.position };
  const backLabel = from || !hasPage ? "Feedback" : positionName(positions, session.position);
  const header = parseTranscriptHeader(session.transcript);
  const canRepeat =
    position?.status !== "archived" &&
    interviewersFor(interviewers, positions, position?.id ?? null).some(
      (i) => i.id === session.interviewer,
    );
  const start = canRepeat && (
    <StartButtons
      again
      interviewer={session.interviewer ?? undefined}
      position={position?.id ?? null}
      disabled={left?.usedUp}
    />
  );

  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-[1056px] flex-1 flex-col gap-6 px-6 pt-4 pb-8 sm:px-12 sm:pt-6 sm:pb-14">
        <BackLink to={back}>{backLabel}</BackLink>
        <div className="flex items-center justify-between gap-8">
          <ScoreTitle
            score={session.summary?.score}
            title={session.position ? `${positionName(positions, session.position)}, ${who}` : who}
            detail={[
              session.mode === "practice" ? "Practice" : "Interview",
              shortDate(session.date),
              header.duration,
            ]
              .filter(Boolean)
              .join(", ")}
          />
          {start && <div className="w-[340px] shrink-0 max-lg:hidden">{start}</div>}
        </div>
        <StartError />
        {start && left?.usedUp && <Notice title="No time left">{left.text}</Notice>}
        {header.end_reason === "dropped" && (
          <p className="rounded-2xl bg-panel px-5 py-4">
            The call was cut off. We saved what you said so far.
          </p>
        )}
        <div className="flex items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Show"
            className="grid w-full max-w-[340px] min-w-0 grid-cols-2 gap-2"
          >
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={v.id === view}
                onClick={() => redirect({ page: "session", name: session.name, view: v.id, from })}
                className={cn(cardClass(v.id === view), "min-h-12 p-1 text-center font-semibold")}
              >
                {v.name}
              </button>
            ))}
          </div>
          {view === "transcript" && (
            <FileMenu fileName={`${session.name}.md`} text={session.transcript} />
          )}
        </div>
        {view === "transcript" ? (
          <SavedTranscript text={session.transcript} who={who} />
        ) : (
          <Feedback session={session} />
        )}
      </main>
      {start && (
        <div className="sticky bottom-(--tabs) z-10 border-t bg-background px-6 pt-3 pb-[max(0.75rem,var(--edge))] lg:hidden">
          {start}
        </div>
      )}
    </>
  );
}

export function ScoreTitle({
  score,
  title,
  detail,
}: {
  score?: number;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2 sm:gap-x-5">
      {score !== undefined && (
        <p
          role="img"
          aria-label={`${score} out of 10`}
          className="flex shrink-0 items-baseline text-[60px] leading-none font-semibold tracking-tighter sm:text-[72px]"
        >
          {score}
          <span className="text-2xl tracking-tight text-muted-foreground sm:text-3xl">/10</span>
        </p>
      )}
      <div className="min-w-0 grow basis-[min-content]">
        <h1 className="text-[22px] leading-tight font-semibold tracking-tight wrap-break-word sm:text-[28px]">
          {title}
        </h1>
        <p className="mt-1 text-muted-foreground">{detail}</p>
      </div>
    </div>
  );
}

function SavedTranscript({ text, who }: { text: string; who: string }) {
  const { job, lines } = parseTranscript(text);
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      {job && (
        <details className="rounded-2xl bg-panel px-5 py-1.5">
          <summary className="flex min-h-11 items-center font-semibold">
            Job description used
          </summary>
          <div className="pt-1 pb-4">
            <Markdown>{job}</Markdown>
          </div>
        </details>
      )}
      {lines.length ? (
        <TranscriptLines lines={lines} interviewer={who} />
      ) : (
        <p className="text-muted-foreground">Nobody spoke in this session.</p>
      )}
    </div>
  );
}

/** Why a session has no feedback */
const UNSCORED: Record<string, { title: string; text: string }> = {
  scoring: {
    title: "Your score is on its way",
    text: "This usually takes less than a minute. You can leave this page.",
  },
  too_short: {
    title: "Too short to score",
    text: "There wasn't enough to judge fairly. Your transcript is saved.",
  },
  failed: {
    title: "No score for this one",
    text: "Scoring didn't work this time. Your transcript is saved.",
  },
};
const NO_FEEDBACK = {
  title: "No score for this one",
  text: "This session has a transcript, but no saved feedback.",
};

function Feedback({ session }: { session: SavedSession }) {
  const { sessions } = useApp().library;
  const { summary } = session;
  const retry = session.canRetry && <TryAgain session={session} />;
  if (!summary) {
    const { title, text } = UNSCORED[session.scoreStatus ?? ""] ?? NO_FEEDBACK;
    return (
      <Notice title={title} action={retry}>
        {text}
      </Notice>
    );
  }
  // Sessions are newest first
  const at = sessions.findIndex((s) => s.name === session.name);
  const earlier = sessions
    .slice(at + 1)
    .filter((s) => s.interviewer === session.interviewer && s.position === session.position);
  return (
    <>
      <Scored summary={summary} compared={compareScore(summary.score, earlier)} />
      {retry && (
        <Notice title="The coach's notes weren't updated" action={retry}>
          Your score is saved, and your earlier notes are still there.
        </Notice>
      )}
    </>
  );
}

/** Repeats a failed score or notes update. The server says when that's possible. */
function TryAgain({ session }: { session: SavedSession }) {
  const { library } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      await retrySession(library.candidate, session.name);
      await library.reloadRecord();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-3">
      <Button variant="dark" size="sm" className="self-start" onClick={retry} disabled={busy}>
        Try again
      </Button>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function Scored({
  summary,
  compared,
}: {
  summary: SessionSummary;
  compared?: { title: string; detail: string | null };
}) {
  const [next, ...rest] = summary.nextSteps;
  return (
    <>
      <div className="flex max-w-3xl flex-col gap-5">
        {compared && (
          <p className="text-muted-foreground">
            <strong className="font-semibold text-foreground">{compared.title}.</strong>{" "}
            {compared.detail && `${compared.detail}.`}
          </p>
        )}
        <p className="text-lg wrap-anywhere sm:text-xl">{summary.summary}</p>
      </div>
      {next && (
        <div className="rounded-[20px] bg-panel px-6 py-5">
          <h2 className="text-[15px] text-muted-foreground">Work on next</h2>
          <p className="mt-1 text-lg leading-snug font-semibold wrap-anywhere">{next}</p>
        </div>
      )}
      <div className="grid gap-7 sm:grid-cols-3 sm:gap-10 sm:pt-3">
        <Points title="Strengths" items={summary.strengths} />
        <Points title="Needs work" items={summary.needsWork} />
        <Points title="Next steps" items={rest} />
      </div>
    </>
  );
}

function Points({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section className="min-w-0">
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      <ul className="flex flex-col gap-2 wrap-anywhere">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}
