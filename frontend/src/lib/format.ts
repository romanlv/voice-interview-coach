const sameYear = (d: Date) => d.getFullYear() === new Date().getFullYear();

/** "Dec 11", with the year when it isn't this one */
export function shortDate(iso: string | null): string {
  if (!iso) return "No date";
  const date = new Date(iso);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: sameYear(date) ? undefined : "numeric",
  });
}

export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export const lengthLabel = (minutes: number | null) => (minutes ? `${minutes} min` : "No limit");

/** "11 min left", then seconds in the last minute; time passed when there is no limit */
export function clockLabel(elapsedSeconds: number, durationMinutes: number | null): string {
  if (!durationMinutes) return `${Math.floor(elapsedSeconds / 60)} min so far`;
  const left = Math.max(0, durationMinutes * 60 - elapsedSeconds);
  return left < 60 ? `${left} sec left` : `${Math.ceil(left / 60)} min left`;
}
