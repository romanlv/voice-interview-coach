import { Archive, ChevronDown, FileText, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { type PositionItem, setStatus } from "../features/api/library.ts";
import { useAllowance } from "../hooks/useAllowance";
import { useApp } from "../hooks/useApp";
import { useTip } from "../hooks/useTip";
import { lengthLabel } from "../lib/format";
import { cutLength } from "../lib/length";
import {
  interviewersFor,
  latestScore,
  NO_TINT,
  positionLabel,
  shortName,
  suggestInterviewer,
  tintFor,
  upNext,
} from "../lib/library";
import { hrefFor, navigate } from "../lib/router";
import { OrbArt, Ring } from "./OrbArt";
import { Header, LoadFailed, Loading } from "./Page";
import { MicHint, StartButtons } from "./StartButtons";
import { StartError } from "./StartError";
import { Button } from "./ui/button";
import { Menu } from "./ui/menu";

export default function HomePage() {
  const { library } = useApp();
  const [undo, setUndo] = useState<PositionItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (library.error) {
    return (
      <Frame>
        <LoadFailed message={library.error} onRetry={library.retry} />
      </Frame>
    );
  }
  if (!library.loaded) {
    return (
      <Frame>
        <Loading />
      </Frame>
    );
  }
  if (library.candidates.length === 0) return <FirstVisit />;

  const active = library.positions.filter((p) => p.status === "active");
  const archived = library.positions.filter((p) => p.status === "archived");

  // Said on every row, the same name would tell nothing
  const suggested = active.map(
    (p) =>
      suggestInterviewer(
        interviewersFor(library.interviewers, library.positions, p.id),
        library.sessions.filter((s) => s.position === p.id),
      )?.id,
  );
  const showNext = new Set(suggested).size > 1;

  async function change(position: PositionItem, status: PositionItem["status"]) {
    setError(null);
    try {
      await setStatus("positions", position.id, status);
      await library.reload();
      setUndo(status === "archived" ? position : null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Frame>
      <StartError />
      <div className="flex flex-col gap-8 lg:flex-row-reverse lg:items-start lg:gap-16">
        {library.record && <UpNext />}
        <section className="min-w-0 flex-1">
          <div className="mb-2 flex items-center justify-between gap-4">
            <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Positions</h1>
            <a
              href={hrefFor({ page: "new-position", from: "home" })}
              aria-label="Add a position"
              className="flex min-h-11 items-center gap-2 font-semibold"
            >
              <Plus className="size-5" aria-hidden />
              Add
            </a>
          </div>
          {error && (
            <p role="alert" className="mb-4 text-destructive">
              {error}
            </p>
          )}
          {active.map((p) => (
            <PositionRow
              key={p.id}
              position={p}
              showNext={showNext}
              onArchive={() => change(p, "archived")}
            />
          ))}
          <a
            href={hrefFor({ page: "position", id: null })}
            className="flex min-h-19 items-center gap-4 py-2 leading-snug"
          >
            <span className={cn(SQUARE, NO_TINT)}>
              <FileText className="size-6 text-muted-foreground" aria-hidden />
            </span>
            <span>
              <span className="block text-[17px] font-semibold">No position</span>
              <span className="block text-[15px] text-muted-foreground">
                Practice with just your resume
              </span>
            </span>
          </a>
          {archived.length > 0 && (
            <details className="group mt-2">
              <summary className="flex min-h-11 list-none items-center gap-3 font-medium text-muted-foreground [&::-webkit-details-marker]:hidden">
                <Archive className="size-5" aria-hidden />
                Archived ({archived.length})
                <ChevronDown className="size-[18px] group-open:rotate-180" aria-hidden />
              </summary>
              {archived.map((p) => {
                const { primary, secondary } = positionLabel(p);
                return (
                  <div key={p.id} className="flex min-h-15 items-center gap-4">
                    <a
                      href={hrefFor({ page: "position", id: p.id })}
                      className="min-w-0 flex-1 leading-snug wrap-anywhere"
                    >
                      <span className="block font-semibold">{primary}</span>
                      <span className="block text-[15px] text-muted-foreground">{secondary}</span>
                    </a>
                    <Button
                      variant="link"
                      size="inline"
                      aria-label={`Restore ${primary}`}
                      onClick={() => change(p, "active")}
                    >
                      Restore
                    </Button>
                  </div>
                );
              })}
            </details>
          )}
        </section>
      </div>

      {undo && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-[calc(var(--tabs)+1rem)] z-30 mx-auto flex max-w-md items-center justify-between gap-4 rounded-2xl bg-foreground py-1.5 pr-2 pl-5 text-background"
        >
          <span className="min-w-0 truncate">{positionLabel(undo).primary} archived</span>
          <span className="flex shrink-0">
            <button
              type="button"
              onClick={() => change(undo, "active")}
              className="min-h-11 px-3 font-semibold underline underline-offset-[3px]"
            >
              Undo
            </button>
            <button type="button" onClick={() => setUndo(null)} className="min-h-11 px-3">
              Close
            </button>
          </span>
        </div>
      )}
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-[1056px] flex-1 flex-col gap-7 px-6 pt-5 pb-10 sm:px-12 sm:pt-10 sm:pb-20">
        {children}
      </main>
    </>
  );
}

function FirstVisit() {
  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-6 pb-16 text-center">
        <OrbArt voice="orion" className="size-52" />
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight">
          Practice your next interview out loud
        </h1>
        <p className="text-lg text-muted-foreground">
          An AI interviewer reads your resume, talks with you, and tells you what to work on.
        </p>
        <Button asChild className="w-full sm:w-auto">
          <a href={hrefFor({ page: "new-profile" })}>Add your resume</a>
        </Button>
      </main>{" "}
    </>
  );
}

const SQUARE = "flex size-14 shrink-0 items-center justify-center rounded-2xl";

function PositionRow({
  position,
  showNext,
  onArchive,
}: {
  position: PositionItem;
  showNext: boolean;
  onArchive: () => void;
}) {
  const { library, settings } = useApp();
  const { primary, secondary } = positionLabel(position);
  const sessions = library.sessions.filter((s) => s.position === position.id);
  const next = suggestInterviewer(
    interviewersFor(library.interviewers, library.positions, position.id),
    sessions,
  );
  const score = latestScore(sessions);
  const detail = [
    score !== null && `Last score ${score}/10`,
    next && showNext && `Next: ${shortName(next)}`,
  ].filter(Boolean);
  return (
    <div className="flex items-center gap-1">
      <a
        href={hrefFor({ page: "position", id: position.id })}
        className="flex min-h-19 min-w-0 flex-1 items-center gap-4 py-2 leading-snug"
      >
        <span className={cn(SQUARE, tintFor(position.id))}>
          {next && (
            <Ring voice={settings.orbFor(next.id, library.interviewers)} className="size-9" />
          )}
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 text-[17px] font-semibold wrap-anywhere">{primary}</span>
          <span className="line-clamp-2 wrap-anywhere">{secondary}</span>
          {detail.length > 0 && (
            <span className="block text-[15px] text-muted-foreground">{detail.join(". ")}</span>
          )}
        </span>
      </a>
      <Menu
        label={`Options for ${primary}`}
        title={primary}
        actions={[
          {
            label: "Job description",
            icon: <FileText aria-hidden />,
            onSelect: () => navigate({ page: "job", id: position.id, from: "home" }),
          },
          {
            label: "Edit",
            icon: <Pencil aria-hidden />,
            onSelect: () => navigate({ page: "job", id: position.id, from: "home", edit: true }),
          },
          { label: "Archive", icon: <Archive aria-hidden />, onSelect: onArchive },
        ]}
      />
    </div>
  );
}

/** The next interview, one tap from starting */
function UpNext() {
  const { library, settings } = useApp();
  const { interviewers, positions } = library;
  const left = useAllowance();
  const position = upNext(positions, library.sessions);
  const id = position?.id ?? null;
  const sessions = library.sessions.filter((s) => s.position === id);
  const interviewer = suggestInterviewer(interviewersFor(interviewers, positions, id), sessions);
  const tip = useTip(sessions);
  if (!interviewer) return null;
  return (
    <section
      aria-label="Up next"
      className="flex flex-col gap-4 rounded-3xl p-4 shadow-lifted min-[22rem]:p-5 lg:sticky lg:top-6 lg:w-[380px] lg:shrink-0 dark:bg-card"
    >
      <div className="flex items-center gap-3.5 leading-snug">
        <span className={cn(SQUARE, id ? tintFor(id) : NO_TINT)}>
          <Ring voice={settings.orbFor(interviewer.id, interviewers)} className="size-9" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] text-muted-foreground">
            {position ? `Up next at ${positionLabel(position).primary}` : "Up next"}
          </span>
          <span className="line-clamp-2 text-lg font-semibold wrap-anywhere">
            {shortName(interviewer)}
          </span>
          <span className="block text-[15px] text-muted-foreground">
            {lengthLabel(cutLength(settings.length, left?.minutes ?? null))}
          </span>
        </span>
        <a
          href={hrefFor({ page: "position", id, interviewer: interviewer.id })}
          className="flex min-h-11 items-center font-semibold underline underline-offset-[3px]"
        >
          Change
        </a>
      </div>
      {tip ? (
        <p className="line-clamp-4 wrap-anywhere">
          <span className="font-semibold">Work on this:</span> {tip}
        </p>
      ) : (
        interviewer.focus && <p>{interviewer.focus}</p>
      )}
      <StartButtons interviewer={interviewer.id} position={id} disabled={left?.usedUp} />
      {left && <p className="text-[15px] text-muted-foreground">{left.text}</p>}
      <MicHint />
    </section>
  );
}
