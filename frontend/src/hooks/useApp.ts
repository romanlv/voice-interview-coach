import { createContext, use } from "react";
import type { OnlineConfig } from "../features/api/space.ts";
import type { Mode } from "../features/api/types";
import { humanize } from "../lib/library";
import type { Library } from "./useLibrary";
import type { Settings } from "./useSettings";

export interface StartOptions {
  interviewer: string;
  position: string | null;
  mode: Mode;
}

/** What the app needs to know about the private space it shows */
export interface OnlineSpace {
  name: string;
  config: OnlineConfig;
  onDeleted: () => void;
  /** While true, the app has a call that must not be interrupted */
  onBusyChange: (busy: boolean) => void;
}

export interface AppValue {
  /** Null in the local version */
  online: OnlineSpace | null;
  library: Library;
  settings: Settings;
  start: (options: StartOptions) => void;
  /** Why the last start failed */
  startError: string | null;
  dismissStartError: () => void;
  /** Unsaved text by form, see useDraft */
  drafts: Map<string, unknown>;
}

export const AppContext = createContext<AppValue | null>(null);

/** Whose profile is open, as shown to the user */
export const profileName = ({ online, library }: Pick<AppValue, "online" | "library">) =>
  online ? online.name : humanize(library.candidate);

export function useApp(): AppValue {
  const value = use(AppContext);
  if (!value) throw new Error("useApp needs AppContext");
  return value;
}
