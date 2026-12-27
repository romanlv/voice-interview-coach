import { Archive, ArchiveRestore, ChevronRight, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { cn } from "@/lib/utils";
import { splitCriteria } from "../../../shared/criteria.ts";
import { parseFacts } from "../../../shared/facts.ts";
import { type InterviewerItem, readDoc, setStatus } from "../features/api/library.ts";
import { useApp } from "../hooks/useApp";
import { useLoad } from "../hooks/useLoad";
import {
  fullName,
  interviewerName,
  isOwnVersion,
  positionLabel,
  positionName,
  shortName,
} from "../lib/library";
import { hrefFor, leave, redirect, type Route } from "../lib/router";
import { voiceName } from "../lib/voices";
import { AdLink } from "./AdLink";
import { Criteria } from "./Criteria";
import { InterviewerEditor, PositionEditor, ResumeEditor } from "./editors";
import { FileMenu } from "./FileMenu";
import { Markdown } from "./Markdown";
import { LoadFailed, Loading, Notice, Page } from "./Page";
import { SessionList } from "./SessionList";
import { Button } from "./ui/button";

const FILES: Route = { page: "files" };

function Row({
  to,
  title,
  detail,
  quiet,
}: {
  to: Route;
  title: string;
  detail?: string | null;
  quiet?: boolean;
}) {
  return (
    <a
      href={hrefFor(to)}
      className={cn("flex min-h-13 items-center gap-3 py-2", quiet && "text-muted-foreground")}
    >
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
        <span className="min-w-0 grow basis-[min-content] font-semibold wrap-break-word">
          {title}
        </span>
        {detail && (
          <span className="max-w-full text-[15px] wrap-break-word text-muted-foreground">
            {detail}
          </span>
        )}
      </span>
      <ChevronRight className="size-5 shrink-0" aria-hidden />
    </a>
  );
}

/** Shown instead of a page's content until the lists are there */
function useLibraryState(needsRecord = false): ReactNode {
  const { library } = useApp();
  if (library.error) return <LoadFailed message={library.error} onRetry={library.retry} />;
  if (!library.loaded) return <Loading />;
  if (needsRecord && !library.candidate) {
    return (
      <Notice title="No profile yet">Add your resume on the first page to get started.</Notice>
    );
  }
  return needsRecord && !library.record ? <Loading /> : null;
}

const TITLE = "text-xl font-semibold";
const ROWS = "mt-1 divide-y";

/** What is still in use comes first */
const ordered = <T extends { status: "active" | "archived" }>(items: T[]) => [
  ...items.filter((i) => i.status === "active"),
  ...items.filter((i) => i.status === "archived"),
];

/** Every saved file, one tap away */
export function FilesPage() {
  const { library } = useApp();
  const state = useLibraryState(true);
  return (
    <Page title="Files">
      {state ?? (
        <>
          <section>
            <h2 className={TITLE}>About you</h2>
            <div className={ROWS}>
              <Row to={{ page: "resume" }} title="Resume" />
            </div>
          </section>
          <section>
            <h2 className={TITLE}>Job descriptions</h2>
            <div className={ROWS}>
              {ordered(library.positions).map((p) => {
                const { primary, secondary } = positionLabel(p);
                const archived = p.status === "archived";
                return (
                  <Row
                    key={p.id}
                    to={{ page: "job", id: p.id }}
                    title={primary}
                    detail={archived ? "Archived" : secondary}
                    quiet={archived}
                  />
                );
              })}
              <AddRow to={{ page: "new-position", from: "files" }}>Add a position</AddRow>
            </div>
          </section>
          <section>
            <h2 className={TITLE}>Interviewers</h2>
            <p className="text-muted-foreground">
              They decide what you're asked and how you're scored.
            </p>
            <div className={ROWS}>
              {ordered(library.interviewers).map((i) => {
                const archived = i.status === "archived";
                return (
                  <Row
                    key={i.id}
                    to={{ page: "interviewer", id: i.id }}
                    title={shortName(i)}
                    detail={
                      archived
                        ? "Archived"
                        : i.kind === "generic"
                          ? null
                          : isOwnVersion(i, library.interviewers)
                            ? "Your version"
                            : describePerson(i)
                    }
                    quiet={archived}
                  />
                );
              })}
              <AddRow to={{ page: "new-interviewer" }}>Add an interviewer</AddRow>
            </div>
          </section>
        </>
      )}
    </Page>
  );
}

const FILTER =
  "inline-flex min-h-11 max-w-full items-center rounded-full px-4.5 font-semibold inset-ring inset-ring-border hover:bg-accent/50 aria-pressed:inset-ring-2 aria-pressed:inset-ring-foreground";

/** The coach's notes and every session. position: see the route */
export function FeedbackPage({ position }: { position?: string }) {
  const { library } = useApp();
  const { sessions, positions, record } = library;
  const state = useLibraryState(true);
  const groups = [...new Set(sessions.map((s) => s.position ?? "none"))];
  const chosen = groups.find((g) => g === position);
  const shown = chosen ? sessions.filter((s) => (s.position ?? "none") === chosen) : sessions;
  const filter = (id: string | undefined, name: string) => (
    <button
      key={name + id}
      type="button"
      aria-pressed={id === chosen}
      onClick={() => redirect({ page: "feedback", position: id })}
      className={FILTER}
    >
      <span className="truncate">{name}</span>
    </button>
  );
  return (
    <Page title="Feedback">
      {state ?? (
        <>
          <a
            href={hrefFor({ page: "notes" })}
            className="flex items-center gap-4 rounded-[20px] bg-panel px-5 py-4 leading-snug hover:bg-accent"
          >
            <span className="flex-1">
              <span className="block text-lg font-semibold">Coach's notes</span>
              {record?.hasProfile
                ? "What to practice next, strong areas and patterns"
                : "They start after your first scored session"}
            </span>
            <ChevronRight className="size-5 shrink-0" aria-hidden />
          </a>
          {groups.length > 1 && (
            <div role="group" aria-label="Show sessions for" className="flex flex-wrap gap-2">
              {filter(undefined, "All")}
              {groups.map((g) => filter(g, positionName(positions, g === "none" ? null : g)))}
            </div>
          )}
          {sessions.length ? (
            <SessionList
              key={chosen}
              sessions={shown}
              from={chosen ? "filtered" : "feedback"}
              first={20}
            />
          ) : (
            <Notice title="No sessions yet">Your feedback and transcripts will be here.</Notice>
          )}
        </>
      )}
    </Page>
  );
}

export function NotesPage() {
  const { library } = useApp();
  const state = useLibraryState(true);
  return (
    <>
      {state || !library.record?.hasProfile ? (
        <Page title="Coach's notes" back={{ page: "feedback" }} backLabel="Feedback">
          {state ?? (
            <Notice title="No notes yet">
              <NotesStatus />
              After each scored session, the coach writes down what to practice next, what is strong
              and what needs work.
            </Notice>
          )}
        </Page>
      ) : (
        <Notes />
      )}
    </>
  );
}

function Notes() {
  const { library } = useApp();
  // Loads again when an update finishes
  const updated = library.sessions[0];
  const file = useLoad(
    () => readDoc({ kind: "notes", candidate: library.candidate }),
    `${library.candidate}/${updated?.name}/${updated?.notesStatus}`,
  );
  return (
    <Page
      title="Coach's notes"
      back={{ page: "feedback" }}
      backLabel="Feedback"
      action={file.data && <FileMenu fileName="coach-notes.md" text={file.data} />}
    >
      <NotesStatus />
      {file.error && <LoadFailed message={file.error} onRetry={file.reload} />}
      {file.data !== null && (
        // The page already has a title
        <Markdown>{parseFacts(file.data).text.replace(/^\s*# .*\n/, "")}</Markdown>
      )}
      {file.data === null && !file.error && <Loading />}
    </Page>
  );
}

function NotesStatus() {
  const { library } = useApp();
  const latest = library.sessions.find((s) => s.notesStatus !== null);
  if (latest?.notesStatus === "updating") {
    return (
      <p role="status" className="rounded-2xl bg-panel px-5 py-4">
        The coach is updating these notes after your last session.
      </p>
    );
  }
  if (latest?.notesStatus === "failed") {
    return (
      <p role="status" className="rounded-2xl bg-panel px-5 py-4">
        The last update didn't work, so your latest session isn't included yet.
      </p>
    );
  }
  return null;
}

function EditButton({ autoFocus, onClick }: { autoFocus: boolean; onClick: () => void }) {
  return (
    <Button variant="outline" size="sm" autoFocus={autoFocus} onClick={onClick}>
      Edit
    </Button>
  );
}

export function ResumePage() {
  const { library } = useApp();
  const state = useLibraryState(true);
  const [editing, setEditing] = useState<boolean | null>(null);
  // Shown at once after saving, without loading it again
  const [saved, setSaved] = useState<string | null>(null);
  const has = Boolean(library.record?.hasResume);
  const file = useLoad(
    () => (has ? readDoc({ kind: "resume", candidate: library.candidate }) : Promise.resolve("")),
    `${library.candidate}/${has}`,
  );
  const text = saved ?? file.data;
  const edit = () => setEditing(true);
  return (
    <Page
      title="Resume"
      back={FILES}
      backLabel="Files"
      action={
        text &&
        !editing && (
          <span className="flex shrink-0 items-center gap-2">
            <EditButton autoFocus={editing === false} onClick={edit} />
            <FileMenu fileName="resume.md" text={text} />
          </span>
        )
      }
    >
      {state ??
        (file.error && text === null ? (
          <LoadFailed message={file.error} onRetry={file.reload} />
        ) : text === null ? (
          <Loading />
        ) : editing ? (
          <ResumeEditor
            candidate={library.candidate}
            original={text}
            onCancel={() => setEditing(false)}
            onSaved={(_, content) => {
              setSaved(content);
              setEditing(false);
            }}
          />
        ) : text ? (
          <Markdown>{text}</Markdown>
        ) : (
          <Notice
            title="No resume yet"
            action={
              <Button variant="dark" size="sm" onClick={edit}>
                Add it
              </Button>
            }
          >
            The interviewer asks better questions when they can read it.
          </Notice>
        ))}
    </Page>
  );
}

function AddRow({ to, children }: { to: Route; children: ReactNode }) {
  return (
    <a href={hrefFor(to)} className="flex min-h-13 items-center gap-3 py-2 font-semibold">
      <Plus className="size-5" aria-hidden />
      {children}
    </a>
  );
}

// Everything is added on a page of its own, so nothing else is in the way

export function NewPositionPage({ from }: { from: "home" | "files" }) {
  const state = useLibraryState();
  return (
    <Page
      title="Add a position"
      back={{ page: from }}
      backLabel={from === "home" ? "Positions" : "Files"}
    >
      {state ?? (
        <PositionEditor
          id={null}
          onSaved={(id) => redirect({ page: "position", id })}
          onCancel={() => leave({ page: from })}
        />
      )}
    </Page>
  );
}

/** position: see the route */
export function NewInterviewerPage({
  position: id,
  basedOn,
}: {
  position?: string | null;
  basedOn?: string;
}) {
  const { library } = useApp();
  const state = useLibraryState();
  const position = library.positions.find((p) => p.id === id);
  const back: Route = id === undefined ? FILES : { page: "position", id };
  const model = library.interviewers.find((i) => i.id === basedOn && i.kind === "generic");
  return (
    <Page
      title={model ? `Your version of ${shortName(model)}` : "Add an interviewer"}
      back={back}
      backLabel={position ? positionLabel(position).primary : id === undefined ? "Files" : "Back"}
    >
      {state ?? (
        <InterviewerEditor
          id={null}
          position={id}
          basedOn={basedOn}
          onSaved={(interviewer) =>
            redirect(back.page === "position" ? { ...back, interviewer } : back)
          }
          onCancel={() => leave(back)}
        />
      )}
    </Page>
  );
}

export function NewProfilePage() {
  const { library } = useApp();
  const state = useLibraryState();
  const back: Route = { page: "home" };
  return (
    <Page
      title={library.candidates.length ? "Add a profile" : "Add your resume"}
      back={back}
      backLabel="Back"
    >
      {state ?? (
        <ResumeEditor
          candidate={null}
          onSaved={() => redirect({ page: "home" })}
          onCancel={() => leave(back)}
        />
      )}
    </Page>
  );
}

/** The text of one job or interviewer, with editing and archiving */
function DocPage({
  kind,
  id,
  title,
  subtitle,
  status,
  editable = true,
  back,
  backLabel,
  onEdited,
  scoredBy,
  action,
  children,
}: {
  kind: "position" | "interviewer";
  id: string;
  title: string;
  subtitle?: string | null;
  status: "active" | "archived";
  editable?: boolean;
  back: Route;
  backLabel: string;
  /** Given when it was opened to be edited: where to go after that */
  onEdited?: () => void;
  /** For an interviewer: whose default list applies */
  scoredBy?: string | null;
  /** Beside the title */
  action?: ReactNode;
  /** Above the text */
  children?: ReactNode;
}) {
  const { library } = useApp();
  const [editing, setEditing] = useState(onEdited ? true : null);
  // Shown at once after saving, without loading it again
  const [saved, setSaved] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const file = useLoad(() => readDoc({ kind, id }), `${kind}/${id}/${version}`);
  const content = saved ?? file.data;
  const full = content === null ? null : parseFacts(content).text.trim();
  const interviewer = kind === "interviewer" && full !== null ? splitCriteria(full) : null;
  const text = interviewer?.description ?? full;

  async function toggle() {
    setError(null);
    try {
      await setStatus(
        kind === "position" ? "positions" : "interviewers",
        id,
        status === "active" ? "archived" : "active",
      );
      await library.reload();
      setSaved(null);
      setVersion(version + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }
  // Only once its text is there, so a failed load can't end in saving an empty form
  const showForm = editing === true && content !== null;
  const actions = [
    status === "active"
      ? { label: "Archive", icon: <Archive aria-hidden />, onSelect: toggle }
      : { label: "Restore", icon: <ArchiveRestore aria-hidden />, onSelect: toggle },
  ];
  const editor = {
    id,
    original: content ?? "",
    onCancel: onEdited ?? (() => setEditing(false)),
    onSaved: (_: string, newContent: string) => {
      if (onEdited) return onEdited();
      setSaved(newContent);
      setEditing(false);
    },
  };
  return (
    <Page
      title={title}
      back={back}
      backLabel={backLabel}
      action={
        content !== null &&
        !editing && (
          <span className="flex shrink-0 items-center gap-2">
            {action}
            {editable && (
              <EditButton autoFocus={editing === false} onClick={() => setEditing(true)} />
            )}
            <FileMenu fileName={`${id}.md`} text={content} actions={editable ? actions : []} />
          </span>
        )
      }
      subtitle={subtitle}
      titleHidden={showForm}
    >
      {status === "archived" && (
        <p className="rounded-2xl bg-panel px-5 py-4">
          Archived. It isn't offered for new interviews.
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {showForm ? (
        kind === "position" ? (
          <PositionEditor {...editor} />
        ) : (
          <InterviewerEditor {...editor} />
        )
      ) : (
        <>
          {children}
          {file.error && content === null && (
            <LoadFailed message={file.error} onRetry={file.reload} />
          )}
          {text === null && !file.error && <Loading />}
          {text === "" && <p className="text-muted-foreground">No description yet.</p>}
          {text && <Markdown>{text}</Markdown>}
          {interviewer && (
            <Criteria kind={scoredBy ?? null} own={editable ? interviewer.criteria : []} />
          )}
        </>
      )}
    </Page>
  );
}

export function JobPage({
  id,
  from,
  edit,
}: {
  id: string;
  from?: "home" | "position";
  edit?: boolean;
}) {
  const { library } = useApp();
  const state = useLibraryState();
  const position = library.positions.find((p) => p.id === id);
  if (!position) {
    return (
      <Page title="Job description" back={FILES} backLabel="Files">
        {state ?? <Notice title="This position isn't here any more" />}
      </Page>
    );
  }
  const { primary, secondary } = positionLabel(position);
  const back: Route =
    from === "position" ? { page: "position", id } : { page: from === "home" ? "home" : "files" };
  return (
    <DocPage
      key={id}
      kind="position"
      id={id}
      back={back}
      backLabel={from === "position" ? primary : from ? "Positions" : "Files"}
      onEdited={edit ? () => leave(back) : undefined}
      title={primary}
      subtitle={secondary}
      status={position.status}
    >
      {position.url && <AdLink url={position.url} />}
    </DocPage>
  );
}

const describePerson = (i: InterviewerItem) =>
  [i.name && i.title, i.company].filter(Boolean).join(", ") || i.focus;

export function InterviewerPage({ id, editFor }: { id: string; editFor?: string | null }) {
  const { library, settings } = useApp();
  const state = useLibraryState();
  const person = library.interviewers.find((i) => i.id === id);
  if (!person) {
    return (
      <Page title="Interviewer" back={FILES} backLabel="Files">
        {state ?? <Notice title="This interviewer isn't here any more" />}
      </Page>
    );
  }
  const position = library.positions.find((p) => p.id === person.position);
  const opener = library.positions.find((p) => p.id === editFor);
  const back: Route =
    editFor === undefined ? FILES : { page: "position", id: editFor, interviewer: id };
  const kind = library.interviewers.find((i) => i.id === person.basedOn);
  const facts = [
    person.basedOn && ["Kind of interview", kind ? fullName(kind) : person.basedOn],
    person.kind === "specific" && [
      "Position",
      position ? positionLabel(position).primary : "All positions",
    ],
    ["Voice", voiceName(settings.voiceFor(id, library.interviewers))],
  ].filter((f): f is string[] => Array.isArray(f));
  return (
    <DocPage
      key={id}
      kind="interviewer"
      id={id}
      back={back}
      backLabel={opener ? positionLabel(opener).primary : editFor === undefined ? "Files" : "Back"}
      onEdited={editFor === undefined ? undefined : () => leave(back)}
      scoredBy={person.kind === "generic" ? id : person.basedOn}
      action={
        person.kind === "generic" && (
          <Button asChild variant="outline" size="sm">
            <a href={hrefFor({ page: "new-interviewer", basedOn: id })}>Make your own version</a>
          </Button>
        )
      }
      title={interviewerName(library.interviewers, id)}
      subtitle={
        isOwnVersion(person, library.interviewers) ? "Your version" : describePerson(person)
      }
      status={person.status}
      editable={person.kind === "specific"}
    >
      <dl className="divide-y border-y">
        {facts.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-6 py-3.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-medium wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
    </DocPage>
  );
}
