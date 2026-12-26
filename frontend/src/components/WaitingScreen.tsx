import { useEffect, useState } from "react";
import Orb from "./Orb";
import { Button } from "./ui/button";

const NEXT_MESSAGE_MS = 3500;
const SLOW_AFTER_MS = 25_000;

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

interface WaitingScreenProps {
  /** What is really happening; the jokes rotate below it */
  title: string;
  messages: string[];
  voice: string;
  onCancel?: () => void;
}

export default function WaitingScreen({ title, messages, voice, onCancel }: WaitingScreenProps) {
  const [shuffled] = useState(() => shuffle(messages));
  const [index, setIndex] = useState(0);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const rotate = setInterval(() => setIndex((i) => (i + 1) % shuffled.length), NEXT_MESSAGE_MS);
    const patience = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      clearInterval(rotate);
      clearTimeout(patience);
    };
  }, [shuffled.length]);

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-10 text-center">
      <Orb voice={voice} status="THINKING" className="w-[min(70vw,300px)]" />
      <div>
        <h1 role="status" className="text-2xl font-semibold tracking-tight">
          {title}
        </h1>
        <p
          key={index}
          aria-hidden
          className="mt-2 animate-in text-lg text-muted-foreground fade-in duration-500"
        >
          {shuffled[index]}
        </p>
        <p role="status" className="mt-2 min-h-6 text-muted-foreground">
          {slow && "Still working. This can take up to two minutes."}
        </p>
      </div>
      {onCancel && (
        <Button variant="link" size="inline" onClick={onCancel}>
          Cancel
        </Button>
      )}
    </main>
  );
}
