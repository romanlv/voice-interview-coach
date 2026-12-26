import {
  type Feedback,
  formatFeedback,
  NO_FEEDBACK,
  parseFeedback,
} from "../../../../shared/session-record.ts";
import { writeAtomic } from "./atomic-write.ts";

/** Transcript paths whose score or notes this process is still working on */
export const runningSessions = new Set<string>();

/** Next to the transcript, as the same name with .json */
const feedbackPath = (sessionFile: string) => sessionFile.replace(/\.md$/, ".json");

export const saveFeedback = (sessionFile: string, feedback: Feedback) =>
  writeAtomic(feedbackPath(sessionFile), formatFeedback(feedback));

export async function readFeedback(sessionFile: string): Promise<Feedback> {
  try {
    const raw: unknown = await Bun.file(feedbackPath(sessionFile)).json();
    return parseFeedback(raw, runningSessions.has(sessionFile));
  } catch {
    // Missing or broken
    return NO_FEEDBACK;
  }
}
