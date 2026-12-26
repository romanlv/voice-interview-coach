import type { HistoryMessage } from "./session-params.ts";

const MIN_ANSWERS = 2;
const MIN_WORDS = 40;
/** One long answer after the introduction can be enough */
const MIN_WORDS_FOR_ONE_ANSWER = 150;

/**
 * Whether a call has too little to judge, so it gets no score and leaves the coach's notes alone.
 * The reply to the greeting doesn't count as an answer, but its words count.
 */
export function isTooShort(history: HistoryMessage[]): boolean {
  let turns = 0;
  let words = 0;
  let answering = false;
  for (const { role, content } of history) {
    // App events, such as a nudge, don't end the candidate's turn
    if (role === "assistant") answering = false;
    if (role !== "user" || !content.trim()) continue;
    if (!answering) turns++;
    answering = true;
    words += content.trim().split(/\s+/).length;
  }
  return words < (turns - 1 < MIN_ANSWERS ? MIN_WORDS_FOR_ONE_ANSWER : MIN_WORDS);
}
