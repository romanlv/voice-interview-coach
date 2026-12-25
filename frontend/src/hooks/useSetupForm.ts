import { useState } from "react";
import { DEFAULT_DURATION_MINUTES, DEFAULT_VOICE } from "../constants";
import type { FileKind } from "../features/api/client";
import type { Mode } from "../features/api/types";
import type { SessionConfig } from "./types";
import { useConfigOptions } from "./useConfigOptions";
import { usePersistentState } from "./usePersistentState";

export type PositionMode = "text" | "select";

// One string form for "no limit", shared by the duration select and localStorage
const NO_LIMIT = "none";
export const durationToValue = (minutes: number | null) =>
  minutes === null ? NO_LIMIT : String(minutes);
// "null" is how earlier builds persisted "no limit"
export const valueToDuration = (value: string) =>
  value === NO_LIMIT || value === "null" ? null : Number(value) || DEFAULT_DURATION_MINUTES;

/** Setup screen state. Lives in App so it survives the interview and a failed start. */
export function useSetupForm() {
  const options = useConfigOptions();
  const [selectedCandidate, setCandidate] = useState("");
  const [selectedInterviewer, setInterviewer] = useState("");
  // Until the user picks one, default to the first option once the lists load
  const candidate = selectedCandidate || options.candidates[0] || "";
  const interviewer = selectedInterviewer || options.interviewers[0] || "";
  const [position, setPosition] = useState("");
  const [positionDescription, setPositionDescription] = useState("");
  const [positionMode, setPositionMode] = useState<PositionMode>("text");
  const [mode, setMode] = useState<Mode>("interview");
  const [ttsVoice, setTtsVoice] = usePersistentState("ttsVoice", DEFAULT_VOICE, String);
  const [durationMinutes, setDurationMinutes] = usePersistentState<number | null>(
    "durationMinutes",
    DEFAULT_DURATION_MINUTES,
    valueToDuration,
    durationToValue,
  );

  // Only one of the two position inputs is visible, so only one may carry a value
  const togglePositionMode = () => {
    setPositionMode(positionMode === "text" ? "select" : "text");
    setPosition("");
    setPositionDescription("");
  };

  /** Refreshes the lists after a save and selects what was saved */
  const onFileSaved = async (kind: FileKind, name: string) => {
    await options.reload();
    if (kind === "resume") setCandidate(name);
    else setPosition(name);
  };

  const config: SessionConfig = {
    ttsVoice,
    candidate,
    interviewer,
    position,
    positionDescription,
    mode,
    durationMinutes,
  };

  return {
    options,
    config,
    canStart: Boolean(candidate && interviewer),
    positionMode,
    togglePositionMode,
    onFileSaved,
    setCandidate,
    setInterviewer,
    setPosition,
    setPositionDescription,
    setMode,
    setTtsVoice,
    setDurationMinutes,
  };
}

export type SetupForm = ReturnType<typeof useSetupForm>;
