import { Dialog } from "radix-ui";
import { type ChangeEvent, type FormEvent, useEffect, useState } from "react";
import { type FileKind, fetchFile, fetchSampleResume, saveFile } from "../features/api/client";
import { Button } from "./ui/button";
import { Label } from "./ui/label";

interface FileEditorProps {
  kind: FileKind;
  /** The file to edit; null adds a new one */
  name: string | null;
  onSaved: (name: string) => Promise<void>;
  onClose: () => void;
}

const COPY = {
  resume: {
    add: "Add your resume",
    edit: "Edit resume",
    name: "Your name",
    content: "Resume",
    placeholder: "Paste your resume here: roles, dates, what you did, skills...",
  },
  position: {
    add: "Add a position",
    edit: "Edit position",
    name: "Position name",
    content: "Job description",
    placeholder: "Paste the job description here...",
  },
};

const FIELD =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-base text-card-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-emerald-500/50 disabled:opacity-50 sm:text-sm";
const LINK =
  "cursor-pointer text-xs text-emerald-400/70 underline underline-offset-2 transition-colors hover:text-emerald-400 focus-within:text-emerald-400";

export default function FileEditor({ kind, name, onSaved, onClose }: FileEditorProps) {
  const copy = COPY[kind];
  const [newName, setNewName] = useState("");
  const [content, setContent] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "saving">(name ? "loading" : "ready");
  // An existing file that failed to load must not be overwritten with an empty editor
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = status !== "ready" || loadFailed;

  useEffect(() => {
    if (!name) return;
    let current = true;
    fetchFile(kind, name)
      .then((text) => current && setContent(text))
      .catch((err: Error) => {
        if (!current) return;
        setLoadFailed(true);
        setError(err.message);
      })
      .finally(() => current && setStatus("ready"));
    return () => {
      current = false;
    };
  }, [kind, name]);

  async function handleUpload(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    // The picker's filter can be bypassed, and a PDF read as text is garbage
    if (/\.(md|markdown|txt)$/i.test(file.name)) {
      setContent(await file.text());
      setError(null);
    } else {
      setError("Only .md and .txt files work. For a PDF or Word file, copy and paste the text.");
    }
    input.value = ""; // so picking the same file again still fires
  }

  async function handleSample() {
    try {
      const sample = await fetchSampleResume();
      setNewName(sample.name);
      setContent(sample.content);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const target = name ?? newName.trim();
    setStatus("saving");
    setError(null);
    try {
      await saveFile(kind, target, content, { create: name === null });
      await onSaved(target);
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setStatus("ready");
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          // A stray click outside shouldn't throw away pasted text
          onInteractOutside={(e) => e.preventDefault()}
          className="fixed top-1/2 left-1/2 z-50 max-h-[95dvh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-white/[0.08] bg-card p-6"
        >
          <Dialog.Title className="mb-5 text-lg font-semibold">
            {name ? `${copy.edit}: ${name}` : copy.add}
          </Dialog.Title>
          <form onSubmit={handleSubmit} className="space-y-5">
            {!name && (
              <div className="space-y-2">
                <Label htmlFor="file-name" className="text-muted-foreground">
                  {copy.name}
                </Label>
                <input
                  id="file-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={80}
                  className={FIELD}
                />
              </div>
            )}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="file-content" className="text-muted-foreground">
                  {copy.content}
                </Label>
                <div className="flex gap-4">
                  {kind === "resume" && !name && (
                    <button type="button" onClick={handleSample} className={LINK}>
                      use a sample
                    </button>
                  )}
                  <label className={LINK}>
                    upload .md or .txt
                    <input
                      type="file"
                      accept=".md,.markdown,.txt"
                      onChange={handleUpload}
                      disabled={busy}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
              <textarea
                id="file-content"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={status === "loading" ? "Loading..." : copy.placeholder}
                disabled={busy}
                rows={14}
                className={`${FIELD} custom-scrollbar resize-y`}
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-300">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-3">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy || !content.trim() || !(name ?? newName.trim())}
                className="bg-emerald-500 text-white hover:bg-emerald-600"
              >
                {status === "saving" ? "Saving..." : "Save"}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
