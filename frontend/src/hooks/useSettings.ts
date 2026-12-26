import { DEFAULT_VOICE } from "../../../shared/voices.ts";
import { DEFAULT_DURATION_MINUTES } from "../constants";
import type { InterviewerItem } from "../features/api/library.ts";
import { LENGTHS, ONLINE_LENGTHS, readLength, saveLength } from "../lib/length";
import { VOICES } from "../lib/voices";
import { usePersistentState } from "./usePersistentState";

type VoiceMap = Record<string, string>;
const parseVoices = (raw: string): VoiceMap =>
  Object.fromEntries(
    Object.entries(JSON.parse(raw) as VoiceMap).filter(([, v]) => VOICES.some((x) => x.id === v)),
  );

const readOnOff = (raw: string) => raw === "on";
const saveOnOff = (on: boolean) => (on ? "on" : "off");

/** Choices for the next interview, remembered in this browser. */
export function useSettings(online: boolean) {
  const lengths = online ? ONLINE_LENGTHS : LENGTHS;
  const [savedLength, setLength] = usePersistentState<number | null>(
    "durationMinutes",
    DEFAULT_DURATION_MINUTES,
    readLength,
    saveLength,
  );
  const [voices, setVoices] = usePersistentState<VoiceMap>(
    "voices",
    {},
    parseVoices,
    JSON.stringify,
  );
  const [orbs, setOrbs] = usePersistentState<VoiceMap>("orbs", {}, parseVoices, JSON.stringify);

  const [captions, setCaptions] = usePersistentState("captions", false, readOnOff, saveOnOff);

  const without = (map: VoiceMap, id: string) =>
    Object.fromEntries(Object.entries(map).filter(([key]) => key !== id));

  const voiceFor = (id: string, interviewers: InterviewerItem[]) =>
    voices[id] ?? interviewers.find((i) => i.id === id)?.voice ?? DEFAULT_VOICE;

  return {
    lengths,
    // Online there is always a limit
    length: online ? (savedLength ?? DEFAULT_DURATION_MINUTES) : savedLength,
    setLength,
    /** Shows what is said during a call. Off at first: a real interview has none. */
    captions,
    setCaptions,
    voiceFor,
    setVoice: (id: string, voice: string) => setVoices({ ...voices, [id]: voice }),
    /** After the voice was saved in the interviewer's own file */
    clearVoice: (id: string) => setVoices(without(voices, id)),
    /** The orb belongs to a voice, normally the interviewer's own */
    orbFor: (id: string, interviewers: InterviewerItem[]) => orbs[id] ?? voiceFor(id, interviewers),
    hasOwnOrb: (id: string) => id in orbs,
    /** Null goes back to matching the voice */
    setOrb: (id: string, orb: string | null) =>
      setOrbs(orb ? { ...orbs, [id]: orb } : without(orbs, id)),
  };
}

export type Settings = ReturnType<typeof useSettings>;
