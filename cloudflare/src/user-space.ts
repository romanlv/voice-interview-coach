import { DurableObject } from "cloudflare:workers";
import {
  isGenericInterviewer,
  toInterviewerItems,
  toPositionItem,
  interviewerLabel,
  isInterviewerAvailable,
  jobText,
} from "../../shared/documents.ts";
import type { StartResponse } from "../../shared/call.ts";
import { GREETING } from "../../shared/prompts.ts";
import { RunError } from "../../shared/runner.ts";
import {
  parseFileContent,
  parseFilePath,
  parseStatus,
  readOnlyReason,
} from "../../shared/file-params.ts";
import { toListItem } from "../../shared/session-record.ts";
import {
  type ErrorCode,
  type LinkResponse,
  ONLINE_CANDIDATE,
  type SpaceInfo,
} from "../../shared/space.ts";
import {
  badRequest,
  fail,
  noSpace,
  notFound,
  ok,
  readJson,
  serverError,
  TOO_LARGE,
  tooLong,
} from "./http.ts";
import { formatLink, hashSecret, type Key, newSecret, readCookie, setCookie } from "./link.ts";
import { parseName } from "./names.ts";
import { PERSONAS } from "./personas.ts";
import { HARD_MAX_CHARS, parseInterviewSettings, parseSettings } from "./settings.ts";
import { parseStart, writePrompt } from "./interview.ts";
import { runJob } from "./scoring.ts";
import { failedEvent, openVoice, SAVE_EVERY_SECONDS, VoiceCall, VoiceError } from "./voice-call.ts";
import { type AddedKind, type NewSession, SpaceStore } from "./store.ts";

const FOLDERS = { positions: "position", interviewers: "interviewer" } as const;
const isFolder = (s: string | undefined): s is keyof typeof FOLDERS =>
  s === "positions" || s === "interviewers";

// Later than the next save, so it only finds a call that died with the Durable Object
const CALL_ALARM_MS = 3 * SAVE_EVERY_SECONDS * 1000;
/** Longer than any model request: only needed if the Durable Object stops during one */
const JOB_ALARM_MS = 5 * 60_000;
/** An alarm may run for 15 minutes; after this long, the next step gets a new one */
const MAX_JOBS_MS = 8 * 60_000;
/** How long a new interview waits for the last one's notes */
const NOTES_WAIT_MS = 60_000;
/** A start that didn't become a call by then never will */
const STALE_START_MS = 5 * 60_000;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const replaced = () => fail(409, "session_over", "This interview was replaced by a newer one");

/** A browser can't read why a WebSocket was refused, so it is opened to say so. */
function refuseCall(code: ErrorCode): Response {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
  server.accept();
  server.send(JSON.stringify(failedEvent(code)));
  server.close(1000);
  return new Response(null, { status: 101, webSocket: client });
}

/** One visitor's private space. */
export class UserSpace extends DurableObject<Cloudflare.Env> {
  readonly #store = new SpaceStore(this.ctx.storage);
  /** The live call, if there is one. It exists only in memory, so a restart ends it. */
  #call: VoiceCall | null = null;
  #jobsRunning = false;
  /** Starts whose prompt is being written or whose call is connecting */
  readonly #starting = new Set<string>();
  /** Stops model requests when the visitor deletes their data */
  #work = new AbortController();

  // --- Called by the Worker ---

  create(secretHash: ArrayBuffer, name: string, resume: string): void {
    this.#store.create(secretHash, name, resume);
  }

  /** Whether the secret opens this space, and whether the space has anything in it */
  async check(secret: string): Promise<{ valid: boolean; empty: boolean }> {
    const hash = await hashSecret(secret);
    const valid = this.#store.hasSecret(hash);
    return { valid, empty: valid && this.#store.spaceName() === "" };
  }

  /** Whether this visitor may have one more file read; null if the secret is wrong. */
  async takeUpload(secret: string): Promise<boolean | null> {
    const hash = await hashSecret(secret);
    if (!this.#store.hasSecret(hash)) return null;
    return this.#store.takeUpload(parseSettings(this.env).usage.resumeUploads);
  }

  /** Adds a name and resume after the data was deleted; false if the secret is wrong or it has some. */
  async refill(secret: string, name: string, resume: string): Promise<boolean> {
    const hash = await hashSecret(secret);
    if (!this.#store.hasSecret(hash) || this.#store.spaceName() !== "") return false;
    this.#store.fill(name, resume);
    return true;
  }

  /** Ends a call that was cut off by a restart, and scores finished sessions. */
  override async alarm(): Promise<void> {
    if (!this.#store.exists()) return;
    this.#endLostCall();
    await this.#runJobs();
    this.#setAlarm();
  }

  /** Every request about a space's data. The Worker has already checked where it comes from. */
  override async fetch(request: Request): Promise<Response> {
    try {
      const key = readCookie(request);
      if (!key) return noSpace();
      const replacement = newSecret();
      const [hash, replacementHash, body] = await Promise.all([
        hashSecret(key.secret),
        hashSecret(replacement),
        readJson(request),
      ]);
      // Nothing below waits, so the data can't be deleted between this check and a change
      if (!this.#store.hasSecret(hash)) return noSpace();
      this.#endLostCall();
      // A restart may have stopped the scoring; no need to wait for its fallback alarm
      if (!this.#jobsRunning && this.#store.nextJob()) this.#setAlarm();
      if (body === TOO_LARGE) return tooLong();
      const url = new URL(request.url);
      if (request.method === "DELETE" && url.pathname === "/api/space") {
        this.#call?.cancel();
        this.#call = null;
        this.#work.abort();
        this.#work = new AbortController();
        this.#store.deleteData(replacementHash);
        this.#setAlarm();
        const next = { spaceId: key.spaceId, secret: replacement };
        return ok({ link: formatLink(url, next) } satisfies LinkResponse, {
          "Set-Cookie": setCookie(url, next),
        });
      }
      if (request.method === "GET" && url.pathname === "/api/session/call") {
        if (request.headers.get("Upgrade") !== "websocket")
          return badRequest("Expected a WebSocket");
        return await this.#connect(url.searchParams.get("id") ?? "");
      }
      if (request.method === "POST" && url.pathname === "/api/session/start") {
        return await this.#start(body);
      }
      if (request.method === "GET") return this.#read(url, key);
      return this.#change(request.method, url.pathname, body);
    } catch (err) {
      return serverError("Space request", err);
    }
  }

  // --- Interviews ---

  /** A live session without a call in memory was cut off by a restart. */
  #endLostCall(): void {
    if (this.#call || !this.#store.hasLiveSession()) return;
    this.#store.endLiveSession("dropped");
    this.#setAlarm();
  }

  /** The one alarm serves both the live call and the scoring: it is set for whichever is first. */
  #setAlarm(): void {
    const now = Date.now();
    const job = this.#store.nextJob();
    const times = [
      this.#call && now + CALL_ALARM_MS,
      job && (this.#jobsRunning ? now + JOB_ALARM_MS : Math.max(now, job.dueAt)),
    ].filter((time) => time !== null);
    if (times.length > 0) void this.ctx.storage.setAlarm(Math.min(...times));
    else void this.ctx.storage.deleteAlarm();
  }

  /** Scores finished sessions and updates the notes, one step after another. */
  async #runJobs(): Promise<void> {
    if (this.#jobsRunning) return;
    const startedAt = Date.now();
    this.#jobsRunning = true;
    try {
      while (Date.now() - startedAt < MAX_JOBS_MS) {
        const job = this.#store.nextJob();
        if (!job || job.dueAt > Date.now()) return;
        this.#setAlarm();
        // oxlint-disable-next-line no-await-in-loop -- each step needs the one before
        await runJob(job, {
          store: this.#store,
          readInterviewer: (id) => this.#interviewerFile(id),
          settings: () => parseInterviewSettings(this.env),
          signal: this.#work.signal,
        });
      }
    } finally {
      this.#jobsRunning = false;
    }
  }

  async #waitForNotes(): Promise<void> {
    const until = Date.now() + NOTES_WAIT_MS;
    while (this.#store.nextJob() && Date.now() < until) {
      // oxlint-disable-next-line no-await-in-loop -- polling
      await sleep(500);
    }
  }

  #interviewerFile = (id: string) => ({
    id,
    content: PERSONAS.get(id) ?? this.#store.file("interviewer", id) ?? "",
  });

  #left(): Omit<SpaceInfo, "name"> {
    const { voiceMinutes, starts } = parseSettings(this.env).usage;
    const used = this.#store.usage();
    return {
      minutesLeft: voiceMinutes && Math.max(0, Math.floor((voiceMinutes * 60 - used.seconds) / 60)),
      startsLeft: starts && Math.max(0, starts - used.starts),
    };
  }

  /** Checks the limits, then has the prompt written. */
  async #start(body: unknown): Promise<Response> {
    const store = this.#store;
    const request = parseStart(body);
    if (!request) return badRequest("The interview's details are missing or invalid");
    const positions = this.#positions();
    const interviewer = this.#interviewers().find((i) => i.id === request.interviewer);
    const position = positions.find((p) => p.id === request.position);
    if (!interviewer || !isInterviewerAvailable(interviewer, positions)) {
      return fail(404, "not_found", "This interviewer doesn't exist any more or is archived");
    }
    if (request.position && position?.status !== "active") {
      return fail(404, "not_found", "This job doesn't exist any more or is archived");
    }
    if (store.single("resume") === null) return badRequest("Add a resume first");
    if (this.#call) return fail(409, "call_running", "Another interview is running in this space");
    const { minutesLeft, startsLeft } = this.#left();
    if (minutesLeft !== null && minutesLeft < 1) {
      return fail(403, "no_minutes", "All minutes of this space are used up");
    }
    if (startsLeft === 0) {
      return fail(403, "no_starts", "All interview starts of this space are used up");
    }
    const settings = parseInterviewSettings(this.env);

    const limits = [request.durationMinutes, minutesLeft].filter((n) => n !== null);
    const job = position && store.file("position", position.id);
    const session: NewSession = {
      timeZone: request.timeZone,
      interviewer: interviewer.id,
      interviewerLabel: interviewerLabel(interviewer),
      position: position?.id ?? null,
      jobTitle: position?.title ?? null,
      jobText: job ? jobText(job) : null,
      mode: request.mode,
      voice: request.voice,
      limitMinutes: limits.length > 0 ? Math.min(...limits) : null,
    };
    const id = store.addSession(session);
    const { signal } = this.#work;
    this.#starting.add(id);
    let prompt: string;
    try {
      await this.#waitForNotes();
      // Replaced or deleted while waiting: don't pay for its prompt
      if (store.callState(id).state === "over") return replaced();
      const sources = {
        candidate: store.spaceName(),
        interviewer: this.#interviewerFile(interviewer.id),
        resume: store.single("resume"),
        notes: store.single("notes"),
        sessions: store.sessions(),
      };
      prompt = await writePrompt(session, sources, settings, signal);
    } catch (err) {
      if (signal.aborted) return replaced();
      const code = err instanceof RunError ? err.code : "no prompt in the answer";
      // Without credit, nothing was paid, and it is the outage a demo is most likely to have
      store.undoSession(id, { costNothing: code === 402 });
      console.error(`Prompt failed (${code})`);
      return code === 402
        ? fail(503, "no_credit", "The demo has used up its credit")
        : fail(503, "model_down", "The interview couldn't be prepared. Please try again");
    } finally {
      this.#starting.delete(id);
    }
    // It may have been replaced by a newer start, or deleted, while the model was writing
    if (!store.savePrompt(id, prompt)) return replaced();
    return ok({ id, durationMinutes: session.limitMinutes } satisfies StartResponse);
  }

  /** Connects a started session's call, once. */
  async #connect(id: string): Promise<Response> {
    const store = this.#store;
    const { deepgramKey } = parseInterviewSettings(this.env);
    const session = store.takeSession(id);
    if (!session) return refuseCall("session_over");
    // Fewer than when it was started, if another call ended since
    const { minutesLeft } = this.#left();
    if (minutesLeft !== null && minutesLeft < 1) {
      store.undoSession(id);
      return refuseCall("no_minutes");
    }
    const limits = [session.limitMinutes, minutesLeft].filter((n) => n !== null);
    const limitMinutes = limits.length > 0 ? Math.min(...limits) : null;
    this.#starting.add(id);
    let agent: WebSocket;
    try {
      agent = await openVoice(deepgramKey);
    } catch (err) {
      this.#starting.delete(id);
      store.undoSession(id);
      return refuseCall(err instanceof VoiceError ? err.code : "voice_down");
    }
    const [client, browser] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    const call = new VoiceCall(
      agent,
      browser,
      { ...session, limitMinutes, greeting: GREETING },
      {
        begin: () => {
          this.#starting.delete(id);
          if (this.#call || !store.beginSession(id)) return false;
          this.#call = call;
          this.#setAlarm();
          return true;
        },
        addLine: (role, text) => store.addLine(id, role, text),
        addSeconds: (seconds) => {
          store.addSeconds(id, seconds);
          this.#setAlarm();
        },
        end: (reason) => {
          this.#call = null;
          const name = store.endLiveSession(reason);
          this.#setAlarm();
          return name;
        },
        failed: (byVisitor) => {
          this.#starting.delete(id);
          if (byVisitor) store.removeSession(id);
          else store.undoSession(id);
        },
      },
    );
    return new Response(null, { status: 101, webSocket: client });
  }

  // --- Reading and changing data ---

  #read(url: URL, key: Key): Response {
    const store = this.#store;
    const path = url.pathname.slice("/api/".length);
    if (path === "space") {
      return ok({ name: store.spaceName(), ...this.#left() } satisfies SpaceInfo);
    }
    if (path === "link") return ok({ link: formatLink(url, key) } satisfies LinkResponse);
    if (path === "candidates") {
      return ok(store.single("resume") === null ? [] : [ONLINE_CANDIDATE]);
    }
    if (path === "positions") return ok(this.#positions());
    if (path === "interviewers") return ok(this.#interviewers());
    if (path === `candidates/${ONLINE_CANDIDATE}`) {
      return ok({
        hasResume: store.single("resume") !== null,
        hasProfile: store.single("notes") !== null,
        sessions: store.sessions().map(toListItem),
      });
    }
    const sessions = `candidates/${ONLINE_CANDIDATE}/sessions/`;
    if (path.startsWith(sessions)) {
      const session = store.session(path.slice(sessions.length));
      return session ? ok(session) : notFound();
    }
    if (path.startsWith("session/")) {
      const id = path.slice("session/".length);
      if (!this.#starting.has(id)) store.removeStaleStart(id, Date.now() - STALE_START_MS);
      return ok(store.callState(id));
    }
    if (path.startsWith("files/")) {
      const content = this.#readFile(path.slice("files/".length));
      return content === null ? notFound() : ok({ content });
    }
    return notFound();
  }

  #readFile(path: string): string | null {
    const file = parseFilePath(path);
    if (!file) return null;
    if (file.kind === "position") return this.#store.file("position", file.position);
    if (file.kind === "interviewer") {
      return PERSONAS.get(file.interviewer) ?? this.#store.file("interviewer", file.interviewer);
    }
    if (file.candidate !== ONLINE_CANDIDATE) return null;
    return this.#store.single(file.kind === "profile" ? "notes" : "resume");
  }

  #positions() {
    return this.#store
      .files("position")
      .map((file) => {
        const item = toPositionItem(file);
        return item.title === file.id ? { ...item, title: file.name } : item;
      })
      .toSorted((a, b) => a.title.localeCompare(b.title));
  }

  #interviewers() {
    const saved = this.#store.files("interviewer");
    const names = new Map(saved.map((file) => [file.id, file.name]));
    const generic = [...PERSONAS].map(([id, content]) => ({ id, content }));
    return toInterviewerItems([...generic, ...saved], this.#store.files("position")).map((item) =>
      item.name || item.title ? item : { ...item, name: names.get(item.id) ?? null },
    );
  }

  #change(method: string, pathname: string, body: unknown): Response {
    const [folder, ...rest] = pathname.slice("/api/".length).split("/");
    if (method === "PATCH" && isFolder(folder) && rest.length === 1) {
      return this.#setStatus(FOLDERS[folder], rest[0] ?? "", body);
    }
    const sessions = `/api/candidates/${ONLINE_CANDIDATE}/sessions/`;
    if (method === "POST" && pathname.startsWith(sessions) && pathname.endsWith("/retry")) {
      const name = pathname.slice(sessions.length, -"/retry".length);
      if (!this.#store.session(name)) return notFound();
      if (!this.#store.retryJob(name)) return fail(409, "no_retry", "This can't be tried again");
      this.#setAlarm();
      return ok();
    }
    if (folder !== "files") return notFound();
    const [target] = rest;
    if (method === "POST" && rest.length === 1 && isFolder(target)) {
      return this.#addFile(FOLDERS[target], body);
    }
    if (method === "POST" || method === "PUT") {
      return this.#saveFile(rest.join("/"), body, method === "PUT");
    }
    return notFound();
  }

  #setStatus(kind: AddedKind, id: string, body: unknown): Response {
    if (kind === "interviewer" && isGenericInterviewer(id)) {
      return fail(400, "read_only", "The built-in interviewers can't be changed");
    }
    const status = parseStatus(body);
    if (!status) return badRequest("The status must be active or archived");
    return this.#store.setFileStatus(kind, id, status) ? ok() : notFound();
  }

  /** The checked text, or the answer that refuses it */
  #text(kind: AddedKind | "resume", body: unknown): string | Response {
    const { limits } = parseSettings(this.env);
    const max = {
      resume: limits.resumeChars,
      position: limits.jobChars,
      interviewer: limits.interviewerChars,
    }[kind];
    const parsed = parseFileContent(body, max ?? HARD_MAX_CHARS);
    if ("content" in parsed) return parsed.content;
    return parsed.tooLong ? tooLong(parsed.error) : badRequest(parsed.error);
  }

  #addFile(kind: AddedKind, body: unknown): Response {
    const name = parseName((body as { name?: unknown } | null)?.name);
    if (!name) return badRequest("The name is missing or too long");
    const text = this.#text(kind, body);
    if (typeof text !== "string") return text;
    const max = parseSettings(this.env).limits.savedFiles;
    if (max !== null && this.#store.fileCount() >= max) {
      return fail(409, "too_many_files", `You can save up to ${max} jobs and interviewers`);
    }
    return ok({ id: this.#store.addFile(kind, name, text) });
  }

  #saveFile(path: string, body: unknown, replace: boolean): Response {
    const file = parseFilePath(path);
    if (!file) return notFound();
    const readOnly = readOnlyReason(file);
    if (readOnly || file.kind === "profile") return fail(400, "read_only", readOnly ?? "");
    const text = this.#text(file.kind, body);
    if (typeof text !== "string") return text;
    if (file.kind === "resume") {
      if (file.candidate !== ONLINE_CANDIDATE) return notFound();
      if (!replace && this.#store.single("resume") !== null) {
        return fail(409, "already_exists", "There is already a resume");
      }
      this.#store.saveSingle("resume", text);
      return ok();
    }
    const id = file.kind === "position" ? file.position : file.interviewer;
    return replace && this.#store.replaceFile(file.kind, id, text) ? ok() : notFound();
  }
}
