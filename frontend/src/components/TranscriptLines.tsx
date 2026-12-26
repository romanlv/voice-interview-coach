import type { Line } from "../lib/transcript";

/** Who said what, with app events as quiet notes */
export function TranscriptLines({ lines, interviewer }: { lines: Line[]; interviewer: string }) {
  return (
    <ol className="flex flex-col gap-4.5">
      {lines.map((line, i) =>
        line.who === "note" ? (
          // Lines are only ever added at the end
          // oxlint-disable-next-line react/no-array-index-key
          <li key={i} className="px-4 text-center text-sm text-muted-foreground">
            {line.text}
          </li>
        ) : (
          // oxlint-disable-next-line react/no-array-index-key
          <li key={i}>
            <p className="text-sm text-muted-foreground">
              {line.who === "you" ? "You" : interviewer}
            </p>
            <p className="whitespace-pre-line wrap-anywhere">{line.text}</p>
          </li>
        ),
      )}
    </ol>
  );
}
