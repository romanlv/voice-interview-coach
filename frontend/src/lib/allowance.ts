import type { SpaceInfo } from "../../../shared/space.ts";
import { plural } from "./format";

/** What is left to use online, for the start of a call. Null when there is no limit. */
export function allowance(
  space: SpaceInfo | null,
): { text: string; usedUp: boolean; minutes: number | null } | null {
  // Loosely compared: an older server doesn't send them
  const minutes = space?.minutesLeft ?? null;
  const starts = space?.startsLeft ?? null;
  if ((minutes !== null && minutes < 1) || (starts !== null && starts < 1)) {
    return {
      text: "You've used all your time in this demo. You can still read your sessions and feedback.",
      usedUp: true,
      minutes,
    };
  }
  const parts = [
    minutes !== null && plural(minutes, "minute"),
    // Only worth a mention when it's what will stop them
    starts !== null && starts <= 3 && plural(starts, "interview"),
  ].filter(Boolean);
  return parts.length
    ? { text: `${parts.join(" and ")} left in this demo`, usedUp: false, minutes }
    : null;
}
