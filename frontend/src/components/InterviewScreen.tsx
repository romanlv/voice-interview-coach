import { AlertCircle, MessageSquareText, Settings, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AgentState, ConnectionState, SessionConfig, TranscriptEntry } from "../hooks/types";
import { AGENT_STATE_STYLE } from "./agent-state-style";
import Orb from "./Orb";
import StatusPanel from "./StatusPanel";
import TimerBadge from "./TimerBadge";
import TranscriptDrawer from "./TranscriptDrawer";
import { Button } from "./ui/button";

interface InterviewScreenProps {
  connectionState: ConnectionState;
  agentState: AgentState;
  transcript: TranscriptEntry[];
  activeConfig: SessionConfig | null;
  durationMinutes: number | null;
  elapsedSeconds: number;
  error: string | null;
  agentAnalyser: AnalyserNode | null;
  userAnalyser: AnalyserNode | null;
  onDurationChange: (durationMinutes: number | null) => void;
  onDismissError: () => void;
  onEnd: () => void;
}

export default function InterviewScreen({
  connectionState,
  agentState,
  transcript,
  activeConfig,
  durationMinutes,
  elapsedSeconds,
  error,
  agentAnalyser,
  userAnalyser,
  onDurationChange,
  onDismissError,
  onEnd,
}: InterviewScreenProps) {
  const [showStatus, setShowStatus] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const orbContainerRef = useRef<HTMLDivElement>(null);
  const [orbSize, setOrbSize] = useState(400);
  const agentStyle = AGENT_STATE_STYLE[agentState];

  useEffect(() => {
    if (!orbContainerRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setOrbSize(Math.min(width, height, 600));
      }
    });
    ro.observe(orbContainerRef.current);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      {/* End Interview — top right */}
      <div className="absolute right-4 top-4 z-30">
        <Button
          variant="secondary"
          size="sm"
          onClick={onEnd}
          className="border border-red-500/30 bg-red-500/20 text-red-400 hover:bg-red-500/40"
        >
          <Square className="mr-2 h-4 w-4" />
          End Interview
        </Button>
      </div>

      <TimerBadge
        elapsedSeconds={elapsedSeconds}
        durationMinutes={durationMinutes}
        onDurationChange={onDurationChange}
      />

      {/* Settings toggle — top left */}
      <button
        type="button"
        onClick={() => setShowStatus((s) => !s)}
        className="absolute left-4 top-4 z-30 flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.06] text-muted-foreground transition hover:bg-white/10 hover:text-white"
      >
        <Settings className="h-4 w-4" />
      </button>

      {showStatus && (
        <StatusPanel
          connectionState={connectionState}
          agentState={agentState}
          activeConfig={activeConfig}
          durationMinutes={durationMinutes}
          elapsedSeconds={elapsedSeconds}
          transcriptCount={transcript.length}
          onClose={() => setShowStatus(false)}
        />
      )}

      {/* Orb — centered */}
      <div ref={orbContainerRef} className="flex flex-1 items-center justify-center">
        <div className="flex flex-col items-center gap-6">
          <Orb
            width={orbSize}
            height={orbSize}
            agentAnalyser={agentAnalyser}
            userAnalyser={userAnalyser}
            status={agentState}
          />
          {/* Agent state label */}
          <div className="flex items-center gap-2">
            <span
              className={`inline-block h-2 w-2 animate-pulse rounded-full ${agentStyle.dotColor}`}
            />
            <span className={`text-sm font-medium ${agentStyle.color}`}>{agentStyle.label}</span>
          </div>
        </div>
      </div>

      {/* Deepgram error — the agent may have stopped responding, so say so */}
      {error && (
        <div
          role="alert"
          className="absolute bottom-24 left-1/2 z-30 flex w-[min(28rem,calc(100%-2rem))] -translate-x-1/2 items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300 backdrop-blur-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">Voice service error: {error}</span>
          <button
            type="button"
            onClick={onDismissError}
            className="text-red-300/70 hover:text-red-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Transcript toggle — bottom right */}
      <button
        type="button"
        onClick={() => setShowTranscript((s) => !s)}
        className="absolute bottom-6 right-6 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.06] text-muted-foreground transition hover:bg-white/10 hover:text-white"
      >
        <MessageSquareText className="h-5 w-5" />
        {transcript.length > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white">
            {transcript.length}
          </span>
        )}
      </button>

      <TranscriptDrawer
        transcript={transcript}
        open={showTranscript}
        onClose={() => setShowTranscript(false)}
      />
    </div>
  );
}
