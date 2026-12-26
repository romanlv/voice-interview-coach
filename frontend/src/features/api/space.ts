import type { CallState, StartRequest, StartResponse } from "../../../../shared/call.ts";
import type { SessionRecord } from "../../../../shared/session-record.ts";
import type {
  AppConfig,
  LinkResponse,
  NewFileRequest,
  NewSpaceRequest,
  OnlineConfig,
  OpenLinkRequest,
  SpaceInfo,
} from "../../../../shared/space.ts";
import { ApiError, requestJson, sendJson } from "./request.ts";

// Private spaces, which only the online version has

const TIMEOUT_MS = 20_000;

export type { OnlineConfig };

const get = <T>(path: string, action: string) =>
  requestJson<T>(`api/${path}`, {}, TIMEOUT_MS, action);

export const fetchConfig = () => get<AppConfig>("config", "Loading the app");

/** This device's space; null if it has none. The name is "" after its data was deleted. */
export async function fetchSpace(): Promise<SpaceInfo | null> {
  try {
    return await get<SpaceInfo>("space", "Opening your space");
  } catch (err) {
    if (err instanceof ApiError && err.code === "no_space") return null;
    throw err;
  }
}

export const createSpace = async (request: NewSpaceRequest) =>
  (await sendJson<LinkResponse>("POST", "api/space", request, TIMEOUT_MS, "Saving")).link;

export const openLink = (request: OpenLinkRequest) =>
  sendJson("POST", "api/link", request, TIMEOUT_MS, "Opening the link");

export const fetchLink = async () => (await get<LinkResponse>("link", "Loading your link")).link;

export const deleteData = () =>
  sendJson<LinkResponse>("DELETE", "api/space", {}, TIMEOUT_MS, "Deleting your data");

export const addFile = async (folder: "positions" | "interviewers", file: NewFileRequest) =>
  (await sendJson<{ id: string }>("POST", `api/files/${folder}`, file, TIMEOUT_MS, "Saving")).id;

// Slightly above the server's own limits: up to 60s waiting for the last session's notes + 150s
// writing the prompt
const START_TIMEOUT_MS = 240_000;

export const startSession = (request: StartRequest) =>
  sendJson<StartResponse>(
    "POST",
    "api/session/start",
    request,
    START_TIMEOUT_MS,
    "Preparing the interview",
  );

export const fetchCallState = (id: string) =>
  get<CallState>(`session/${encodeURIComponent(id)}`, "Saving the session");

/** A made-up person with a finished session */
export interface Example {
  name: string;
  resume: string;
  profile: string;
  sessions: SessionRecord[];
}
export const fetchExample = () => get<Example>("example", "Loading the example");
