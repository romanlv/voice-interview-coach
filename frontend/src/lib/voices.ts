import { DEFAULT_VOICE, FEMININE_VOICES, MASCULINE_VOICES } from "../../../shared/voices.ts";

export interface Voice {
  id: string;
  name: string;
  /** Two words, e.g. "Clear, confident" */
  description: string;
}

const toVoice = ({ value, label }: { value: string; label: string }): Voice => {
  const [name, words = ""] = label.split(" - ");
  return { id: value, name, description: words.charAt(0) + words.slice(1).toLowerCase() };
};

export const VOICE_GROUPS = [
  { label: "Feminine", voices: FEMININE_VOICES.map(toVoice) },
  { label: "Masculine", voices: MASCULINE_VOICES.map(toVoice) },
];
export const VOICES = VOICE_GROUPS.flatMap((g) => g.voices);

export const voiceName = (id: string) => VOICES.find((v) => v.id === id)?.name ?? id;

export interface OrbLook {
  colors: [string, string, string];
  /** Line thickness: deeper voices are heavier */
  weight: number;
  /** How far the rings drift apart: livelier voices are looser */
  spread: number;
}

const orb = (a: string, b: string, c: string, weight: number, spread: number): OrbLook => ({
  colors: [a, b, c],
  weight,
  spread,
});

/** Every voice has its own orb */
const ORBS: Record<string, OrbLook> = {
  thalia: orb("#ff6b57", "#ffb43d", "#d9486b", 1, 1),
  andromeda: orb("#8b5cf6", "#ec5fb1", "#5b7cfa", 0.9, 1.7),
  helena: orb("#ee6d97", "#ffad92", "#c55a9b", 1, 0.9),
  asteria: orb("#dd9c00", "#f2c94c", "#c2741a", 1.1, 0.8),
  athena: orb("#7a5be0", "#b79bf2", "#4f63d2", 1, 0.6),
  aurora: orb("#2fbf71", "#35c9d6", "#f5c542", 0.85, 1.8),
  harmonia: orb("#4fae9d", "#9bd3a6", "#5b9fc0", 0.85, 0.7),
  hera: orb("#94418f", "#d678bd", "#6a48ad", 1.1, 0.6),
  luna: orb("#8aa4d6", "#c3b5ee", "#e6a9c9", 0.75, 1.2),
  pandora: orb("#b8406f", "#e98a5c", "#8e4a86", 1.05, 0.9),
  vesta: orb("#e8743b", "#f2b36b", "#c0603a", 1, 0.7),
  apollo: orb("#f5a300", "#ff7a3c", "#ffd34d", 1.2, 1.4),
  arcas: orb("#4f9d54", "#a9c85a", "#2f8d6b", 1.2, 1),
  aries: orb("#e5383b", "#ff8c42", "#e0607a", 1.25, 1.6),
  atlas: orb("#1f9fd6", "#4fd1a5", "#3c76d0", 1.3, 1.5),
  draco: orb("#b0414f", "#d98a4a", "#8f5a4a", 1.45, 0.8),
  hermes: orb("#12b3a8", "#f26fa0", "#7a6ff0", 1.1, 1.8),
  jupiter: orb("#b5713f", "#e3b27c", "#8560a8", 1.6, 0.7),
  orion: orb("#1f938d", "#6fcf9f", "#5a78d6", 1.2, 0.7),
  orpheus: orb("#97803f", "#c9b458", "#5f8a74", 1.3, 0.8),
  zeus: orb("#5d7096", "#e0b23c", "#8a9cc4", 1.7, 0.9),
};

export const orbLook = (voice: string): OrbLook => ORBS[voice] ?? ORBS[DEFAULT_VOICE];
