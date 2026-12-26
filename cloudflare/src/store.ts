import type { CallState } from "../../shared/call.ts";
import type { DocumentStatus, TextFile } from "../../shared/documents.ts";
import { setFacts } from "../../shared/facts.ts";
import { type SessionSummary, toSessionSummary } from "../../shared/output.ts";
import type { EndReason, HistoryMessage, Mode } from "../../shared/session-params.ts";
import {
  type NotesStatus,
  type ScoreStatus,
  type SessionRecord,
  toSessionRecord,
} from "../../shared/session-record.ts";
import { isTooShort } from "../../shared/too-short.ts";
import { formatTranscript, sessionName } from "../../shared/transcript.ts";

// One space's tables. Every method is synchronous, so nothing else runs between its steps.

const SCHEMA = `
CREATE TABLE space (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  secret_hash BLOB NOT NULL,
  seconds_used REAL NOT NULL DEFAULT 0,
  starts_used INTEGER NOT NULL DEFAULT 0,
  free_retries_used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  time_zone TEXT NOT NULL,
  interviewer TEXT NOT NULL,
  interviewer_label TEXT NOT NULL,
  position TEXT,
  job_title TEXT,
  job_text TEXT,
  mode TEXT NOT NULL,
  voice TEXT NOT NULL,
  limit_minutes INTEGER,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  seconds_used REAL NOT NULL DEFAULT 0,
  voice_prompt TEXT,
  status TEXT NOT NULL,
  end_reason TEXT,
  score_status TEXT,
  notes_status TEXT,
  score_attempts INTEGER NOT NULL DEFAULT 0,
  notes_attempts INTEGER NOT NULL DEFAULT 0,
  retried INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER NOT NULL DEFAULT 0,
  feedback TEXT
);
CREATE TABLE lines (
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  role TEXT NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (session_id, seq)
) WITHOUT ROWID;
`;

/** An interview before it has a transcript */
export interface NewSession {
  timeZone: string;
  interviewer: string;
  interviewerLabel: string;
  position: string | null;
  jobTitle: string | null;
  jobText: string | null;
  mode: Mode;
  voice: string;
  limitMinutes: number | null;
}

/** Starts given back in a space's whole life, because a failed one may have cost a paid answer */
const MAX_FREE_RETRIES = 3;

/** What follows a call, in this order */
export type JobStep = "score" | "notes";

/** The next step for a finished session */
export interface Job {
  id: string;
  name: string;
  interviewer: string;
  position: string | null;
  mode: Mode;
  step: JobStep;
  /** Model requests already made for this step */
  attempts: number;
  dueAt: number;
}

/** What a visitor adds any number of; each has its own random id */
export type AddedKind = "position" | "interviewer";
/** What a space has one of */
export type SingleKind = "resume" | "notes" | "previous_notes";

export interface SavedFile extends TextFile {
  /** Shown when the text has no title or name of its own */
  name: string;
}

type SessionRow = {
  id: string;
  name: string;
  interviewer: string;
  interviewer_label: string;
  position: string | null;
  job_title: string | null;
  job_text: string | null;
  mode: Mode;
  limit_minutes: number | null;
  started_at: number;
  ended_at: number | null;
  end_reason: EndReason | null;
  score_status: ScoreStatus | null;
  notes_status: NotesStatus | null;
  feedback: string | null;
  retried: number;
};

const parseSummary = (feedback: string | null): SessionSummary | null =>
  feedback === null ? null : toSessionSummary(JSON.parse(feedback));

export class SpaceStore {
  readonly #storage: DurableObjectStorage;
  readonly #sql: SqlStorage;

  constructor(storage: DurableObjectStorage) {
    this.#storage = storage;
    this.#sql = storage.sql;
  }

  /** Keeps each value next to its column. The names go into the SQL, so they must come from code. */
  #insert(table: "documents" | "sessions", row: Record<string, SqlStorageValue>): void {
    const columns = Object.keys(row);
    this.#sql.exec(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      ...Object.values(row),
    );
  }

  /** Tables exist only after create(), so asking about a made-up id stores nothing. */
  exists(): boolean {
    const tables = this.#sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'space'").toArray();
    return tables.length > 0;
  }

  create(secretHash: ArrayBuffer, name: string, resume: string): void {
    this.#storage.transactionSync(() => {
      this.#sql.exec(SCHEMA);
      this.#sql.exec("INSERT INTO space (id, name, secret_hash) VALUES (1, '', ?)", secretHash);
      this.fill(name, resume);
    });
  }

  /** Name and resume of a new space, or of one whose data was deleted */
  fill(name: string, resume: string): void {
    this.#storage.transactionSync(() => {
      this.#sql.exec("UPDATE space SET name = ?", name);
      this.saveSingle("resume", resume);
    });
  }

  hasSecret(hash: ArrayBuffer): boolean {
    if (!this.exists()) return false;
    const [row] = this.#sql.exec<{ secret_hash: ArrayBuffer }>("SELECT secret_hash FROM space");
    return !!row && crypto.subtle.timingSafeEqual(row.secret_hash, hash);
  }

  /** "" once the data has been deleted */
  spaceName(): string {
    return this.#sql.exec<{ name: string }>("SELECT name FROM space").one().name;
  }

  /** Erases everything except the usage counters, and ends every old link. */
  deleteData(newSecretHash: ArrayBuffer): void {
    this.#storage.transactionSync(() => {
      for (const table of ["documents", "sessions", "lines"]) {
        this.#sql.exec(`DELETE FROM ${table}`);
      }
      this.#sql.exec("UPDATE space SET name = '', secret_hash = ?", newSecretHash);
    });
  }

  /** Counts an uploaded file, unless the space has used them all. Deleting the data keeps the count. */
  takeUpload(max: number | null): boolean {
    // Not a column of `space`: tables that already exist can't get new ones yet
    const used = this.#storage.kv.get<number>("resume_uploads") ?? 0;
    if (max !== null && used >= max) return false;
    this.#storage.kv.put("resume_uploads", used + 1);
    return true;
  }

  // --- Files ---

  single(kind: SingleKind): string | null {
    return this.#text(kind, kind);
  }

  saveSingle(kind: SingleKind, text: string): void {
    this.#sql.exec(
      "INSERT INTO documents (id, kind, name, text) VALUES (?1, ?1, '', ?2) ON CONFLICT (id) DO UPDATE SET text = ?2",
      kind,
      text,
    );
  }

  files(kind: AddedKind): SavedFile[] {
    return this.#sql
      .exec<{ id: string; name: string; content: string }>(
        "SELECT id, name, text AS content FROM documents WHERE kind = ?",
        kind,
      )
      .toArray();
  }

  file(kind: AddedKind, id: string): string | null {
    return this.#text(kind, id);
  }

  /** Jobs and interviewers together, archived ones included */
  fileCount(): number {
    return this.#sql
      .exec<{ n: number }>(
        "SELECT COUNT(*) AS n FROM documents WHERE kind IN ('position', 'interviewer')",
      )
      .one().n;
  }

  addFile(kind: AddedKind, name: string, text: string): string {
    const id = crypto.randomUUID();
    this.#insert("documents", { id, kind, name, text });
    return id;
  }

  /** False if there is no such file */
  replaceFile(kind: AddedKind, id: string, text: string): boolean {
    const { rowsWritten } = this.#sql.exec(
      "UPDATE documents SET text = ? WHERE id = ? AND kind = ?",
      text,
      id,
      kind,
    );
    return rowsWritten > 0;
  }

  /** False if there is no such file */
  setFileStatus(kind: AddedKind, id: string, status: DocumentStatus): boolean {
    const text = this.file(kind, id);
    return text !== null && this.replaceFile(kind, id, setFacts(text, { status }));
  }

  #text(kind: string, id: string): string | null {
    const [row] = this.#sql.exec<{ text: string }>(
      "SELECT text FROM documents WHERE id = ? AND kind = ?",
      id,
      kind,
    );
    return row?.text ?? null;
  }

  // --- Interviews: preparing -> ready -> connecting -> live -> ended ---

  usage(): { seconds: number; starts: number } {
    return this.#sql
      .exec<{ seconds: number; starts: number }>(
        "SELECT seconds_used AS seconds, starts_used AS starts FROM space",
      )
      .one();
  }

  hasLiveSession(): boolean {
    return this.#sql.exec("SELECT 1 FROM sessions WHERE status = 'live'").toArray().length > 0;
  }

  /** Counts a start, and replaces one that never became a call. */
  addSession(s: NewSession): string {
    const id = crypto.randomUUID();
    this.#storage.transactionSync(() => {
      this.#sql.exec("DELETE FROM sessions WHERE status NOT IN ('live', 'ended')");
      // The real name needs the time at which the call starts
      this.#insert("sessions", {
        id,
        name: id,
        time_zone: s.timeZone,
        interviewer: s.interviewer,
        interviewer_label: s.interviewerLabel,
        position: s.position,
        job_title: s.jobTitle,
        job_text: s.jobText,
        mode: s.mode,
        voice: s.voice,
        limit_minutes: s.limitMinutes,
        started_at: Date.now(),
        status: "preparing",
      });
      this.#sql.exec("UPDATE space SET starts_used = starts_used + 1");
    });
    return id;
  }

  /**
   * Removes a start that failed on our side. A few of them in a space's life aren't counted, and
   * neither is one that is known to have cost nothing.
   */
  undoSession(id: string, { costNothing = false } = {}): void {
    this.#storage.transactionSync(() => {
      if (!this.removeSession(id)) return;
      if (costNothing) {
        this.#sql.exec("UPDATE space SET starts_used = MAX(0, starts_used - 1)");
        return;
      }
      this.#sql.exec(
        `UPDATE space SET starts_used = starts_used - 1, free_retries_used = free_retries_used + 1
         WHERE free_retries_used < ? AND starts_used > 0`,
        MAX_FREE_RETRIES,
      );
    });
  }

  /** Only before it is a call */
  removeSession(id: string): boolean {
    const { rowsWritten } = this.#sql.exec(
      "DELETE FROM sessions WHERE id = ? AND status NOT IN ('live', 'ended')",
      id,
    );
    return rowsWritten > 0;
  }

  /** False if the session is gone: replaced by a newer start, or deleted */
  savePrompt(id: string, prompt: string): boolean {
    const { rowsWritten } = this.#sql.exec(
      "UPDATE sessions SET voice_prompt = ?, status = 'ready' WHERE id = ? AND status = 'preparing'",
      prompt,
      id,
    );
    return rowsWritten > 0;
  }

  /** What the call needs, once per session; null if it isn't waiting for its call */
  takeSession(id: string): { prompt: string; voice: string; limitMinutes: number | null } | null {
    const [row] = this.#sql
      .exec<{ prompt: string; voice: string; limitMinutes: number | null }>(
        `UPDATE sessions SET status = 'connecting' WHERE id = ? AND status = 'ready'
         RETURNING voice_prompt AS prompt, voice, limit_minutes AS limitMinutes`,
        id,
      )
      .toArray();
    return row ?? null;
  }

  /** The voice service is ready; false if the session is gone */
  beginSession(id: string): boolean {
    const [row] = this.#sql
      .exec<{ time_zone: string }>(
        "SELECT time_zone FROM sessions WHERE id = ? AND status = 'connecting'",
        id,
      )
      .toArray();
    if (!row) return false;
    const now = Date.now();
    const base = sessionName(now, row.time_zone);
    // Two calls can start in the same minute
    let name = base;
    for (let n = 2; this.#hasName(name); n++) name = `${base}-${n}`;
    this.#sql.exec(
      "UPDATE sessions SET status = 'live', name = ?, started_at = ? WHERE id = ?",
      name,
      now,
      id,
    );
    return true;
  }

  #hasName(name: string): boolean {
    return this.#sql.exec("SELECT 1 FROM sessions WHERE name = ?", name).toArray().length > 0;
  }

  addLine(id: string, role: HistoryMessage["role"], text: string): void {
    // Nothing is added if the data was deleted
    this.#sql.exec(
      `INSERT INTO lines (session_id, seq, role, text)
       SELECT id, (SELECT COALESCE(MAX(seq), 0) + 1 FROM lines WHERE session_id = ?1), ?2, ?3
       FROM sessions WHERE id = ?1`,
      id,
      role,
      text,
    );
  }

  /** Counts for the space even if the session's data was deleted */
  addSeconds(id: string, seconds: number): void {
    this.#storage.transactionSync(() => {
      this.#sql.exec("UPDATE space SET seconds_used = seconds_used + ?", seconds);
      this.#sql.exec(
        "UPDATE sessions SET seconds_used = seconds_used + ? WHERE id = ?",
        seconds,
        id,
      );
    });
  }

  /** Ends the live call; returns the saved session's name, or null if there was nothing to save. */
  endLiveSession(reason: EndReason): string | null {
    const [row] = this.#sql
      .exec<{ id: string; name: string }>("SELECT id, name FROM sessions WHERE status = 'live'")
      .toArray();
    if (!row) return null;
    const history = this.#history(row.id);
    if (history.length === 0) {
      this.#sql.exec("DELETE FROM sessions WHERE id = ?", row.id);
      return null;
    }
    // The saved seconds, not the clock: after a restart the call ended long before now
    this.#sql.exec(
      `UPDATE sessions SET status = 'ended', end_reason = ?, score_status = ?, due_at = ?,
        ended_at = started_at + CAST(seconds_used * 1000 AS INTEGER) WHERE id = ?`,
      reason,
      isTooShort(history) ? "too_short" : "scoring",
      Date.now(),
      row.id,
    );
    return row.name;
  }

  #history(id: string): HistoryMessage[] {
    return this.#sql
      .exec<{ role: string; content: string }>(
        "SELECT role, text AS content FROM lines WHERE session_id = ? ORDER BY seq",
        id,
      )
      .toArray();
  }

  /** Removes a start left waiting since before `time`, for example by a restart. */
  removeStaleStart(id: string, time: number): void {
    this.#sql.exec(
      "DELETE FROM sessions WHERE id = ? AND status NOT IN ('live', 'ended') AND started_at < ?",
      id,
      time,
    );
  }

  callState(id: string): CallState {
    const [row] = this.#sql
      .exec<{ name: string; status: string }>("SELECT name, status FROM sessions WHERE id = ?", id)
      .toArray();
    if (!row) return { state: "over", session: null };
    return row.status === "ended"
      ? { state: "saved", session: row.name }
      : { state: "running", session: null };
  }

  // --- Finished sessions ---

  /** Finished sessions, newest first */
  sessions(): SessionRecord[] {
    return this.#sql
      .exec<SessionRow>("SELECT * FROM sessions WHERE status = 'ended' ORDER BY started_at DESC")
      .toArray()
      .map((row) => this.#record(row));
  }

  session(name: string): SessionRecord | null {
    const [row] = this.#sql.exec<SessionRow>(
      "SELECT * FROM sessions WHERE status = 'ended' AND name = ?",
      name,
    );
    return row ? this.#record(row) : null;
  }

  #record(row: SessionRow): SessionRecord {
    const transcript = formatTranscript(
      {
        candidate: this.spaceName(),
        interviewer: row.interviewer_label,
        position: row.job_title ?? undefined,
        mode: row.mode,
        durationMinutes: row.limit_minutes ?? undefined,
        endReason: row.end_reason ?? "dropped",
        history: this.#history(row.id),
      },
      {
        startedAt: row.started_at,
        endedAt: row.ended_at ?? row.started_at,
        savedJob: row.job_text,
      },
    );
    const record = toSessionRecord(row.name, transcript, {
      scoreStatus: row.score_status,
      notesStatus: row.notes_status,
      summary: parseSummary(row.feedback),
    });
    // The transcript is for reading, so it has names where the app needs ids
    return {
      ...record,
      interviewer: row.interviewer,
      position: row.position,
      canRetry: record.canRetry && row.retried === 0,
    };
  }

  // --- Scoring and notes ---

  /** The oldest unfinished step, so the notes see the sessions in order */
  nextJob(): Job | null {
    const [row] = this.#sql
      .exec<Omit<Job, "step" | "attempts"> & Record<string, SqlStorageValue>>(
        `SELECT id, name, interviewer, position, mode, due_at AS dueAt, score_status,
           score_attempts, notes_attempts
         FROM sessions WHERE score_status = 'scoring' OR notes_status = 'updating'
         ORDER BY started_at LIMIT 1`,
      )
      .toArray();
    if (!row) return null;
    const { id, name, interviewer, position, mode, dueAt } = row;
    const step = row.score_status === "scoring" ? "score" : "notes";
    const attempts = Number(step === "score" ? row.score_attempts : row.notes_attempts);
    return { id, name, interviewer, position, mode, dueAt, step, attempts };
  }

  // These change nothing if the session is gone, so work finishing late can't bring data back

  /** Before each request, so that a restart can't lead to more of them */
  countAttempt(id: string, step: JobStep): void {
    this.#sql.exec(
      step === "score"
        ? "UPDATE sessions SET score_attempts = score_attempts + 1 WHERE id = ?"
        : "UPDATE sessions SET notes_attempts = notes_attempts + 1 WHERE id = ?",
      id,
    );
  }

  delayJob(id: string, dueAt: number): void {
    this.#sql.exec("UPDATE sessions SET due_at = ? WHERE id = ?", dueAt, id);
  }

  failJob(id: string, step: JobStep): void {
    this.#sql.exec(
      step === "score"
        ? "UPDATE sessions SET score_status = 'failed' WHERE id = ?"
        : "UPDATE sessions SET notes_status = 'failed' WHERE id = ?",
      id,
    );
  }

  /** The notes are next; false if the session is gone */
  saveScore(id: string, summary: SessionSummary): boolean {
    const { rowsWritten } = this.#sql.exec(
      `UPDATE sessions SET score_status = 'done', notes_status = 'updating', due_at = ?,
        feedback = ? WHERE id = ?`,
      Date.now(),
      JSON.stringify(summary),
      id,
    );
    return rowsWritten > 0;
  }

  /** "Try again", once per session; false if it was used or nothing failed */
  retryJob(name: string): boolean {
    const { rowsWritten } = this.#sql.exec(
      `UPDATE sessions SET retried = 1, due_at = ?,
        score_attempts = 0, notes_attempts = 0,
        notes_status = CASE WHEN score_status = 'done' THEN 'updating' END,
        score_status = CASE WHEN score_status = 'done' THEN 'done' ELSE 'scoring' END
       WHERE name = ? AND status = 'ended' AND retried = 0
        AND (score_status = 'failed' OR notes_status = 'failed')`,
      Date.now(),
      name,
    );
    return rowsWritten > 0;
  }

  /** Replaces the coach's notes and keeps the version before; false if the session is gone. */
  saveNotes(sessionId: string, notes: string): boolean {
    return this.#storage.transactionSync(() => {
      const { rowsWritten } = this.#sql.exec(
        "UPDATE sessions SET notes_status = 'done' WHERE id = ?",
        sessionId,
      );
      if (rowsWritten === 0) return false;
      const previous = this.single("notes");
      if (previous !== null) this.saveSingle("previous_notes", previous);
      this.saveSingle("notes", notes);
      return true;
    });
  }
}
