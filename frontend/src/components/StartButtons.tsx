import type { RefObject } from "react";
import { cn } from "@/lib/utils";
import { useApp } from "../hooks/useApp";
import { Button } from "./ui/button";

const MODES = [
  { id: "interview", name: "Interview", hint: "Scored at the end" },
  { id: "practice", name: "Practice", hint: "Tips as you go" },
] as const;

/** Both start the call right away */
export function StartButtons({
  interviewer,
  position,
  disabled,
  again,
  lengthField,
  className,
}: {
  interviewer: string | undefined;
  position: string | null;
  disabled?: boolean;
  /** After a session with the same interviewer */
  again?: boolean;
  /** No call starts while the length typed here isn't allowed */
  lengthField?: RefObject<HTMLInputElement | null>;
  className?: string;
}) {
  const { start } = useApp();
  const wrongLength = () => {
    const field = lengthField?.current;
    return field?.getAttribute("aria-invalid") === "true" ? field : null;
  };

  function press(mode: (typeof MODES)[number]["id"]) {
    const field = wrongLength();
    if (field) {
      field.focus();
      field.scrollIntoView({ block: "center" });
    } else if (interviewer) start({ interviewer, position, mode });
  }

  return (
    <div className={cn("grid grid-cols-2 gap-2.5", className)}>
      {MODES.map((m) => (
        <Button
          key={m.id}
          variant={m.id === "interview" ? "default" : "outline"}
          disabled={!interviewer || disabled}
          // The field closes when it loses the focus
          onMouseDown={(e) => wrongLength() && e.preventDefault()}
          onClick={() => press(m.id)}
          className={cn(
            "min-h-15 flex-col gap-0 px-1 py-2 leading-snug whitespace-normal",
            m.id === "practice" && "border-foreground",
          )}
        >
          <span className="text-[17px]">{again ? `${m.name} again` : m.name}</span>
          <span className="text-sm font-medium">{m.hint}</span>
        </Button>
      ))}
    </div>
  );
}

/** Before the first call, so the browser's question isn't a surprise */
export function MicHint() {
  const { library } = useApp();
  if (library.record === null || library.sessions.length > 0) return null;
  return (
    <p className="text-[15px] text-muted-foreground">
      Your browser will ask to use the microphone.
    </p>
  );
}
