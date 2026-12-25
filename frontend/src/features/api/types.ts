// Wire format; mirrors backend/src/features/session/params.ts and backend/src/features/llm/output.ts

export type Mode = "practice" | "interview";
export type EndReason = "user" | "time" | "dropped";

export interface HistoryMessage {
  role: string;
  content: string;
}

export interface SessionSummary {
  score: number;
  strengths: string[];
  needsWork: string[];
  nextSteps: string[];
  summary: string;
}

/** Fields both the prompt and session-end requests carry */
export interface SessionParams {
  candidate: string;
  interviewer: string;
  position?: string;
  /** Job description pasted in place of a saved position */
  positionDescription?: string;
  mode: Mode;
}
