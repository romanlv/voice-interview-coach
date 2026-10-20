import { RotateCcw } from "lucide-react";
import type { SessionSummary } from "../features/api/types";
import { Button } from "./ui/button";

// Full class names so Tailwind can see them
const TONES = {
  emerald: { box: "border-emerald-500/20 bg-emerald-500/5", title: "text-emerald-400" },
  amber: { box: "border-amber-500/20 bg-amber-500/5", title: "text-amber-400" },
  blue: { box: "border-blue-500/20 bg-blue-500/5", title: "text-blue-400" },
};

interface ResultsScreenProps {
  summary: SessionSummary | null;
  onNewSession: () => void;
}

export default function ResultsScreen({ summary, onNewSession }: ResultsScreenProps) {
  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-lg space-y-6">
        <h2 className="text-center text-2xl font-bold tracking-tight">Session Results</h2>

        {summary ? (
          <>
            <div className="text-center">
              <div className="text-5xl font-bold text-emerald-400">
                {summary.score}
                <span className="text-2xl text-muted-foreground">/10</span>
              </div>
              <p className="mt-2 text-muted-foreground">{summary.summary}</p>
            </div>

            <SummaryList
              title="Strengths"
              tone="emerald"
              items={summary.strengths}
              marker={() => "+"}
            />
            <SummaryList
              title="Needs Work"
              tone="amber"
              items={summary.needsWork}
              marker={() => "-"}
            />
            <SummaryList
              title="Next Steps"
              tone="blue"
              items={summary.nextSteps}
              marker={(i) => `${i + 1}.`}
            />
          </>
        ) : (
          <p className="text-center text-muted-foreground">Session ended. No summary available.</p>
        )}

        <Button
          size="lg"
          onClick={onNewSession}
          className="w-full rounded-full bg-secondary/50 py-6 text-lg text-card-foreground hover:bg-secondary"
        >
          <RotateCcw className="mr-2 h-5 w-5" />
          Start New Session
        </Button>
      </div>
    </div>
  );
}

interface SummaryListProps {
  title: string;
  tone: keyof typeof TONES;
  items: string[];
  marker: (index: number) => string;
}

function SummaryList({ title, tone, items, marker }: SummaryListProps) {
  const { box, title: titleColor } = TONES[tone];
  return (
    <div className={`rounded-xl border p-5 ${box}`}>
      <h3 className={`mb-2 text-sm font-medium ${titleColor}`}>{title}</h3>
      <ul className="space-y-1 text-sm">
        {items.map((item, i) => (
          <li key={item} className="text-card-foreground">
            {marker(i)} {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
