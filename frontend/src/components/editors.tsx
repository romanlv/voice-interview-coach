import { useEffect, useRef, useState } from "react";
import { joinCriteria, splitCriteria } from "../../../shared/criteria.ts";
import { toWebAddress } from "../../../shared/documents.ts";
import { parseFacts, setFacts } from "../../../shared/facts.ts";
import { fetchSampleResume, readResumeFile } from "../features/api/client";
import { createDoc, type Doc, replaceDoc } from "../features/api/library.ts";
import { addFile } from "../features/api/space.ts";
import { useApp } from "../hooks/useApp";
import { useDraft } from "../hooks/useDraft";
import {
  fullName,
  isProfileName,
  positionLabel,
  samePoints,
  shortName,
  toFileId,
} from "../lib/library";
import { charLimit } from "../lib/limits";
import { fillPosition, type PositionText } from "../lib/position";
import { VoicePicker } from "./Choices";
import { CriteriaEditor, useDefaultList } from "./Criteria";
import { InlineForm, InlineSelect, InlineText } from "./InlineForm";
import { JobLink } from "./JobLink";
import { Notice } from "./Page";
import { TextTools } from "./TextTools";
import { Button } from "./ui/button";

/** A blank line between the facts and the text */
const compose = (original: string, facts: Record<string, string>, text: string) =>
  setFacts(original, facts, `\n${text.trim()}\n`);

/** Saves under the first free name: "acme", "acme-2", ... */
async function createUnder(id: string, doc: (id: string) => Doc, content: string) {
  for (let n = 1; n <= 50; n++) {
    const name = n === 1 ? id : `${id}-${n}`;
    // One name at a time, because each answer decides whether to try the next
    // oxlint-disable-next-line no-await-in-loop
    if (await createDoc(doc(name), content)) return name;
  }
  throw new Error("Saving failed: too many files have this name.");
}

/** Online, jobs and interviewers together have a limit, archived ones included. */
function LimitReached({ max, onClose }: { max: number; onClose: () => void }) {
  return (
    <Notice
      title={`You've reached the limit of ${max}`}
      action={
        <Button variant="dark" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      Saved positions and interviewers count together. You can still edit the ones you have.
    </Notice>
  );
}

function useFileLimit(): number | null {
  const { online, library } = useApp();
  const max = online?.config.limits.savedFiles ?? null;
  const saved =
    library.positions.length + library.interviewers.filter((i) => i.kind === "specific").length;
  return max !== null && saved >= max ? max : null;
}

interface EditorProps {
  /** The saved file; empty for a new one */
  original?: string;
  onSaved: (id: string, content: string) => void;
  onCancel: () => void;
}

/** candidate null adds a new profile */
export function ResumeEditor({
  candidate,
  original = "",
  onSaved,
  onCancel,
}: EditorProps & { candidate: string | null }) {
  const { library, online } = useApp();
  const max = charLimit(online?.config, "resume");
  const [form, setForm, draft] = useDraft(`resume/${candidate ?? ""}`, () => ({
    name: "",
    text: original,
  }));
  const [sampleError, setSampleError] = useState<string | null>(null);
  const { text } = form;
  const name = form.name.trim();
  const badName = name !== "" && !isProfileName(name);
  // The name may change while a file is being read
  const setText = (value: string) => setForm((current) => ({ ...current, text: value }));

  async function readFile(file: File) {
    const { plainName, content } = await readResumeFile(file);
    // A typed name stays
    if (isProfileName(plainName)) {
      setForm((current) => (current.name.trim() ? current : { ...current, name: plainName }));
    }
    return content;
  }

  async function useSample() {
    try {
      const sample = await fetchSampleResume();
      setForm({ name: sample.name, text: sample.content });
      setSampleError(null);
    } catch (err) {
      setSampleError((err as Error).message);
    }
  }

  async function save() {
    const id = candidate ?? name;
    const doc: Doc = { kind: "resume", candidate: id };
    if (candidate && library.record?.hasResume) await replaceDoc(doc, text);
    else if (!(await createDoc(doc, text)))
      throw new Error("There is already a profile with this name.");
    library.setCandidate(id);
    await Promise.all([library.reload(), library.reloadRecord()]);
    onSaved(id, text);
  }

  return (
    <InlineForm
      title={candidate ? "Edit resume" : "Add your resume"}
      draft={draft}
      canSave={Boolean(text.trim() && text.length <= max && (candidate || (name && !badName)))}
      onSave={save}
      onCancel={onCancel}
    >
      {!candidate && (
        <div>
          <InlineText
            label="Your name"
            placeholder="First and last name"
            size="heading"
            value={form.name}
            onChange={(value) => setForm({ ...form, name: value })}
            maxLength={80}
          />
          {badName && (
            <p role="alert" className="mt-1.5 text-destructive">
              Use the letters A-Z, numbers, spaces, dots and dashes. The name is also a folder name.
            </p>
          )}
        </div>
      )}
      <div>
        <InlineText
          label="Resume"
          // The page's title says it already
          labelHidden={candidate !== null}
          placeholder="Paste the text, or upload a file below: PDF, Word, a photo or another format."
          size="text"
          value={text}
          onChange={setText}
        />
        <TextTools
          value={text}
          onChange={setText}
          max={max}
          readFile={readFile}
          extra={
            !candidate && (
              <Button type="button" variant="link" size="inline" onClick={useSample}>
                Use a sample
              </Button>
            )
          }
        />
      </div>
      {sampleError && (
        <p role="alert" className="text-destructive">
          {sampleError}
        </p>
      )}
    </InlineForm>
  );
}

/** id null adds a new position */
export function PositionEditor({
  id,
  original = "",
  onSaved,
  onCancel,
}: EditorProps & { id: string | null }) {
  // As it was when the form opened: saving the last one that fits isn't an error
  const [full] = useState(useFileLimit());
  const { library, online } = useApp();
  const max = charLimit(online?.config, "position");
  const [form, setForm, draft] = useDraft(`position/${id ?? ""}`, () => {
    const { facts, text } = parseFacts(original);
    return {
      company: facts.company ?? "",
      jobTitle: facts.title ?? "",
      text: text.trim(),
      link: facts.url ?? "",
    };
  });
  // The form may change while an ad is being read
  const latest = useRef(form);
  useEffect(() => {
    latest.current = form;
  }, [form]);
  /** What the last link put into the form */
  const lastAd = useRef<PositionText | null>(null);
  const { company, jobTitle, text } = form;
  const set = (key: keyof typeof form) => (value: string) => setForm({ ...form, [key]: value });
  function fill(ad: PositionText): boolean {
    const { filled, complete } = fillPosition(latest.current, ad, lastAd.current);
    lastAd.current = ad;
    setForm((current) => ({ ...current, ...filled }));
    return complete;
  }
  // An older file may have no company or title; its name is its title
  const named = company.trim() || jobTitle.trim() || (id && text.trim());
  const url = toWebAddress(form.link);
  const badLink = form.link.trim() !== "" && !url;

  async function save() {
    const content = compose(original, { title: jobTitle, company, url: url ?? "" }, text);
    let savedAs = id ?? "";
    if (id) await replaceDoc({ kind: "position", id }, content);
    else if (online) savedAs = await addFile("positions", { name: jobTitle || company, content });
    else {
      const name = toFileId(company, jobTitle) || "position";
      savedAs = await createUnder(name, (n) => ({ kind: "position", id: n }), content);
    }
    await library.reload();
    onSaved(savedAs, content);
  }

  if (full && !id) return <LimitReached max={full} onClose={onCancel} />;
  return (
    <InlineForm
      title={id ? "Edit position" : "Add a position"}
      draft={draft}
      canSave={Boolean(named && !badLink && text.length <= max)}
      missing={
        badLink ? "The link isn't a web address." : !named && "Add a company or a job title."
      }
      onSave={save}
      onCancel={onCancel}
    >
      {!id && (
        <JobLink
          link={form.link}
          onLink={set("link")}
          onRead={fill}
          onReplace={(ad) => setForm((current) => ({ ...current, ...ad }))}
        />
      )}
      <InlineText
        label="Company"
        placeholder="Company name"
        size="heading"
        value={company}
        onChange={set("company")}
        maxLength={120}
      />
      <InlineText
        label="Job title"
        placeholder="For example, Platform Engineer"
        value={jobTitle}
        onChange={set("jobTitle")}
        maxLength={120}
      />
      <div>
        <InlineText
          label="Job description"
          placeholder="Paste the ad. The interviewer asks about what it says."
          size="text"
          value={text}
          onChange={set("text")}
        />
        <TextTools value={text} onChange={set("text")} max={max} />
      </div>
      {id && (
        <InlineText
          label="Link to the job ad"
          placeholder="Paste a link to find the ad again later"
          value={form.link}
          onChange={set("link")}
        />
      )}
    </InlineForm>
  );
}

/** id null adds a new person */
export function InterviewerEditor({
  id,
  position = null,
  basedOn,
  original = "",
  onSaved,
  onCancel,
}: EditorProps & {
  id: string | null;
  /** Preselected for a new person */
  position?: string | null;
  /** The built-in interviewer a new one starts from */
  basedOn?: string;
}) {
  // As it was when the form opened: saving the last one that fits isn't an error
  const [full] = useState(useFileLimit());
  const { library, settings, online } = useApp();
  const max = charLimit(online?.config, "interviewer");
  // A new person started from one position isn't the one started from another
  const [form, setForm, draft] = useDraft(
    id ? `person/${id}` : `new-person/${position}/${basedOn}`,
    () => {
      const { facts, text } = parseFacts(original);
      const { description, criteria } = splitCriteria(text);
      const model = library.interviewers.find((i) => i.id === basedOn && i.kind === "generic");
      return {
        name: facts.name ?? "",
        title: facts.title ?? (model ? shortName(model) : ""),
        company: facts.company ?? "",
        // The server drops a kind that doesn't exist any more, so a new one has to be chosen
        based_on: library.interviewers.find((i) => i.id === id)?.basedOn ?? model?.id ?? "",
        position: id ? (facts.position ?? "") : (position ?? ""),
        voice: settings.voiceFor(id ?? model?.id ?? "", library.interviewers),
        text: description,
        // Null is the default list of the kind, so it follows the kind
        criteria: criteria.length > 0 ? criteria : null,
      };
    },
  );
  const set = (key: Exclude<keyof typeof form, "criteria">) => (value: string) =>
    setForm({ ...form, [key]: value });
  const standard = useDefaultList(form.based_on || null);
  const [moved, setMoved] = useState(false);
  const isDefault = (list: string[] | null) =>
    list === null || (standard.list !== null && samePoints(list, standard.list));

  /** A list written in the description goes to the list, so there is only one */
  function sortOut(text: string) {
    const { description, criteria } = splitCriteria(text);
    if (criteria.length === 0) return { ...form, text };
    const kept = isDefault(form.criteria) ? [] : (form.criteria ?? []);
    return {
      ...form,
      text: description,
      criteria: [...new Set([...kept, ...criteria])].filter((p) => p.trim()),
    };
  }
  function takeDescription(text: string) {
    const next = sortOut(text);
    if (next.criteria !== form.criteria) setMoved(true);
    setForm(next);
  }
  function chooseKind(based_on: string) {
    setForm({ ...form, based_on, criteria: isDefault(form.criteria) ? null : form.criteria });
  }
  const written = (f: typeof form) =>
    joinCriteria(f.text, isDefault(f.criteria) ? [] : (f.criteria ?? []));
  const generic = library.interviewers.filter((i) => i.kind === "generic");

  async function save() {
    const { text: _, criteria: __, ...facts } = form;
    const content = compose(original, facts, written(sortOut(form.text)));
    let savedAs = id ?? "";
    if (id) await replaceDoc({ kind: "interviewer", id }, content);
    else if (online) {
      const name = form.name.trim() || form.title.trim() || "Interviewer";
      savedAs = await addFile("interviewers", { name, content });
    } else {
      const name = toFileId(form.name || form.title) || "interviewer";
      savedAs = await createUnder(
        library.interviewers.some((i) => i.kind === "generic" && i.id === name)
          ? `${name}-person`
          : name,
        (n) => ({ kind: "interviewer", id: n }),
        content,
      );
    }
    if (savedAs) settings.clearVoice(savedAs);
    await library.reload();
    onSaved(savedAs, content);
  }

  if (full && !id) return <LimitReached max={full} onClose={onCancel} />;
  return (
    <InlineForm
      title={id ? "Edit interviewer" : "Add an interviewer"}
      saveLabel={id ? "Save" : "Add interviewer"}
      draft={draft}
      canSave={Boolean(form.based_on && written(form).length <= max)}
      missing={!form.based_on && "Choose the kind of interview."}
      onSave={save}
      onCancel={onCancel}
    >
      <InlineText
        label="Name"
        placeholder="If you know it"
        size="heading"
        value={form.name}
        onChange={set("name")}
        maxLength={120}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <InlineText
          label="Title"
          placeholder="For example, Director of Platform"
          value={form.title}
          onChange={set("title")}
          maxLength={120}
        />
        <InlineText
          label="Company"
          placeholder="Where they work"
          value={form.company}
          onChange={set("company")}
          maxLength={120}
        />
      </div>
      <div className="divide-y border-b">
        <InlineSelect
          label="Kind of interview"
          value={form.based_on}
          onChange={chooseKind}
          options={[
            { value: "", label: "Choose" },
            ...generic.map((i) => ({ value: i.id, label: fullName(i) })),
          ]}
        />
        <InlineSelect
          label="Position"
          value={form.position}
          onChange={set("position")}
          options={[
            { value: "", label: "All positions" },
            ...library.positions
              .filter((p) => p.status === "active" || p.id === form.position)
              .map((p) => {
                const { primary, secondary } = positionLabel(p);
                return { value: p.id, label: secondary ? `${primary}, ${secondary}` : primary };
              }),
          ]}
        />
        <VoicePicker value={form.voice} onChange={set("voice")} />
      </div>
      <CriteriaEditor
        value={form.criteria}
        standard={standard}
        onChange={(criteria) => {
          setMoved(false);
          setForm({ ...form, criteria });
        }}
      />
      <div>
        <InlineText
          label="Description"
          hint="What they ask about, which points matter most to them, and how strict they are. If this is a real person, write only what you need."
          placeholder="For example: asks about past projects, and numbers matter most."
          size="text"
          value={form.text}
          onChange={set("text")}
          onBlur={() => takeDescription(form.text)}
        />
        {moved && (
          <p role="status" className="mt-2 text-[15px] text-muted-foreground">
            The evaluation criteria from this text are now in the list above.
          </p>
        )}
        <TextTools value={written(form)} onChange={takeDescription} max={max} />
      </div>
    </InlineForm>
  );
}
