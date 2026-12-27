import { FileText } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PositionItem } from "../features/api/library.ts";
import { NO_TINT, positionLetter, tintFor } from "../lib/library";
import { Ring } from "./OrbArt";

/** A position's letter on its own color, or an interviewer's orb there; without either, a page */
export function PositionTile({
  position,
  orb,
  className,
}: {
  position: PositionItem | null;
  /** Where the tile stands for the interviewer */
  orb?: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-14 shrink-0 items-center justify-center rounded-2xl text-2xl font-semibold",
        position ? tintFor(position.id) : NO_TINT,
        className,
      )}
    >
      {orb ? (
        <Ring voice={orb} className="size-9" />
      ) : position ? (
        positionLetter(position)
      ) : (
        <FileText className="size-6 text-muted-foreground" />
      )}
    </span>
  );
}
