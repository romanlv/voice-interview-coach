import type { TranscriptEntry } from "../hooks/types";
import { type Line, liveLines } from "../lib/transcript";
import { FileMenu } from "./FileMenu";
import { Notice } from "./Page";
import { TranscriptLines } from "./TranscriptLines";
import { Button } from "./ui/button";

const LABELS: Record<Line["who"], string> = {
  interviewer: "Interviewer",
  you: "You",
  note: "Note",
};

/** After a call that has no saved session: nobody spoke, or saving failed. */
export function UnsavedCall({
  error,
  transcript,
  interviewer,
  onClose,
}: {
  /** Null: there was nothing to save */
  error: string | null;
  transcript: TranscriptEntry[];
  interviewer: string;
  onClose: () => void;
}) {
  const lines = error ? liveLines(transcript) : [];
  const text = lines.map((l) => `${LABELS[l.who]}:\n${l.text}`).join("\n\n");
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-8 sm:px-12">
      <Notice
        title={error ? "Couldn't save this session" : "Nothing to score"}
        action={
          <Button variant="dark" size="sm" onClick={onClose}>
            {error ? "Leave without saving" : "Back"}
          </Button>
        }
      >
        {error
          ? `${error} The transcript below is only on this page, so copy or download it before you leave.`
          : "The call ended before anyone spoke."}
      </Notice>
      {lines.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-4">
            <h1 className="text-2xl font-semibold">Transcript</h1>
            <FileMenu fileName="transcript.md" text={text} />
          </div>
          <TranscriptLines lines={lines} interviewer={interviewer} />
        </section>
      )}
    </main>
  );
}
