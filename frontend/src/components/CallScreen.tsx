import { Volume2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { readVolume } from "../features/audio/analyser-volume";
import type { AgentState, TranscriptEntry } from "../hooks/types";
import { useWakeLock } from "../hooks/useWakeLock";
import { clockLabel } from "../lib/format";
import type { CaptionState } from "../lib/captions";
import { liveLines } from "../lib/transcript";
import { Captions } from "./Captions";
import { VoiceList } from "./Choices";
import Orb from "./Orb";
import { Ring } from "./OrbArt";
import { TranscriptLines } from "./TranscriptLines";
import { Button } from "./ui/button";
import { Sheet } from "./ui/sheet";

const STEP_MINUTES = 5;

interface CallScreenProps {
  practice: boolean;
  interviewer: string;
  /** Company or job; null when practicing without one */
  position: string | null;
  tint: string;
  voice: string;
  orb: string;
  agentState: AgentState;
  transcript: TranscriptEntry[];
  /** Null: turned off */
  captions: CaptionState | null;
  onCaptionsChange: (on: boolean) => void;
  /** Seconds of the interviewer's audio played so far */
  playedTime: () => number;
  durationMinutes: number | null;
  elapsedSeconds: number;
  error: string | null;
  agentAnalyser: AnalyserNode | null;
  userAnalyser: AnalyserNode | null;
  /** Without it, the time can't change during the call */
  onDurationChange?: (minutes: number | null) => void;
  /** Only early in a call; see useVoiceSession */
  canChangeVoice: boolean;
  onVoiceChange: (voice: string) => void;
  onDismissError: () => void;
  onEnd: () => void;
}

const LABELS: Record<AgentState, string> = {
  LISTENING: "Listening",
  THINKING: "Thinking",
  SPEAKING: "Speaking",
};

export default function CallScreen(props: CallScreenProps) {
  const { practice, interviewer, position, agentState, durationMinutes, elapsedSeconds } = props;
  const { captions } = props;
  const [sheet, setSheet] = useState<"transcript" | "voice" | "end" | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  useWakeLock();
  const kind = practice ? "practice" : "interview";
  const close = () => setSheet(null);

  function adjust(delta: number) {
    // Never move the limit into the past or less than a minute ahead
    const earliest = Math.max(STEP_MINUTES, Math.ceil(elapsedSeconds / 60) + 1);
    // With no limit yet, step from the current minute
    const current = durationMinutes ?? Math.floor(elapsedSeconds / 60) + 1;
    props.onDurationChange?.(Math.max(earliest, current + delta));
  }

  return (
    <main className="flex h-dvh flex-col">
      <div className="flex items-center justify-between gap-3 px-6 py-4 sm:px-12 sm:py-5">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={cn(
              "flex size-11 shrink-0 items-center justify-center rounded-xl max-[26rem]:hidden",
              props.tint,
            )}
          >
            <Ring voice={props.orb} className="size-[26px]" />
          </span>
          <span className="min-w-0 leading-snug">
            <span className="block truncate font-semibold">{interviewer}</span>
            <span className="block truncate text-[15px] text-muted-foreground">
              {position ? `${position} ${kind}` : practice ? "Practice" : "Interview"}
            </span>
          </span>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            aria-label="Captions"
            aria-pressed={captions !== null}
            onClick={() => props.onCaptionsChange(captions === null)}
            className={cn(
              "h-11 w-12 rounded-full border text-[15px] font-bold",
              captions ? "border-foreground bg-foreground text-background" : "hover:bg-accent",
            )}
          >
            CC
          </button>
          <button
            type="button"
            disabled={!props.onDurationChange}
            aria-expanded={props.onDurationChange && adjusting}
            onClick={() => setAdjusting(!adjusting)}
            className="min-h-11 rounded-full border px-4.5 font-medium tabular-nums enabled:hover:bg-accent max-[22rem]:px-3"
          >
            {clockLabel(elapsedSeconds, durationMinutes)}
          </button>
        </div>
      </div>
      {adjusting && (
        <div role="group" aria-label="Change the time" className="flex justify-center gap-2 px-6">
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            aria-label="Remove 5 minutes"
            onClick={() => adjust(-STEP_MINUTES)}
          >
            − 5
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="rounded-full"
            aria-label="Add 5 minutes"
            onClick={() => adjust(STEP_MINUTES)}
          >
            + 5
          </Button>
          {durationMinutes !== null && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => props.onDurationChange?.(null)}
            >
              No limit
            </Button>
          )}
        </div>
      )}

      {/* Its size decides how much room the orb gets above the captions */}
      <div className="min-h-0 flex-1 overflow-hidden px-6 [container-type:size]">
        <div className="flex h-full flex-col items-center justify-center gap-6">
          <Orb
            voice={props.orb}
            status={agentState}
            agentAnalyser={props.agentAnalyser}
            userAnalyser={props.userAnalyser}
            className={cn(
              "transition-[width] duration-300 motion-reduce:transition-none",
              captions
                ? "shrink-0 w-[clamp(0px,100cqh-316px,220px)] sm:w-[clamp(0px,100cqh-280px,300px)]"
                : "w-[min(85vw,46dvh,440px)]",
            )}
          />
          <div
            className={cn(
              "flex shrink-0 items-center text-center",
              captions ? "gap-3" : "flex-col gap-2",
            )}
          >
            <span className="flex h-7 items-center text-primary">
              {agentState === "LISTENING" && <MicLevel analyser={props.userAnalyser} />}
              {agentState === "THINKING" && <Dots />}
              {agentState === "SPEAKING" && <Volume2 className="size-[22px]" aria-hidden />}
            </span>
            <h1
              aria-live="polite"
              className={
                captions
                  ? "text-xl leading-7 font-semibold"
                  : "text-3xl leading-tight font-semibold tracking-tight"
              }
            >
              {LABELS[agentState]}
            </h1>
            {!captions && (
              <Hint
                key={agentState}
                state={agentState}
                practice={practice}
                analyser={props.userAnalyser}
              />
            )}
          </div>
          {captions && (
            <div className="h-[min(236px,100cqh-76px)] w-full max-w-[572px] shrink-0 overflow-hidden sm:h-[min(200px,100cqh-76px)]">
              {props.error ? (
                <CallError message={props.error} onDismiss={props.onDismissError} />
              ) : (
                <Captions
                  captions={captions}
                  speaking={agentState === "SPEAKING"}
                  interviewer={interviewer}
                  playedTime={props.playedTime}
                />
              )}
            </div>
          )}
          {!captions && props.error && (
            <CallError message={props.error} onDismiss={props.onDismissError} />
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 border-t px-6 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-12 sm:py-4">
        <span className="flex gap-6 max-[22rem]:gap-4">
          <Button variant="link" size="inline" onClick={() => setSheet("transcript")}>
            Transcript
          </Button>
          {/* Not really disabled, so that a tap can say why */}
          <Button
            variant="link"
            size="inline"
            aria-disabled={!props.canChangeVoice}
            className="aria-disabled:text-muted-foreground aria-disabled:no-underline"
            onClick={() => setSheet("voice")}
          >
            Voice
          </Button>
        </span>
        <Button variant="dark" className="max-[22rem]:px-4" onClick={() => setSheet("end")}>
          End {kind}
        </Button>
      </div>

      {sheet === "transcript" && (
        <Sheet title="Transcript" onClose={close} className="sm:w-[560px]">
          <LiveTranscript entries={props.transcript} interviewer={interviewer} />
          <CloseButton onClick={close}>Close</CloseButton>
        </Sheet>
      )}
      {sheet === "voice" && !props.canChangeVoice && (
        <Sheet
          title="Voice"
          description="It can't change this far into a call. You can pick another one before the next."
          onClose={close}
        >
          <CloseButton onClick={close}>Close</CloseButton>
        </Sheet>
      )}
      {sheet === "voice" && props.canChangeVoice && (
        <Sheet title="Voice" description="Changes from the next thing they say." onClose={close}>
          <VoiceList value={props.voice} onChange={props.onVoiceChange} className="max-h-[50dvh]" />
          <CloseButton onClick={close}>Done</CloseButton>
        </Sheet>
      )}
      {sheet === "end" && (
        <Sheet title={`End the ${kind}?`} description="You'll get your score next." onClose={close}>
          <Button className="mt-2 min-h-14 text-lg" onClick={close}>
            Keep going
          </Button>
          <Button variant="ghost" className="text-foreground" onClick={props.onEnd}>
            End and get my score
          </Button>
        </Sheet>
      )}
    </main>
  );
}

function CallError({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div role="alert" className="mx-auto flex max-w-md items-start gap-4 rounded-2xl bg-panel p-4">
      <p className="flex-1 wrap-anywhere">
        <span className="font-semibold">The voice service had a problem.</span> {message}
      </p>
      <button
        type="button"
        onClick={onDismiss}
        className="-my-2 min-h-11 font-semibold underline underline-offset-[3px]"
      >
        Close
      </button>
    </div>
  );
}

function CloseButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="sm" className="shrink-0" onClick={onClick}>
      {children}
    </Button>
  );
}

function LiveTranscript({
  entries,
  interviewer,
}: {
  entries: TranscriptEntry[];
  interviewer: string;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [entries]);
  return (
    <div className="max-h-[60dvh] overflow-y-auto py-2">
      {entries.length ? (
        <TranscriptLines lines={liveLines(entries)} interviewer={interviewer} />
      ) : (
        <p className="text-muted-foreground">Nothing has been said yet.</p>
      )}
      <div ref={end} />
    </div>
  );
}

const HEARD_VOLUME = 0.12;

/** "We can hear you" only once the microphone really picks something up */
function Hint({
  state,
  practice,
  analyser,
}: {
  state: AgentState;
  practice: boolean;
  analyser: AnalyserNode | null;
}) {
  const [heard, setHeard] = useState(false);
  const listening = state === "LISTENING";
  useEffect(() => {
    if (!listening) return;
    const timer = setInterval(() => {
      if (readVolume(analyser) < HEARD_VOLUME) return;
      setHeard(true);
      clearInterval(timer);
    }, 100);
    return () => clearInterval(timer);
  }, [listening, analyser]);

  let text = "Got it. One moment.";
  if (listening) text = heard ? "Your turn. We can hear you." : "Your turn. Take your time.";
  if (state === "SPEAKING") {
    text = practice ? "Listen for feedback, then a question." : "Listen for the question.";
  }
  return <p className="text-lg text-muted-foreground">{text}</p>;
}

const BARS = [0.45, 0.8, 1, 0.65, 0.9, 0.5];

/** Moves with your voice, so it also shows that the microphone works */
function MicLevel({ analyser }: { analyser: AnalyserNode | null }) {
  const bars = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    let level = 0;
    const draw = () => {
      level = Math.max(readVolume(analyser), level * 0.9);
      for (const [i, bar] of [...(bars.current?.children ?? [])].entries()) {
        (bar as HTMLElement).style.transform = `scaleY(${0.18 + 0.82 * level * BARS[i]})`;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [analyser]);
  return (
    <span ref={bars} aria-hidden className="flex h-[26px] items-center gap-1">
      {BARS.map((height, i) => (
        // oxlint-disable-next-line react/no-array-index-key
        <span key={i} className="h-full w-1 rounded-full bg-primary" />
      ))}
    </span>
  );
}

const Dots = () => (
  <span aria-hidden className="flex items-center gap-[7px]">
    {[0, 0.2, 0.4].map((delay) => (
      <span
        key={delay}
        className="size-[9px] rounded-full bg-primary"
        style={{ animation: `thinking-dot 0.6s ease-in-out ${delay}s infinite alternate` }}
      />
    ))}
  </span>
);
