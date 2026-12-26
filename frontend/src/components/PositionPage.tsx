import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { type PositionItem, setStatus } from "../features/api/library.ts";
import { useAllowance } from "../hooks/useAllowance";
import { useApp } from "../hooks/useApp";
import { useTip } from "../hooks/useTip";
import { cutLength, maxMinutes } from "../lib/length";
import {
  hasPracticed,
  interviewersFor,
  isOwnVersion,
  latestScore,
  NO_TINT,
  positionLabel,
  shortName,
  suggestInterviewer,
  tintFor,
} from "../lib/library";
import { hrefFor } from "../lib/router";
import { cardClass, LengthButtons, OrbPicker, VoicePicker } from "./Choices";
import { ChosenInterviewer } from "./Interviewer";
import { Ring } from "./OrbArt";
import { BackLink, Header, LoadFailed, Loading, Notice } from "./Page";
import { SessionList } from "./SessionList";
import { MicHint, StartButtons } from "./StartButtons";
import { StartError } from "./StartError";
import { Button } from "./ui/button";

const HEADING = "mb-4 text-[22px] leading-tight font-semibold tracking-tight";

const COMPACT = "flex min-h-18 min-w-0 items-center gap-2.5 px-3 py-2.5 leading-snug";

/** id null: practice without a position */
export default function PositionPage({
  id,
  interviewer,
}: {
  id: string | null;
  /** Chosen when it opens */
  interviewer?: string;
}) {
  const { library } = useApp();
  const position = library.positions.find((p) => p.id === id) ?? null;
  if (library.error || !library.loaded || (id !== null && !position)) {
    return (
      <>
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-4 sm:px-12">
          <BackLink to={{ page: "home" }}>Positions</BackLink>
          {library.error ? (
            <LoadFailed message={library.error} onRetry={library.retry} />
          ) : library.loaded ? (
            <Notice title="This position isn't here any more">
              It may have been renamed or removed.
            </Notice>
          ) : (
            <Loading />
          )}
        </main>
      </>
    );
  }
  return <Setup key={`${id}/${interviewer}`} position={position} initial={interviewer} />;
}

const LINK = "min-h-11 inline-flex items-center font-semibold underline underline-offset-[3px]";

function Setup({ position, initial }: { position: PositionItem | null; initial?: string }) {
  const { library, settings } = useApp();
  const { interviewers, positions } = library;
  const left = useAllowance();
  const id = position?.id ?? null;
  const [chosen, setChosen] = useState(initial ?? null);
  const [error, setError] = useState<string | null>(null);
  const lengthField = useRef<HTMLInputElement>(null);

  const sessions = library.sessions.filter((s) => s.position === id);
  const tip = useTip(sessions);
  const available = interviewersFor(interviewers, positions, id);
  const interviewer =
    available.find((i) => i.id === chosen) ?? suggestInterviewer(available, sessions);
  const label = position
    ? positionLabel(position)
    : { primary: "No position", secondary: "Practice with just your resume" };
  const archived = position?.status === "archived";
  // The others are on the Feedback tab
  const reviewed = sessions.filter(
    (s) => s.score !== null || s.scoreStatus === "scoring" || s.scoreStatus === "failed",
  );

  async function changeStatus(status: PositionItem["status"]) {
    if (!id) return;
    setError(null);
    try {
      await setStatus("positions", id, status);
      await library.reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const start = (
    <StartButtons
      interviewer={interviewer?.id}
      position={id}
      disabled={left?.usedUp}
      lengthField={lengthField}
    />
  );
  const choices = interviewer && (
    <>
      <LengthButtons
        value={cutLength(settings.length, left?.minutes ?? null)}
        lengths={settings.lengths}
        max={maxMinutes(left?.minutes ?? null)}
        field={lengthField}
        onChange={settings.setLength}
      />
      <div className="grid grid-cols-2 gap-2">
        <VoicePicker
          boxed
          value={settings.voiceFor(interviewer.id, interviewers)}
          onChange={(v) => settings.setVoice(interviewer.id, v)}
        />
        <OrbPicker
          orb={settings.orbFor(interviewer.id, interviewers)}
          matchesVoice={!settings.hasOwnOrb(interviewer.id)}
          onChange={(orb) => settings.setOrb(interviewer.id, orb)}
        />
      </div>
      {left && !left.usedUp && <p className="text-[15px] text-muted-foreground">{left.text}</p>}
      <MicHint />
    </>
  );
  const links = id && (
    <>
      <a href={hrefFor({ page: "job", id, from: "position" })} className={LINK}>
        Job description
      </a>
      {!archived && (
        <button type="button" onClick={() => changeStatus("archived")} className={LINK}>
          Archive
        </button>
      )}
    </>
  );

  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-[1056px] flex-1 flex-col gap-6 px-6 pt-4 pb-8 sm:px-12 sm:pt-6 sm:pb-14">
        <div>
          <BackLink to={{ page: "home" }}>Positions</BackLink>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-3">
            <span
              className={cn(
                "flex size-15 shrink-0 items-center justify-center rounded-2xl",
                id ? tintFor(id) : NO_TINT,
              )}
            >
              {interviewer && <Ring voice={settings.orbFor(interviewer.id, interviewers)} />}
            </span>
            <div className="min-w-0 grow basis-[min-content]">
              <h1 className="text-[28px] leading-tight font-semibold tracking-tight wrap-break-word">
                {label.primary}
              </h1>
              <p className="wrap-break-word">{label.secondary}</p>
            </div>
            <div className="flex shrink-0 gap-6 max-sm:hidden">{links}</div>
          </div>
        </div>

        <StartError />
        {left?.usedUp && !archived && <Notice title="No time left">{left.text}</Notice>}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {archived ? (
          <Notice
            title="This position is archived"
            action={
              <Button variant="dark" size="sm" onClick={() => changeStatus("active")}>
                Restore
              </Button>
            }
          >
            Restore it to practice for it again. Its sessions are still here.
          </Notice>
        ) : (
          tip && (
            <p className="rounded-2xl bg-panel px-5 py-4 wrap-anywhere">
              <span className="font-semibold">Work on next:</span> {tip}
            </p>
          )
        )}

        <div className="lg:flex lg:items-start lg:gap-14">
          <div className="flex min-w-0 flex-1 flex-col gap-8">
            {!archived && (
              <>
                <section>
                  <h2 className={cn(HEADING, "mb-1")}>Choose an interviewer</h2>
                  <p className="mb-4 text-muted-foreground">
                    They decide what you're asked and how you're scored.
                  </p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {available.map((i) => {
                      const score = latestScore(sessions, i.id);
                      const untried =
                        (i.name && i.title) ||
                        (isOwnVersion(i, interviewers) ? "Your version" : "Not tried yet");
                      return (
                        <button
                          key={i.id}
                          type="button"
                          aria-pressed={i.id === interviewer?.id}
                          onClick={() => setChosen(i.id)}
                          className={cn(cardClass(i.id === interviewer?.id), COMPACT)}
                        >
                          <Ring
                            voice={settings.orbFor(i.id, interviewers)}
                            className="size-8 max-[22rem]:hidden"
                          />
                          <span className="min-w-0 hyphens-auto wrap-anywhere">
                            <span className="line-clamp-2 font-semibold">{shortName(i)}</span>
                            <span className="line-clamp-2 text-[15px] text-muted-foreground">
                              {score !== null
                                ? `Last score ${score}`
                                : hasPracticed(sessions, i.id)
                                  ? "No score yet"
                                  : untried}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                    <a
                      href={hrefFor({ page: "new-interviewer", position: id })}
                      className={cn(COMPACT, "rounded-2xl bg-panel font-semibold hover:bg-accent")}
                    >
                      <Plus className="mx-1.5 size-5 shrink-0 max-[22rem]:hidden" aria-hidden />
                      Add an interviewer
                    </a>
                  </div>
                </section>
                <section className="flex flex-col gap-3 lg:hidden">
                  <h2 className={cn(HEADING, "mb-1")}>Length</h2>
                  {choices}
                </section>
                {interviewer && (
                  // Right under the interviewers, except on a phone, where the length comes first
                  <div className="lg:-mt-5">
                    <ChosenInterviewer interviewer={interviewer} position={id} />
                  </div>
                )}
              </>
            )}
            {reviewed.length > 0 && (
              <section>
                <h2 className={HEADING}>Past feedback</h2>
                <SessionList sessions={reviewed} />
              </section>
            )}
            <div className="flex gap-6 empty:hidden sm:hidden">{links}</div>
          </div>

          {!archived && (
            <aside className="sticky top-6 hidden w-[380px] shrink-0 flex-col gap-4 rounded-3xl p-6 shadow-lifted lg:flex dark:bg-card">
              <h2
                aria-live="polite"
                className="text-[22px] leading-tight font-semibold wrap-anywhere"
              >
                {interviewer && shortName(interviewer)}
              </h2>
              {choices}
              {start}
            </aside>
          )}
        </div>
      </main>

      {!archived && (
        <div className="sticky bottom-(--tabs) z-10 border-t bg-background px-6 pt-3 pb-[max(0.75rem,var(--edge))] sm:px-12 lg:hidden">
          {start}
        </div>
      )}
    </>
  );
}
