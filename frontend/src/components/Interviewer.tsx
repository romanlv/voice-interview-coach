import { useState } from "react";
import type { InterviewerItem } from "../features/api/library.ts";
import { useApp } from "../hooks/useApp";
import { useLoad } from "../hooks/useLoad";
import { fullName, interviewerName, shortName } from "../lib/library";
import { hrefFor, type Route } from "../lib/router";
import { CriteriaList, readInterviewer } from "./Criteria";
import { Markdown } from "./Markdown";
import { LoadFailed } from "./Page";
import { SmoothHeight } from "./SmoothHeight";

/** Everything the panel shows, so it can change in one go */
async function readAll(interviewer: InterviewerItem) {
  const { id, kind, basedOn } = interviewer;
  const standard = kind === "specific" ? basedOn : id;
  const [own, base] = await Promise.all([
    kind === "specific" ? readInterviewer(id) : null,
    standard ? readInterviewer(standard) : null,
  ]);
  const mine = Boolean(own?.criteria.length);
  return {
    interviewer,
    description: own?.description ?? null,
    mine,
    list: (mine ? own?.criteria : base?.criteria) ?? [],
    standard,
  };
}

/** Who was chosen for an interview, and what that means for the score */
export function ChosenInterviewer({
  interviewer,
  position,
}: {
  interviewer: InterviewerItem;
  /** The page it is on, null for practice */
  position: string | null;
}) {
  const { interviewers } = useApp().library;
  const { data, error, reload } = useLoad(() => readAll(interviewer), interviewer.id);
  // The one before stays until the new one is there: an empty panel would make the page jump
  const [last, setLast] = useState(data);
  if (data && data !== last) setLast(data);
  const shown = error ? null : (data ?? last);
  const who = shown?.interviewer ?? interviewer;
  const person = who.kind === "specific";
  const change: Route = person
    ? { page: "interviewer", id: who.id, editFor: position }
    : { page: "new-interviewer", position, basedOn: who.id };
  return (
    <SmoothHeight>
      <div aria-busy={!data && !error} className="flex flex-col gap-4 rounded-[20px] bg-panel p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-x-4">
            <h3 className="font-semibold wrap-break-word">{fullName(who)}</h3>
            <a
              href={hrefFor(change)}
              aria-label={person ? `Edit ${shortName(who)}` : undefined}
              // Coming back shows the same one chosen
              onClick={() =>
                history.replaceState(
                  null,
                  "",
                  hrefFor({ page: "position", id: position, interviewer: who.id }),
                )
              }
              className="-my-1.5 flex min-h-11 items-center font-semibold underline underline-offset-[3px]"
            >
              {person ? "Edit" : "Make your own version"}
            </a>
          </div>
          {who.focus && <p className="text-muted-foreground">{who.focus}</p>}
          {shown?.description && (
            <div className="mt-1 line-clamp-6">
              <Markdown>{shown.description}</Markdown>
            </div>
          )}
          {shown?.description === "" && (
            <p className="text-muted-foreground">No description yet.</p>
          )}
        </div>
        {error && <LoadFailed message={error} onRetry={reload} />}
        {shown && (
          <CriteriaList
            list={shown.list}
            mine={shown.mine}
            name={shown.standard && interviewerName(interviewers, shown.standard)}
          />
        )}
      </div>
    </SmoothHeight>
  );
}
