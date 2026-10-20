import { X } from "lucide-react";
import type { ReactNode } from "react";
import type { AgentState, ConnectionState, SessionConfig } from "../hooks/types";
import { formatTime, remainingSeconds, timerColor } from "../lib/session-time";
import { AGENT_STATE_STYLE } from "./agent-state-style";

interface StatusPanelProps {
  connectionState: ConnectionState;
  agentState: AgentState;
  activeConfig: SessionConfig | null;
  durationMinutes: number | null;
  elapsedSeconds: number;
  transcriptCount: number;
  onClose: () => void;
}

export default function StatusPanel({
  connectionState,
  agentState,
  activeConfig,
  durationMinutes,
  elapsedSeconds,
  transcriptCount,
  onClose,
}: StatusPanelProps) {
  const isConnected = connectionState === "connected";
  const agentStyle = AGENT_STATE_STYLE[agentState];
  const remaining = remainingSeconds(elapsedSeconds, durationMinutes);

  return (
    <div className="absolute left-4 top-16 z-30 w-56 rounded-xl border border-white/[0.06] bg-card/95 p-4 shadow-2xl backdrop-blur-xl">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">Status</span>
        <button type="button" onClick={onClose} className="text-muted-foreground hover:text-white">
          <X className="h-3 w-3" />
        </button>
      </div>
      <div className="space-y-3">
        <StatusItem label="Connection">
          <span
            className={`inline-flex items-center gap-1.5 text-sm ${
              isConnected ? "text-emerald-400" : "text-muted-foreground"
            }`}
          >
            <span
              className={`inline-block h-2 w-2 rounded-full ${
                isConnected ? "animate-pulse bg-emerald-400" : "bg-muted-foreground"
              }`}
            />
            {isConnected
              ? "Connected"
              : connectionState === "connecting"
                ? "Connecting..."
                : "Disconnected"}
          </span>
        </StatusItem>

        <StatusItem label="Agent State">
          <span className={`${agentStyle.color} ${isConnected ? "animate-pulse" : ""}`}>
            {isConnected ? agentStyle.label : "-"}
          </span>
        </StatusItem>

        {activeConfig && (
          <>
            <StatusItem label="Interviewer">
              <span className="capitalize">{activeConfig.interviewer}</span>
            </StatusItem>
            <StatusItem label="Mode">
              <span className="capitalize">{activeConfig.mode}</span>
            </StatusItem>
          </>
        )}

        <StatusItem label="Elapsed">{formatTime(elapsedSeconds)}</StatusItem>
        {remaining !== null && (
          <StatusItem label="Remaining">
            <span className={timerColor(remaining)}>{formatTime(remaining)}</span>
          </StatusItem>
        )}
        <StatusItem label="Transcripts">{transcriptCount}</StatusItem>
      </div>
    </div>
  );
}

function StatusItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="text-[0.7rem] font-medium text-muted-foreground">{label}</div>
      <div className="text-sm">{children}</div>
    </div>
  );
}
