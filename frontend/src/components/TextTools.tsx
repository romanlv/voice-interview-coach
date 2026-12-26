import { type ChangeEvent, type ReactNode, useState } from "react";

/** Under a long text: reading it from a file, other ways to fill it, and what is wrong with it */
export function TextTools({
  value,
  onChange,
  max,
  extra,
}: {
  value: string;
  onChange: (value: string) => void;
  max: number;
  extra?: ReactNode;
}) {
  const [fileError, setFileError] = useState<string | null>(null);

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    // The picker's filter can be bypassed, and a PDF read as text is garbage
    if (/\.(md|markdown|txt)$/i.test(file.name)) {
      onChange(await file.text());
      setFileError(null);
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
        <label className="inline-flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-[3px] focus-within:outline-3 focus-within:outline-ring">
          Upload .md or .txt
          <input type="file" accept=".md,.markdown,.txt" onChange={upload} className="sr-only" />
        </label>
        {extra}
      </div>
      {(fileError || value.length > max) && (
        <p role="alert" className="text-destructive">
          {fileError ??
            `This is too long: ${value.length.toLocaleString("en-US")} characters, and the limit is ${max.toLocaleString("en-US")}.`}
        </p>
      )}
    </>
  );
}
