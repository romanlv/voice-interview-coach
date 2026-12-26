import { useState } from "react";
import { cn } from "@/lib/utils";
import type { SessionItem } from "../features/api/library.ts";
import { useApp } from "../hooks/useApp";
import { shortDate } from "../lib/format";
import { interviewerName, positionName } from "../lib/library";
import { hrefFor } from "../lib/router";
import { Ring } from "./OrbArt";
import { Button } from "./ui/button";

const scoreText = (s: SessionItem) => {
  if (s.score !== null) return `${s.score}/10`;
  if (s.scoreStatus === "too_short") return "Too short";
  return s.scoreStatus === "scoring" ? "Scoring..." : "No score";
};

interface SessionListProps {
  sessions: SessionItem[];
  /** On the Feedback tab: also says which position each one was for */
  from?: "feedback" | "filtered";
  /** How many before "Show all" */
  first?: number;
}

export function SessionList({ sessions, from, first = 6 }: SessionListProps) {
  const { library, settings } = useApp();
  const [all, setAll] = useState(false);
  const shown = all ? sessions : sessions.slice(0, first);
  return (
    <>
      <ul className="flex flex-col gap-6">
        {shown.map((s) => {
          const who = interviewerName(library.interviewers, s.interviewer);
          return (
            <li key={s.name} className="min-w-0">
              <a
                href={hrefFor({
                  page: "session",
                  name: s.name,
                  view: "feedback",
                  from,
                })}
                className="flex items-start gap-3.5"
              >
                <Ring
                  voice={settings.orbFor(s.interviewer ?? "", library.interviewers)}
                  className="size-11"
                />
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="block truncate font-semibold">
                    {from ? `${positionName(library.positions, s.position)}, ${who}` : who}
                  </span>
                  <span className="block truncate text-[15px] text-muted-foreground">
                    {[shortDate(s.date), s.mode].filter(Boolean).join(", ")}
                  </span>
                  {s.summaryText && (
                    <span className="mt-0.5 line-clamp-3 wrap-anywhere">{s.summaryText}</span>
                  )}
                </span>
                <span
                  className={cn(
                    "shrink-0",
                    s.score === null ? "text-muted-foreground" : "font-semibold",
                  )}
                >
                  {scoreText(s)}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {!all && sessions.length > first && (
        <Button variant="link" size="inline" className="mt-5" onClick={() => setAll(true)}>
          Show all {sessions.length}
        </Button>
      )}
    </>
  );
}
