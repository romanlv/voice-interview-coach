import type { OnlineConfig } from "../../features/api/space.ts";

function Contact({ contact }: { contact: string }) {
  const href = contact.includes("@") && !contact.includes("/") ? `mailto:${contact}` : contact;
  if (!/^(https?|mailto):/.test(href)) return contact;
  return (
    <a href={href} className="underline underline-offset-[3px] wrap-anywhere">
      {contact}
    </a>
  );
}

/** What happens to someone's data, in full */
export function PrivacyText({ config: { contact } }: { config: OnlineConfig }) {
  const points = [
    {
      title: "What is saved",
      text: "Your name, resume, job descriptions and the links to them, interviewers, transcripts, feedback and the coach's notes. There are no recordings of your voice.",
    },
    {
      title: "Who processes it",
      text: "Deepgram turns your speech into text and speaks for the interviewer. OpenRouter passes your texts to the AI model that writes the questions and the feedback. If you upload a resume file, it is turned into text the same way, and the file itself isn't saved in your space. If you give a link to a job ad, our server opens the page, not your browser, and OpenRouter gets the page's text to find the ad in it. Cloudflare stores your space.",
    },
    {
      title: "Who can read it",
      text: "Anyone who has your private link. The site owner has access to the storage, so they could technically read it too.",
    },
    {
      title: "Other people",
      text: "If you add an interviewer who is a real person, write only what you need.",
    },
    {
      title: "Deleting it",
      text: "You can delete everything in your space at any time, under your name and then Privacy. Cloudflare keeps a history, so for up to 30 days the site owner could still restore deleted data.",
    },
  ];
  return (
    <dl className="flex flex-col gap-5">
      {points.map((p) => (
        <div key={p.title}>
          <dt className="font-semibold">{p.title}</dt>
          <dd className="text-muted-foreground">{p.text}</dd>
        </div>
      ))}
      {contact && (
        <div>
          <dt className="font-semibold">Questions</dt>
          <dd className="text-muted-foreground">
            Contact the site owner: <Contact contact={contact} />
          </dd>
        </div>
      )}
    </dl>
  );
}
