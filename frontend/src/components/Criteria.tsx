import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { splitCriteria } from "../../../shared/criteria.ts";
import { parseFacts } from "../../../shared/facts.ts";
import { readDoc } from "../features/api/library.ts";
import { useApp } from "../hooks/useApp";
import { useLoad } from "../hooks/useLoad";
import { interviewerName, samePoints } from "../lib/library";
import { InlineText } from "./InlineForm";
import { LoadFailed } from "./Page";

/** An interviewer's file, split into the description and the list */
export const readInterviewer = async (id: string) =>
  splitCriteria(parseFacts(await readDoc({ kind: "interviewer", id })).text);

/** The list of the built-in interviewer someone is based on; null while it loads */
export function useDefaultList(kind: string | null) {
  const { interviewers } = useApp().library;
  const file = useLoad(
    () => (kind ? readInterviewer(kind) : Promise.resolve(null)),
    `criteria/${kind}`,
  );
  return {
    list: kind ? (file.data?.criteria ?? null) : [],
    name: kind ? interviewerName(interviewers, kind) : null,
    error: file.error,
    reload: file.reload,
  };
}
export type DefaultList = ReturnType<typeof useDefaultList>;

const TITLE = "font-semibold";
const NOTE = "text-[15px] leading-snug text-muted-foreground";

const Scale = () => (
  <p className={NOTE}>
    The 1–10 scale is the same for every interviewer. Points the interview doesn't reach don't lower
    your score.
  </p>
);

/** What a session with this interviewer is scored on */
export function Criteria({ kind, own }: { kind: string | null; own: string[] }) {
  const standard = useDefaultList(kind);
  const mine = own.length > 0;
  const list = mine ? own : standard.list;
  if (!list) {
    if (!standard.error) return null;
    return <LoadFailed message={standard.error} onRetry={standard.reload} />;
  }
  return <CriteriaList list={list} mine={mine} name={standard.name} />;
}

export function CriteriaList({
  list,
  mine,
  name,
}: {
  list: string[];
  /** Theirs, not the default one of the interviewer called `name` */
  mine: boolean;
  name: string | null;
}) {
  return (
    <section className="flex flex-col gap-2">
      <div>
        <p className={TITLE}>You're scored on</p>
        <p className={NOTE}>
          {mine
            ? "Your list"
            : list.length > 0
              ? `Default list for ${name}`
              : "No list. They score by what their description says they care about."}
        </p>
      </div>
      {list.length > 0 && (
        <ul className="flex flex-col gap-1">
          {list.map((c) => (
            <li key={c} className="flex gap-2.5 wrap-anywhere">
              <span aria-hidden className="text-muted-foreground">
                •
              </span>
              {c}
            </li>
          ))}
        </ul>
      )}
      <Scale />
    </section>
  );
}

const MAX_POINTS = 10;
const MAX_CHARS = 200;
const LINK = "min-h-11 text-left font-semibold underline underline-offset-[3px]";

/** The list in the form. value null is the default one, whichever kind is chosen. */
export function CriteriaEditor({
  value,
  standard,
  onChange,
}: {
  value: string[] | null;
  standard: DefaultList;
  onChange: (list: string[] | null) => void;
}) {
  // The list that "Use the default list" replaced, until the next change
  const [undo, setUndo] = useState<{ list: string[]; kind: string | null } | null>(null);
  // The point to go to once it is on the page
  const focus = useRef<number | null>(null);
  const fields = useRef<(HTMLTextAreaElement | null)[]>([]);
  const add = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus.current === null) return;
    (fields.current[focus.current] ?? add.current)?.focus();
    focus.current = null;
  });

  const list = value ?? standard.list;
  const isDefault = value === null || samePoints(value, standard.list ?? []);
  const empty = value !== null && !value.some((p) => p.trim());

  const change = (next: string[]) => {
    setUndo(null);
    onChange(next);
  };
  const insert = (at: number) => {
    if (!list || list.length >= MAX_POINTS) return;
    change(list.toSpliced(at, 0, ""));
    focus.current = at;
  };
  const remove = (at: number, next: number) => {
    if (!list) return;
    change(list.toSpliced(at, 1));
    focus.current = next;
  };

  return (
    <section aria-label="You're scored on" className="flex flex-col gap-1">
      <p className={TITLE}>You're scored on</p>
      {!list && standard.error && <LoadFailed message={standard.error} onRetry={standard.reload} />}
      {!standard.name && !list?.length && value === null ? (
        <p className={NOTE}>Choose the kind of interview to see its list.</p>
      ) : (
        list && (
          <>
            <div className="flex flex-wrap items-center gap-x-5">
              <p role="status" className={NOTE}>
                {empty
                  ? standard.name &&
                    `With no points, the default list for ${standard.name} is used.`
                  : isDefault
                    ? `Default list for ${standard.name}`
                    : "Your list"}
              </p>
              {!isDefault && standard.name && (
                <button
                  type="button"
                  className={LINK}
                  onClick={() => {
                    setUndo({ list, kind: standard.name });
                    onChange(null);
                  }}
                >
                  Use the default list for {standard.name}
                </button>
              )}
              {undo && value === null && undo.kind === standard.name && (
                <button type="button" className={LINK} onClick={() => change(undo.list)}>
                  Undo
                </button>
              )}
            </div>
            <ul className="flex flex-col gap-1">
              {list.map((point, n) => (
                // The points are plain lines, so their place is all that tells them apart
                // oxlint-disable-next-line react/no-array-index-key
                <li key={n} className="flex items-start gap-1">
                  <div className="min-w-0 flex-1">
                    <InlineText
                      label={`Point ${n + 1}`}
                      labelHidden
                      placeholder="For example: Gives numbers"
                      value={point}
                      onChange={(p) => change(list.with(n, p))}
                      maxLength={MAX_CHARS}
                      inputRef={(el) => {
                        fields.current[n] = el;
                      }}
                      onEnter={() => insert(n + 1)}
                      onEmptyBackspace={() => remove(n, Math.max(0, n - 1))}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove point ${n + 1}`}
                    onClick={() => remove(n, Math.min(n, list.length - 2))}
                    className="-mr-2.5 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
                  >
                    <X className="size-5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            {list.length < MAX_POINTS ? (
              <button
                ref={add}
                type="button"
                onClick={() => insert(list.length)}
                className="flex min-h-11 items-center gap-2.5 self-start font-semibold"
              >
                <Plus className="size-5" aria-hidden />
                Add a point
              </button>
            ) : (
              <p className={NOTE}>A list can have {MAX_POINTS} points.</p>
            )}
          </>
        )
      )}
      <Scale />
    </section>
  );
}
