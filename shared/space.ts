// What only the online version has: private spaces, their links and limits

/** Online, a space is one person. Requests use this instead of their name. */
export const ONLINE_CANDIDATE = "me";

export type AppConfig = { mode: "local" } | OnlineConfig;

export interface OnlineConfig {
  mode: "online";
  /** False when only people who already have a link can use the app */
  newSpaces: boolean;
  /** Null when the bot check is off */
  turnstileSiteKey: string | null;
  /** How to reach whoever runs this copy: an email or web address, or plain text */
  contact: string | null;
  /** Null means no limit */
  limits: {
    resumeChars: number | null;
    jobChars: number | null;
    interviewerChars: number | null;
    /** Jobs and interviewers together, archived ones included */
    savedFiles: number | null;
  };
}

/** POST /api/space */
export interface NewSpaceRequest {
  /** Only for display, in any alphabet */
  name: string;
  resume: string;
  /** From the bot check, if it is on */
  turnstileToken?: string;
}

/** GET /api/space */
export interface SpaceInfo {
  name: string;
  /** Whole minutes; null means no limit */
  minutesLeft: number | null;
  /** Interviews that can still be started; null means no limit */
  startsLeft: number | null;
}

/** The private link: GET /api/link, and the answer to creating a space or deleting its data */
export interface LinkResponse {
  link: string;
}

/** POST /api/link opens a space on this device */
export interface OpenLinkRequest {
  /** What follows "#" in the link */
  link: string;
  /** Needed when this device already has another space */
  switch?: boolean;
}

/** POST /api/files/positions or /api/files/interviewers; the answer is { id } */
export interface NewFileRequest {
  /** Shown when the text has no title or name of its own */
  name: string;
  content: string;
}

/** Carries the bot check of POST /api/resume-file, whose body is the file itself */
export const BOT_CHECK_HEADER = "X-Bot-Check";

/** Online, every failed request has one of these next to its message: { error, code } */
export type ErrorCode =
  | "bad_request"
  | "not_found"
  | "read_only"
  | "no_space"
  | "bad_link"
  | "other_space"
  | "has_space"
  | "closed"
  | "bot_check_failed"
  | "bot_check_down"
  | "too_long"
  | "too_many_files"
  /** The uploaded file isn't a resume that can be read */
  | "bad_file"
  /** The link has no job ad that can be read */
  | "bad_job_link"
  | "already_exists"
  /** Less than a minute left */
  | "no_minutes"
  | "no_starts"
  /** A call is running, perhaps on another device */
  | "call_running"
  /** "Try again" was already used, or nothing failed */
  | "no_retry"
  /** This session was already used, replaced by a newer start or deleted */
  | "session_over"
  /** The voice service or the model isn't answering */
  | "voice_down"
  | "model_down"
  /** The demo has used up its credit */
  | "no_credit"
  | "server_error";
