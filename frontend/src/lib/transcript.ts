import type { TranscriptEntry } from "../hooks/types.ts";

/** One thing to show in a transcript: what someone said, or a quiet note about the call */
export type Line = { who: "interviewer" | "you" | "note"; text: string };

/** App events in plain words. Null: nothing the reader needs to know. */
function describeEvent(kind: string, content: string): Line[] {
  switch (kind) {
    case "silence-nudge":
      return [
        { who: "note", text: "You went quiet, so the interviewer checked in." },
        { who: "interviewer", text: content },
      ];
    case "wrap-up":
      return [
        { who: "note", text: "Time was running out, so the interviewer started to wrap up." },
      ];
    case "wrap-up-cancelled":
      return [{ who: "note", text: "You added time, so the interview went on." }];
    case "connection-lost":
      return [{ who: "note", text: "The connection was lost." }];
    case "error":
      return [{ who: "note", text: "The voice service had a problem." }];
    default:
      return [];
  }
}

/** Joins what one person said in several pieces */
function merge(lines: Line[]): Line[] {
  const merged: Line[] = [];
  for (const line of lines) {
    const last = merged.at(-1);
    if (last && line.who !== "note" && last.who === line.who) last.text += `\n${line.text}`;
    else merged.push({ ...line });
  }
  return merged;
}

/** The transcript of a call in progress */
export const liveLines = (entries: TranscriptEntry[]) =>
  merge(
    entries.flatMap((e): Line[] =>
      e.role === "system"
        ? describeEvent(e.kind, e.content)
        : [{ who: e.role === "user" ? "you" : "interviewer", text: e.content }],
    ),
  );

const SPEAKERS = { Interviewer: "interviewer", Candidate: "you", System: "system" } as const;

/** A saved transcript, split into the pasted or saved job description and who said what */
export function parseTranscript(markdown: string): { job: string | null; lines: Line[] } {
  let text = markdown.replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "");
  let job: string | null = null;
  text = text.replace(/^\s*<session-position>\n([\s\S]*?)\n<\/session-position>/, (_, body) => {
    job = body.trim();
    return "";
  });

  const lines: Line[] = [];
  let speaker: (typeof SPEAKERS)[keyof typeof SPEAKERS] | null = null;
  let said: string[] = [];
  const flush = () => {
    const body = said.join("\n").trim();
    said = [];
    if (!speaker || !body) return;
    if (speaker !== "system") lines.push({ who: speaker, text: body });
    // Events that happened back to back share one block, each starting with its [kind]
    else {
      for (const event of body.split(/\n(?=\[[a-z-]+\] )/)) {
        const [, kind, content] = /^\[([a-z-]+)\] ([\s\S]*)$/.exec(event) ?? [];
        if (kind) lines.push(...describeEvent(kind, content));
      }
    }
  };
  let previous = "";
  for (const line of text.split("\n")) {
    const label = /^(Interviewer|Candidate|System):$/.exec(line)?.[1] as keyof typeof SPEAKERS;
    // A label always follows an empty line, so the same word inside an answer isn't one
    if (label && previous === "") {
      flush();
      speaker = SPEAKERS[label];
    } else said.push(line);
    previous = line;
  }
  flush();
  return { job, lines: merge(lines) };
}
