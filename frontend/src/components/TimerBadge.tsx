import { Clock, Minus, Plus, X } from "lucide-react";
import { useState } from "react";
import { formatTime, remainingSeconds, timerColor } from "../lib/session-time";

const MIN_DURATION_MINUTES = 5;
const DURATION_STEP_MINUTES = 5;

interface TimerBadgeProps {
  elapsedSeconds: number;
  durationMinutes: number | null;
  onDurationChange: (durationMinutes: number | null) => void;
}

/** Countdown (or elapsed time with no limit) that opens a popover to adjust the limit. */
export default function TimerBadge({
  elapsedSeconds,
  durationMinutes,
  onDurationChange,
}: TimerBadgeProps) {
  const [open, setOpen] = useState(false);
  const remaining = remainingSeconds(elapsedSeconds, durationMinutes);

  function adjust(delta: number) {
    // Never move the limit into the past or less than a minute ahead
    const minAllowed = Math.max(MIN_DURATION_MINUTES, Math.ceil(elapsedSeconds / 60) + 1);
    // With no limit yet, step from the current minute
    const current = durationMinutes ?? Math.floor(elapsedSeconds / 60) + 1;
    onDurationChange(Math.max(minAllowed, current + delta));
  }

  function removeLimit() {
    onDurationChange(null);
    setOpen(false);
  }

  return (
    <div className="absolute left-1/2 top-4 z-30 -translate-x-1/2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-card/90 px-3 py-1.5 text-sm font-mono backdrop-blur-sm transition hover:bg-white/10 ${timerColor(remaining)}`}
      >
        <Clock className="h-3.5 w-3.5" />
        {formatTime(remaining ?? elapsedSeconds)}
        {remaining === null && (
          <span className="text-[10px] text-muted-foreground ml-1">elapsed</span>
        )}
      </button>

      {open && (
        <div className="absolute top-full mt-2 left-1/2 -translate-x-1/2 w-48 rounded-xl border border-white/[0.06] bg-card/95 p-3 shadow-2xl backdrop-blur-xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Adjust Duration</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-muted-foreground hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => adjust(-DURATION_STEP_MINUTES)}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06] text-muted-foreground transition hover:bg-white/10 hover:text-white"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="text-sm font-medium min-w-[4rem] text-center">
              {durationMinutes ? `${durationMinutes} min` : "No limit"}
            </span>
            <button
              type="button"
              onClick={() => adjust(DURATION_STEP_MINUTES)}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06] text-muted-foreground transition hover:bg-white/10 hover:text-white"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          {durationMinutes !== null && (
            <button
              type="button"
              onClick={removeLimit}
              className="mt-2 w-full text-center text-[10px] text-muted-foreground hover:text-white transition"
            >
              Remove limit
            </button>
          )}
        </div>
      )}
    </div>
  );
}
