import { type ChangeEvent, type ReactNode, useState } from "react";
import { cn } from "@/lib/utils";

/** Under a long text: reading it from a file, other ways to fill it, and what is wrong with it */
export function TextTools({
  value,
  onChange,
  max,
  readFile,
  extra,
}: {
  value: string;
  onChange: (value: string) => void;
  max: number;
  /** Turns any kind of file into text; without it, only text files work */
  readFile?: (file: File) => Promise<string>;
  extra?: ReactNode;
}) {
  const [fileError, setFileError] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "reading" | "converted">("idle");
  const reading = state === "reading";

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setFileError(null);
    setState("idle");
    if (readFile) {
      setState("reading");
      try {
        onChange(await readFile(file));
        setState("converted");
      } catch (err) {
        setFileError((err as Error).message);
        setState("idle");
      }
      // The picker's filter can be bypassed, and a PDF read as text is garbage
    } else if (/\.(md|markdown|txt)$/i.test(file.name)) {
      onChange(await file.text());
    } else {
      setFileError(
        "Only .md and .txt files work. For a PDF or Word file, copy and paste the text.",
      );
    }
    input.value = ""; // so picking the same file again still fires
  }

  return (
    <>
      <div className="flex flex-wrap gap-x-5">
        <label
          className={cn(
            "inline-flex min-h-11 items-center font-semibold focus-within:outline-3 focus-within:outline-ring",
            reading ? "text-muted-foreground" : "cursor-pointer underline underline-offset-[3px]",
          )}
        >
          {reading ? "Reading your file..." : readFile ? "Upload a file" : "Upload .md or .txt"}
          <input
            type="file"
            accept={readFile ? undefined : ".md,.markdown,.txt"}
            onChange={upload}
            disabled={reading}
            className="sr-only"
          />
        </label>
        {extra}
      </div>
      <p role="status" className="text-[15px] text-muted-foreground empty:hidden">
        {reading && "This can take up to a minute."}
        {state === "converted" &&
          "This is the text from your file, without your name and contact details. Check that it's complete."}
      </p>
      {(fileError || value.length > max) && (
        <p role="alert" className="text-destructive">
          {fileError ??
            `This is too long: ${value.length.toLocaleString("en-US")} characters, and the limit is ${max.toLocaleString("en-US")}.`}
        </p>
      )}
    </>
  );
}
