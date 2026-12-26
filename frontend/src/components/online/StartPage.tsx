import { ChevronLeft } from "lucide-react";
import { type FormEvent, useCallback, useRef, useState } from "react";
import { fetchSampleResume, readResumeFile } from "../../features/api/client";
import { ApiError } from "../../features/api/request.ts";
import { createSpace, type OnlineConfig } from "../../features/api/space.ts";
import { humanize } from "../../lib/library";
import { charLimit } from "../../lib/limits";
import { hrefFor } from "../../lib/router";
import { InlineText } from "../InlineForm";
import { OrbArt } from "../OrbArt";
import { Notice } from "../Page";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { TextTools } from "../TextTools";
import { BotCheck } from "./BotCheck";
import { PrivacyText } from "./Privacy";

interface StartPageProps {
  config: OnlineConfig;
  /** This device has a space whose data was deleted: it can be filled again without a bot check */
  refill: boolean;
  onCreated: (link: string) => void;
  /** The device turned out to have a space already */
  onHasSpace: () => void;
}

/** How long a file waits for the bot check, which is usually done in a second or two */
const CHECK_WAIT_MS = 10_000;

/** The first thing a visitor sees, and the form that opens a space for them. */
export function StartPage(props: StartPageProps) {
  const [writing, setWriting] = useState(false);
  if (writing) return <ResumeStep {...props} onBack={() => setWriting(false)} />;
  const open = props.config.newSpaces || props.refill;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-6 pt-6 pb-16 text-center">
      <OrbArt voice="orion" className="size-52" />
      <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-balance">
        Practice your next interview out loud
      </h1>
      <p className="text-lg text-muted-foreground">
        An AI interviewer reads your resume, talks with you, and tells you what to work on.
      </p>
      {open ? (
        <>
          <Button onClick={() => setWriting(true)} className="w-full sm:w-auto">
            Use my resume
          </Button>
          <Button variant="link" size="inline" asChild>
            <a href={hrefFor({ page: "example" })}>See an example</a>
          </Button>
          <p className="text-[15px] text-muted-foreground">
            Free demo, no sign-up. If you have a private link, open it to continue.
          </p>
        </>
      ) : (
        <>
          <div className="w-full text-left">
            <Notice title="This copy is closed to new visitors">
              If you have a private link, open it to continue. You can still look at an example.
            </Notice>
          </div>
          <Button asChild className="w-full sm:w-auto">
            <a href={hrefFor({ page: "example" })}>See an example</a>
          </Button>
        </>
      )}
    </main>
  );
}

function ResumeStep({
  config,
  refill,
  onCreated,
  onHasSpace,
  onBack,
}: StartPageProps & { onBack: () => void }) {
  const [name, setName] = useState("");
  const [resume, setResume] = useState("");
  const [token, setTokenState] = useState<string | null>(null);
  // Also outside the state, so that a file can wait for the next one
  const latestToken = useRef<string | null>(null);
  const setToken = useCallback((value: string | null) => {
    latestToken.current = value;
    setTokenState(value);
  }, []);
  // A new widget for every try, because a token works once
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const max = charLimit(config, "resume");
  const siteKey = refill ? null : config.turnstileSiteKey;
  const ready = name.trim() && resume.trim() && resume.length <= max && (!siteKey || token);

  async function useSample() {
    try {
      const sample = await fetchSampleResume();
      setName(humanize(sample.name));
      setResume(sample.content);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const renewCheck = () => {
    setToken(null);
    setAttempt((n) => n + 1);
  };

  async function readFile(file: File) {
    const { name: found, content } = await convert(file);
    // A typed name stays
    setName((current) => (current.trim() ? current : found));
    return content;
  }

  async function convert(file: File) {
    if (!siteKey) return readResumeFile(file);
    const until = Date.now() + CHECK_WAIT_MS;
    while (!latestToken.current && Date.now() < until) {
      // oxlint-disable-next-line no-await-in-loop -- polling
      await new Promise((done) => setTimeout(done, 200));
    }
    if (!latestToken.current) {
      throw new Error("First complete the check below that you're a person, then try again.");
    }
    try {
      return await readResumeFile(file, latestToken.current);
    } finally {
      renewCheck();
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onCreated(
        await createSpace({ name: name.trim(), resume, ...(token && { turnstileToken: token }) }),
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === "has_space") return onHasSpace();
      setError((err as Error).message);
      setSaving(false);
      renewCheck();
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-6 pt-4 pb-14">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 font-medium"
        >
          <ChevronLeft className="size-5" aria-hidden /> Back
        </button>
        <h1 className="mt-1 text-[28px] leading-tight font-semibold tracking-tight">
          Add your resume
        </h1>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-6">
        <InlineText
          label="Your name"
          placeholder="First and last name"
          size="heading"
          value={name}
          onChange={setName}
          maxLength={80}
        />
        <div>
          <InlineText
            label="Resume"
            placeholder="Paste the text, or upload a file below: PDF, Word, a photo or another format."
            size="text"
            value={resume}
            onChange={setResume}
          />
          <TextTools
            value={resume}
            onChange={setResume}
            max={max}
            readFile={readFile}
            extra={
              <Button type="button" variant="link" size="inline" onClick={useSample}>
                Use a sample
              </Button>
            }
          />
        </div>
        <div className="rounded-[20px] bg-panel p-6 pb-3.5">
          <p>
            Your resume and transcripts are saved in a private space. Deepgram and OpenRouter
            process them, and the site owner could technically read them. You can delete everything
            at any time.
          </p>
          <Button type="button" variant="link" size="inline" onClick={() => setReading(true)}>
            More about privacy
          </Button>
        </div>
        {siteKey && <BotCheck key={attempt} siteKey={siteKey} onToken={setToken} />}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={!ready || saving} className="sm:self-start">
          {saving ? "Saving..." : "Save and continue"}
        </Button>
      </form>
      {reading && (
        <Sheet title="Privacy" onClose={() => setReading(false)} className="sm:w-[560px]">
          <PrivacyText config={config} />
          <Button variant="ghost" size="sm" className="shrink-0" onClick={() => setReading(false)}>
            Close
          </Button>
        </Sheet>
      )}
    </main>
  );
}
