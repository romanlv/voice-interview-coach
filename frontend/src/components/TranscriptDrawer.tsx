import { Mic, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { formatEntryContent, type TranscriptEntry } from "../hooks/types";

interface TranscriptDrawerProps {
  transcript: TranscriptEntry[];
  open: boolean;
  onClose: () => void;
}

export default function TranscriptDrawer({ transcript, open, onClose }: TranscriptDrawerProps) {
  const endRef = useRef<HTMLDivElement>(null);

  // Stays mounted while closed so it is already scrolled to the latest entry when opened
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [transcript]);

  return (
    <div
      className={`fixed right-0 top-0 z-40 flex h-full w-96 max-w-[85vw] flex-col border-l border-white/[0.06] bg-card/95 backdrop-blur-xl transition-transform duration-300 ${
        open ? "translate-x-0" : "translate-x-full"
      }`}
    >
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
        <span className="text-sm font-medium text-muted-foreground">Transcript</span>
        <button type="button" onClick={onClose} className="text-muted-foreground hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
        {transcript.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center text-muted-foreground">
            <Mic className="mb-4 h-8 w-8 opacity-50" />
            <p className="text-sm">Waiting for audio...</p>
          </div>
        ) : (
          transcript.map((entry) => <TranscriptCard key={entry.id} entry={entry} />)
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}

function TranscriptCard({ entry }: { entry: TranscriptEntry }) {
  const time = new Date(entry.at).toLocaleTimeString();
  const isAgent = entry.role === "assistant";
  return (
    <div
      className={`rounded border-l-[3px] p-3 text-sm ${
        isAgent ? "border-l-blue-400 bg-blue-400/5" : "border-l-emerald-400 bg-white/[0.02]"
      }`}
    >
      <div className="mb-1.5 text-[10px] text-muted-foreground">
        {isAgent ? `AI - ${time}` : time}
      </div>
      <div className="leading-relaxed">{formatEntryContent(entry)}</div>
    </div>
  );
}
