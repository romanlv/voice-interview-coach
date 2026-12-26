import type { AgentState } from "../hooks/types";

/** A piece of the interviewer's reply. Its text arrives before its audio. */
interface Said {
  text: string;
  /** Where its audio starts, in seconds of audio received so far in this call */
  from: number;
}

export interface CaptionState {
  /** What the person is answering */
  asked: string;
  answer: string;
  /** What the interviewer says now, or is about to say */
  reply: Said[];
  /** Where the reply's audio ends, once all of it is here */
  end: number | null;
  /** The reply only checks in on a silent person, so the question stays */
  nudge: boolean;
}

export const noCaptions: CaptionState = {
  asked: "",
  answer: "",
  reply: [],
  end: null,
  nudge: false,
};

// About 180 fit on the smallest phone
const MAX_CHARS = 180;
// A shorter sentence would be gone before it is read, so it joins the next one
const MIN_CHARS = 20;
const CHARS_PER_SECOND = 15;
const FASTEST_CHARS_PER_SECOND = 25;

const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
const sentences = (text: string) =>
  [...segmenter.segment(text.replace(/\s+/g, " "))].map((s) => s.segment.trim()).filter(Boolean);

/** Breaks a long sentence after a comma or the like, else between two words */
function breakUp(sentence: string): string[] {
  if (sentence.length <= MAX_CHARS) return [sentence];
  const start = sentence.slice(0, MAX_CHARS + 1);
  const pause = Math.max(...[", ", "; ", ": ", " – ", " — "].map((p) => start.lastIndexOf(p) + 1));
  const space = start.lastIndexOf(" ");
  const at = pause > MAX_CHARS / 3 ? pause : space > 0 ? space : MAX_CHARS;
  return [sentence.slice(0, at).trim(), ...breakUp(sentence.slice(at).trim())];
}

/** What to show one after the other: a sentence at a time, if it fits */
export function splitCaptions(text: string): string[] {
  const parts: string[] = [];
  for (const part of sentences(text).flatMap(breakUp)) {
    const last = parts.at(-1);
    if (last && last.length < MIN_CHARS && last.length + part.length < MAX_CHARS) {
      parts[parts.length - 1] = `${last} ${part}`;
    } else parts.push(part);
  }
  return parts;
}

/**
 * When each caption starts, in seconds of audio. Exact between two pieces of a reply; inside one
 * it follows the number of letters.
 */
export function captionTimes({ reply, end }: Pick<CaptionState, "reply" | "end">): Said[] {
  // Pieces that came before any of their audio can only be timed together
  const pieces: Said[] = [];
  for (const { text, from } of reply) {
    const last = pieces.at(-1);
    if (last && from - last.from < 0.1) last.text += ` ${text}`;
    else pieces.push({ text, from });
  }
  const times: Said[] = [];
  let from = 0;
  for (const [i, piece] of pieces.entries()) {
    from = Math.max(from, piece.from);
    const next = pieces[i + 1]?.from;
    let seconds = piece.text.length / CHARS_PER_SECOND;
    // The next text can come before the last of this one's audio
    if (next !== undefined) {
      seconds = Math.max(next - from, piece.text.length / FASTEST_CHARS_PER_SECOND);
    } else if (end !== null && end > from) seconds = end - from;
    const parts = splitCaptions(piece.text);
    const chars = parts.reduce((sum, p) => sum + p.length, 0);
    for (const text of parts) {
      times.push({ text, from });
      from += (seconds * text.length) / chars;
    }
  }
  return times;
}

/** The caption for a moment in the audio */
export const captionAt = (times: Said[], seconds: number) =>
  (times.findLast((t) => t.from <= seconds) ?? times[0])?.text ?? "";

/** The last question, or without one the last sentence */
function question(text: string): string {
  const all = sentences(text);
  return all.findLast((s) => /[?？]["'”’)]*$/.test(s)) ?? all.at(-1) ?? "";
}

/** The end of a text that is too long for its place: a question usually comes last */
export function cutStart(text: string, fits: (text: string) => boolean): string {
  if (fits(text)) return text;
  const words = text.split(" ");
  for (let i = 1; i < words.length; i++) {
    const rest = `…${words.slice(i).join(" ")}`;
    if (fits(rest)) return rest;
  }
  return text;
}

export const lastSentence = (text: string) => sentences(text).at(-1) ?? "";

export function interviewerSaid(
  state: CaptionState,
  text: string,
  from: number,
  nudge = false,
): CaptionState {
  return { ...state, reply: [...state.reply, { text, from }], end: null, nudge };
}

export const youSaid = (state: CaptionState, text: string): CaptionState => ({
  ...state,
  answer: state.answer ? `${state.answer} ${text}` : text,
});

/** Once the interviewer stops, what they said becomes the question to answer */
export function captionTurn(state: CaptionState, from: AgentState, to: AgentState): CaptionState {
  if (from === to || to === "SPEAKING") return state;
  if (from === "SPEAKING") {
    const said = state.reply.map((r) => r.text).join(" ");
    return { ...noCaptions, asked: (!state.nudge && question(said)) || state.asked };
  }
  // The person went on talking, so a reply that was on its way is never spoken
  return to === "LISTENING" && state.reply.length ? { ...state, reply: [], end: null } : state;
}
