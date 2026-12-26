import { MAX_FILE_CHARS } from "../../../shared/file-params.ts";
import type { OnlineConfig } from "../features/api/space.ts";

/** The most characters a text may have. Online, each kind has its own limit. */
export function charLimit(
  config: OnlineConfig | undefined,
  kind: "resume" | "position" | "interviewer",
): number {
  const { limits } = config ?? {};
  const limit = {
    resume: limits?.resumeChars,
    position: limits?.jobChars,
    interviewer: limits?.interviewerChars,
  }[kind];
  return limit ?? MAX_FILE_CHARS;
}
