import { ChevronDown } from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import type { Draft } from "../hooks/useDraft";
import { Button } from "./ui/button";

const SIZES = {
  heading: "text-[28px] leading-tight font-semibold tracking-tight",
  line: "text-[17px]",
  text: "text-base",
};

/** Text that is edited where it is read: it looks like the page and grows with what is typed. */
export function InlineText({
  label,
  labelHidden,
  hint,
  placeholder,
  value,
  onChange,
  size = "line",
  maxLength,
  inputRef,
  onEnter,
  onBlur,
  onEmptyBackspace,
}: {
  label: string;
  labelHidden?: boolean;
  /** Stays visible while typing, unlike the placeholder */
  hint?: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** Only "text" can have more than one line */
  size?: keyof typeof SIZES;
  maxLength?: number;
  inputRef?: Ref<HTMLTextAreaElement>;
  /** Instead of saving the form */
  onEnter?: () => void;
  onBlur?: () => void;
  onEmptyBackspace?: () => void;
}) {
  const id = useId();
  const long = size === "text";
  // Both layers must break lines in the same places
  const layer = "col-start-1 row-start-1 min-w-0 py-1.5 whitespace-pre-wrap wrap-anywhere";
  return (
    <div>
      <label
        htmlFor={id}
        className={cn(
          "text-[15px]",
          labelHidden ? "sr-only" : hint ? "text-base font-semibold" : "text-muted-foreground",
        )}
      >
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-[15px] leading-snug text-muted-foreground">
          {hint}
        </p>
      )}
      <div
        className={cn(
          "grid grid-cols-[minmax(0,1fr)] border-input focus-within:border-foreground",
          // Long text sits under its explanation, so only a box shows where it starts
          long
            ? "mt-2 rounded-xl border px-3.5 py-1.5 focus-within:inset-ring focus-within:inset-ring-foreground"
            : "border-b focus-within:shadow-[0_1px_0_var(--foreground)]",
          SIZES[size],
        )}
      >
        {/* The same text, unseen, gives the field its height */}
        <div aria-hidden className={cn(layer, "invisible", long && "min-h-32")}>
          {value || placeholder}
          {"\n"}
        </div>
        <textarea
          id={id}
          ref={inputRef}
          onBlur={onBlur}
          aria-describedby={hint && `${id}-hint`}
          rows={1}
          value={value}
          placeholder={placeholder}
          maxLength={maxLength}
          onChange={(e) =>
            onChange(long ? e.target.value : e.target.value.replace(/\s*\n\s*/g, " "))
          }
          onKeyDown={(e) => {
            if (long || e.nativeEvent.isComposing) return;
            if (e.key === "Backspace" && !value && onEmptyBackspace) {
              e.preventDefault();
              onEmptyBackspace();
            }
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (onEnter) onEnter();
            else e.currentTarget.form?.requestSubmit();
          }}
          className={cn(
            layer,
            "resize-none overflow-hidden bg-transparent outline-none placeholder:text-muted-foreground placeholder:opacity-100",
          )}
        />
      </div>
    </div>
  );
}

/** A fact with its choices, laid out like the facts on an interviewer's page */
export function InlineSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  const id = useId();
  return (
    <div className="relative flex min-h-13 items-center gap-4">
      <label htmlFor={id} className="shrink-0">
        {label}
      </label>
      {/* The phone's own picker is easier to use here than a custom one */}
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-13 min-w-0 flex-1 appearance-none truncate bg-transparent pr-7 text-right font-semibold [text-align-last:right]"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-0 size-[18px]" aria-hidden />
    </div>
  );
}

interface InlineFormProps {
  title: string;
  saveLabel?: string;
  draft: Draft;
  canSave: boolean;
  /** What is still needed before it can be saved */
  missing?: string | false;
  /** Rejects with a message to show; the form and its text stay */
  onSave: () => Promise<void>;
  onCancel: () => void;
  children: ReactNode;
}

/** The form that every kind of saved text uses. It is the content of its page. */
export function InlineForm({
  title,
  saveLabel = "Save",
  draft,
  canSave,
  missing,
  onSave,
  onCancel,
  children,
}: InlineFormProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const first = form.current?.querySelector("textarea");
    // A long text opens at its start
    if (first?.value.includes("\n")) first.setSelectionRange(0, 0);
    first?.focus({ preventScroll: true });
  }, []);

  const { dirty } = draft;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave();
      draft.clear();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  const discard = () => {
    draft.clear();
    onCancel();
  };
  const cancel = () => {
    if (saving) return;
    if (dirty) setConfirming(true);
    else discard();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // An open list of voices closes first
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (form.current?.contains(e.target as Node)) cancel();
  };

  return (
    <form
      ref={form}
      aria-label={title}
      data-form
      onSubmit={submit}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-5"
    >
      {draft.restored && (
        <p role="status" className="text-[15px] text-muted-foreground">
          What you typed earlier is still here. It isn't saved yet.
        </p>
      )}
      {children}
      <div className="sticky bottom-0 z-10 -mx-6 flex flex-col gap-2 border-t bg-background px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:mx-0 sm:px-0">
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {confirming ? (
          <div role="alert" className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <p className="font-semibold">Discard your changes?</p>
            <Button
              type="button"
              size="sm"
              variant="dark"
              // The button that had the focus is gone
              autoFocus
              onClick={() => setConfirming(false)}
            >
              Keep editing
            </Button>
            <Button type="button" size="inline" variant="link" onClick={discard}>
              Discard
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Button type="submit" size="sm" variant="dark" disabled={!canSave || saving}>
              {saving ? "Saving..." : saveLabel}
            </Button>
            <Button type="button" variant="link" size="inline" onClick={cancel} disabled={saving}>
              Cancel
            </Button>
            {missing && <p className="text-[15px] text-muted-foreground">{missing}</p>}
          </div>
        )}
      </div>
    </form>
  );
}
