import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { type CaptionState, captionAt, captionTimes, lastSentence } from "../lib/captions";

/**
 * What is said, a sentence at a time. While the person answers, the question stays above. Not a
 * live region: a screen reader would talk over the call.
 */
export function Captions({
  captions,
  speaking,
  interviewer,
  playedTime,
}: {
  captions: CaptionState;
  speaking: boolean;
  interviewer: string;
  playedTime: () => number;
}) {
  const { reply, end, asked, answer } = captions;
  const times = useMemo(() => captionTimes({ reply, end }), [reply, end]);
  const [now, setNow] = useState("");
  useEffect(() => {
    if (!speaking) return;
    const show = () => setNow(captionAt(times, playedTime()));
    show();
    const timer = setInterval(show, 100);
    return () => {
      clearInterval(timer);
      setNow("");
    };
  }, [speaking, times, playedTime]);

  if (speaking) return now && <Caption name={interviewer} text={now} />;
  return (
    <div className="flex flex-col gap-3.5">
      {asked && <Caption name={interviewer} text={asked} half={answer !== ""} />}
      {answer && <Caption name="You" text={lastSentence(answer)} half />}
    </div>
  );
}

/** Too long for its place ends in "…"; the transcript has all of it */
function Caption({ name, text, half }: { name: string; text: string; half?: boolean }) {
  return (
    <div>
      <div className="truncate text-[15px] leading-[21px] text-muted-foreground">{name}</div>
      <p
        className={cn(
          "text-xl leading-7 font-medium wrap-anywhere sm:text-2xl sm:leading-[34px]",
          // Less on a phone held sideways
          half
            ? "line-clamp-3 sm:line-clamp-2 [@media(max-height:30rem)]:line-clamp-1"
            : "line-clamp-7 sm:line-clamp-5 [@media(max-height:30rem)]:line-clamp-3",
        )}
      >
        {text}
      </p>
    </div>
  );
}
