import { Check, ChevronDown, Play, Volume1, Volume2 } from "lucide-react";
import { Popover } from "radix-ui";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/utils";
import { useVoiceSample } from "../hooks/useVoiceSample";
import { lengthLabel } from "../lib/format";
import { isWrongLength, parseMinutes } from "../lib/length";
import { VOICE_GROUPS, VOICES, voiceName } from "../lib/voices";
import { Ring } from "./OrbArt";

const CARD = "rounded-2xl p-4 text-left inset-ring";
export const cardClass = (selected: boolean) =>
  cn(
    CARD,
    selected ? "inset-ring-2 inset-ring-foreground" : "inset-ring-border hover:bg-accent/50",
  );

export function LengthButtons({
  value,
  lengths,
  max,
  field,
  onChange,
}: {
  value: number | null;
  /** Null is no limit */
  lengths: (number | null)[];
  /** The most minutes to choose or type */
  max: number;
  /** The custom field while it is open, for the start buttons */
  field: RefObject<HTMLInputElement | null>;
  onChange: (minutes: number | null) => void;
}) {
  const errorId = useId();
  // What is being typed, and the length from before; null when the field is closed
  const [typing, setTyping] = useState<{ text: string; before: number | null } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = typing !== null;
  useLayoutEffect(() => {
    if (open) field.current?.select();
  }, [open, field]);

  const custom = !lengths.includes(value);
  const wrong = typing !== null && isWrongLength(typing.text, max);
  const box = "min-h-12 p-1 text-center font-semibold";

  function type(text: string) {
    if (!typing) return;
    setTyping({ ...typing, text });
    // Counts right away, so a start button uses it
    onChange(parseMinutes(text, max) ?? typing.before);
  }
  function close() {
    flushSync(() => setTyping(null));
    button.current?.focus();
  }

  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="Length" className="grid grid-cols-3 gap-2">
        {lengths.map((l) => (
          <button
            key={String(l)}
            type="button"
            aria-pressed={!open && l === value}
            disabled={l !== null && l > max}
            onClick={() => onChange(l)}
            className={cn(
              cardClass(!open && l === value),
              box,
              "disabled:pointer-events-none disabled:opacity-50",
            )}
          >
            {lengthLabel(l)}
          </button>
        ))}
        {typing ? (
          <label
            // Pressing "min" must not take the focus from the field, which closes it
            onMouseDown={(e) => e.target !== field.current && e.preventDefault()}
            className={cn(
              cardClass(true),
              box,
              "flex cursor-text items-center justify-center gap-1",
            )}
          >
            <input
              ref={field}
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              aria-label="Custom length in minutes"
              aria-invalid={wrong}
              aria-describedby={wrong ? errorId : undefined}
              value={typing.text}
              onChange={(e) => type(e.target.value)}
              onBlur={() => setTyping(null)}
              onKeyDown={(e) => {
                if (e.key !== "Escape" && e.key !== "Enter") return;
                // Else the same key press opens it again
                e.preventDefault();
                if (e.key === "Escape") onChange(typing.before);
                close();
              }}
              style={{ width: `${Math.max(2, typing.text.length) + 0.5}ch` }}
              className="bg-transparent text-right outline-none"
            />
            min
          </label>
        ) : (
          <button
            ref={button}
            type="button"
            aria-pressed={custom}
            aria-label={custom ? `${lengthLabel(value)}, custom length` : "Custom length"}
            onClick={() => setTyping({ text: value === null ? "" : String(value), before: value })}
            className={cn(cardClass(custom), box)}
          >
            {custom ? lengthLabel(value) : "Custom"}
          </button>
        )}
      </div>
      {wrong && (
        <p id={errorId} role="alert" className="text-[15px] text-destructive">
          {max === 1 ? "Only 1 minute is left." : `Choose 1 to ${max} minutes.`}
        </p>
      )}
    </div>
  );
}

/** All 21 voices in two groups, opened at the current one */
export function VoiceList({
  value,
  onChange,
  samples,
  className,
}: {
  value: string;
  onChange: (voice: string) => void;
  /** Adds a button to hear each voice; not in a call, where it would talk over the interviewer */
  samples?: boolean;
  className?: string;
}) {
  const sample = useVoiceSample();
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // A frame later: in a panel, the height is known only then
    const frame = requestAnimationFrame(() => current.current?.scrollIntoView({ block: "center" }));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <>
      <div role="group" aria-label="Voices" className={cn("overflow-y-auto", className)}>
        {VOICE_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="pt-3 pb-1 text-[15px] text-muted-foreground">{group.label}</div>
            {group.voices.map((v) => (
              <div key={v.id} className="flex items-center gap-2">
                {samples && (
                  <button
                    type="button"
                    aria-label={`${v.id === sample.playing ? "Stop" : "Hear"} ${v.name}`}
                    onClick={() => sample.toggle(v.id)}
                    className="-ml-1.5 flex size-11 shrink-0 items-center justify-center rounded-xl -outline-offset-2 hover:bg-accent"
                  >
                    {v.id === sample.playing ? (
                      <Volume1 className="size-5" aria-hidden />
                    ) : (
                      <Play className="size-5" aria-hidden />
                    )}
                  </button>
                )}
                <button
                  ref={v.id === value ? current : undefined}
                  type="button"
                  aria-pressed={v.id === value}
                  onClick={() => onChange(v.id)}
                  className="flex min-h-14 min-w-0 flex-1 items-center gap-3 text-left -outline-offset-2"
                >
                  <Ring voice={v.id} className="size-[30px]" />
                  <span className="flex-1 leading-snug">
                    <span className="block font-semibold">{v.name}</span>
                    <span className="block text-[15px] text-muted-foreground">{v.description}</span>
                  </span>
                  {v.id === value && (
                    <Check className="mr-1.5 size-5 shrink-0 text-primary" aria-hidden />
                  )}
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>
      {sample.failed && (
        <p role="alert" className="px-1.5 pt-3 text-[15px] text-destructive">
          Couldn't play {voiceName(sample.failed)}. You can still choose it.
        </p>
      )}
    </>
  );
}

/** A row, or a box, that opens a small panel over the page */
function PickerRow({
  label,
  value,
  icon,
  boxed,
  children,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  boxed?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        className={cn(
          "flex min-h-15 w-full min-w-0 items-center gap-2.5 text-left",
          boxed &&
            "rounded-2xl border px-3 leading-snug hover:bg-accent/50 max-[22rem]:gap-1.5 max-[22rem]:px-2",
        )}
      >
        {icon}
        {boxed ? (
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-muted-foreground">{label}</span>{" "}
            <span className="block truncate font-semibold">{value}</span>
          </span>
        ) : (
          <span className="flex-1">
            {label}: <span className="font-semibold">{value}</span>
          </span>
        )}
        <ChevronDown className="size-[18px] shrink-0" aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={label}
          sideOffset={6}
          collisionPadding={12}
          className="z-50 flex max-h-(--radix-popover-content-available-height) w-(--radix-popover-trigger-width) min-w-[min(22rem,calc(100vw-1.5rem))] animate-in flex-col overflow-y-auto rounded-3xl border bg-popover p-3 shadow-xl fade-in outline-none"
        >
          {children(() => setOpen(false))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function VoicePicker({
  value,
  onChange,
  boxed,
}: {
  value: string;
  onChange: (v: string) => void;
  boxed?: boolean;
}) {
  return (
    <PickerRow
      label="Voice"
      boxed={boxed}
      value={voiceName(value)}
      icon={<Volume2 className="size-5 shrink-0 text-primary" aria-hidden />}
    >
      {(close) => (
        <VoiceList
          value={value}
          onChange={(v) => {
            onChange(v);
            close();
          }}
          samples
          className="max-h-72 min-h-24 px-1.5"
        />
      )}
    </PickerRow>
  );
}

/** The orb follows the voice until someone picks another one */
export function OrbPicker({
  orb,
  matchesVoice,
  onChange,
}: {
  orb: string;
  matchesVoice: boolean;
  onChange: (orb: string | null) => void;
}) {
  return (
    <PickerRow
      label="Orb"
      boxed
      value={matchesVoice ? "Matches" : voiceName(orb)}
      icon={<Ring voice={orb} className="size-5 shrink-0" />}
    >
      {(close) => (
        <>
          <div
            role="group"
            aria-label="Orbs"
            className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-0.5"
          >
            {VOICES.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-label={v.name}
                aria-pressed={v.id === orb}
                onClick={() => {
                  onChange(v.id);
                  close();
                }}
                className={cn(
                  "flex h-[46px] items-center justify-center rounded-xl hover:bg-accent",
                  v.id === orb && "inset-ring-2 inset-ring-foreground",
                )}
              >
                <Ring voice={v.id} className="size-8" />
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              onChange(null);
              close();
            }}
            className="mt-1 min-h-11 w-full rounded-xl font-semibold hover:bg-accent"
          >
            Match the voice
          </button>
        </>
      )}
    </PickerRow>
  );
}
