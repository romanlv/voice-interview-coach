/** m:ss */
export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** Seconds left before the limit, or null when there is no limit */
export function remainingSeconds(elapsedSeconds: number, durationMinutes: number | null) {
  return durationMinutes ? Math.max(0, durationMinutes * 60 - elapsedSeconds) : null;
}

export function timerColor(remaining: number | null): string {
  if (remaining === null) return "text-muted-foreground";
  if (remaining <= 60) return "text-red-400";
  if (remaining <= 300) return "text-amber-400";
  return "text-muted-foreground";
}
