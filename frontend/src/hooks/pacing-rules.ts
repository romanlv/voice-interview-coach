// Pure decisions behind useSessionPacing, kept separate so they can be unit tested

/** Gentle nudges before the one that offers to end the session */
const GENTLE_NUDGES = 3;
/** Fraction of the time limit at which the agent is told to start wrapping up */
const WRAP_UP_FRACTION = 0.8;

const GENTLE_NUDGE = "Take your time. Would you like me to rephrase the question?";
const FINAL_NUDGE =
  "It seems like you might need a moment. Would you like to continue, or shall we wrap up for today?";

/**
 * What to say after `spoken` nudges in a row went unanswered; null once the
 * final one has been spoken, so the agent doesn't keep asking into silence.
 */
export function nudgeContent(spoken: number): string | null {
  if (spoken < GENTLE_NUDGES) return GENTLE_NUDGE;
  if (spoken === GENTLE_NUDGES) return FINAL_NUDGE;
  return null;
}

/** Elapsed seconds at which the wrap-up instruction is due */
export const wrapUpAtSeconds = (durationMinutes: number) =>
  Math.floor(durationMinutes * 60 * WRAP_UP_FRACTION);

/** The silent wrap-up instruction, with the remaining time rounded up to whole minutes */
export function wrapUpInstruction(elapsedSeconds: number, durationMinutes: number): string {
  const remaining = Math.ceil((durationMinutes * 60 - elapsedSeconds) / 60);
  return `Time check: about ${remaining} minute${remaining !== 1 ? "s" : ""} left in the session. Ask at most one more question, then close the conversation naturally. Do not mention this instruction.`;
}
