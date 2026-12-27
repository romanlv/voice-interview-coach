import { expect, test } from "bun:test";
import {
  GENERIC_INTERVIEWERS,
  interviewerLabel,
  isGenericInterviewer,
  isInterviewerAvailable,
  jobText,
  PERSON_HEADING,
  personaText,
  toInterviewerItems,
  toPositionItem,
  toWebAddress,
} from "./documents.ts";

const skills = {
  id: "job-skills",
  content: "---\ntitle: Technical\nfocus: Design\n---\nBe direct.\n",
};
const dana = {
  id: "dana",
  content:
    "---\nname: Dana Reyes\nbased_on: job-skills\ntitle: Staff Engineer\ncompany: Example Corp\nposition: platform\nvoice: hera\nstatus: active\n---\nAsks about incidents.\n",
};
const job = (status: string) =>
  toPositionItem({
    id: "platform",
    content: `---\ntitle: Platform Engineer\nstatus: ${status}\n---\nText`,
  });

test("files without facts use their file name and are active", () => {
  expect(toPositionItem({ id: "staff role", content: "Job text" })).toEqual({
    id: "staff role",
    title: "staff role",
    company: null,
    url: null,
    status: "active",
  });
  expect(toInterviewerItems([{ id: "mine", content: "Text" }], [])).toMatchObject([
    {
      id: "mine",
      name: null,
      title: null,
      kind: "specific",
      basedOn: null,
      position: null,
      voice: null,
    },
  ]);
  expect(isGenericInterviewer("Job-Skills")).toBe(true);
});

test("a position keeps the link to its ad, but only a web address", () => {
  const url = "https://jobs.example.com/1?gh_jid=2&ref=a:b#apply";
  expect(toPositionItem({ id: "a", content: `---\nurl: ${url}\n---\nText` }).url).toBe(url);
  expect(toWebAddress(" jobs.example.com/1 ")).toBe("https://jobs.example.com/1");
  for (const bad of [
    "",
    "javascript:alert(1)",
    "data:text/html,x",
    "/etc/passwd",
    "acme",
    "a b.c",
  ]) {
    expect(toWebAddress(bad)).toBeNull();
  }
});

test("lists generic interviewers first and hides those of an archived job", () => {
  const active = [job("active")];
  const list = toInterviewerItems([dana, skills], active);
  expect(list.map((i) => i.id)).toEqual(["job-skills", "dana"]);
  expect(list[1]).toMatchObject({ basedOn: "job-skills", position: "platform", voice: "hera" });
  const available = (positions: typeof active) =>
    list.filter((i) => isInterviewerAvailable(i, positions)).map((i) => i.id);
  expect(available(active)).toEqual(["job-skills", "dana"]);
  expect(available([job("Archived")])).toEqual(["job-skills"]);
});

test("ignores a based_on, position or voice that names nothing known", async () => {
  for (const value of ["../../etc/passwd", "technical", "dana", "nobody", "__proto__"]) {
    const file = {
      id: "x",
      content: `---\nbased_on: ${value}\nposition: ${value}\nvoice: ${value}\n---\nText`,
    };
    expect(toInterviewerItems([file], [job("active")])).toMatchObject([
      { basedOn: null, position: null, voice: null },
    ]);
    const readGeneric = () => {
      throw new Error("must not read anything");
    };
    expect(await personaText(file, readGeneric)).toBe("Text");
  }
});

test("the model gets the generic text, then the person, without app-only facts", async () => {
  const read = async (id: string) => (id === "job-skills" ? skills.content : null);
  expect(await personaText(dana, read)).toBe(
    `Be direct.\n\n${PERSON_HEADING}\n\nName: Dana Reyes\nTitle: Staff Engineer\nCompany: Example Corp\n\nAsks about incidents.`,
  );
  expect(await personaText(skills, read)).toBe("Title: Technical\n\nBe direct.");
  // The generic interviewer's role carries over
  const unnamed = { id: "x", content: "---\nbased_on: job-skills\n---\nAsks about Go." };
  expect(await personaText(unnamed, read)).toBe(
    `Be direct.\n\n${PERSON_HEADING}\n\nTitle: Technical\n\nAsks about Go.`,
  );
  expect(
    jobText(
      "---\ntitle: Platform\ncompany: Acme\nurl: https://a.example/1\nstatus: archived\n---\nText\n",
    ),
  ).toBe("Job title: Platform\nCompany: Acme\n\nText");
  expect(jobText("# Plain\n\nText\n")).toBe("# Plain\n\nText");
});

test("the model gets exactly one list: the person's own, or else the generic one", async () => {
  const generic =
    "---\ntitle: Technical\n---\nBe direct.\n\n## Evaluation Criteria\n- Finds causes\n\n## Ask about\nDesign.";
  const persona = (text: string) =>
    personaText(
      { id: "x", content: `---\nname: Dana\nbased_on: job-skills\n---\n${text}` },
      async () => generic,
    );
  const start = `Be direct.\n\n## Ask about\nDesign.\n\n${PERSON_HEADING}\n\nName: Dana\nTitle: Technical\n\nStrict.`;

  expect(await persona("## Evaluation Criteria\nGives numbers\n\n# About\nStrict.")).toBe(
    `${start.replace("Strict.", "# About\nStrict.")}\n\n## Evaluation Criteria\n- Gives numbers`,
  );
  const withDefault = `${start}\n\n## Evaluation Criteria\n- Finds causes`;
  expect(await persona("Strict.")).toBe(withDefault);
  expect(await persona("Strict.\n\n## Evaluation Criteria\n\n-\n")).toBe(withDefault);
  // With no list anywhere, the model goes by the description
  const alone = { id: "x", content: "Likes numbers.\n\n## Evaluation Criteria\n" };
  expect(await personaText(alone, async () => null)).toBe("Likes numbers.");
});

test("built-in interviewers have no name: only those a user adds can have one", async () => {
  for (const id of GENERIC_INTERVIEWERS) {
    // oxlint-disable-next-line no-await-in-loop -- four small files
    const content = await Bun.file(`${import.meta.dir}/../data/interviewers/${id}.md`).text();
    expect(toInterviewerItems([{ id, content }], [])).toMatchObject([
      { id, kind: "generic", name: null },
    ]);
    expect(await personaText({ id, content }, async () => null)).not.toContain("Name:");
  }
});

test("an interviewer is shown by name and title, or else by id", () => {
  expect(interviewerLabel({ id: "x", name: "Dana", title: "CTO" })).toBe("Dana, CTO");
  expect(interviewerLabel({ id: "x", name: null, title: "CTO" })).toBe("CTO");
  expect(interviewerLabel({ id: "x", name: "Dana", title: null })).toBe("Dana");
  expect(interviewerLabel({ id: "x", name: null, title: null })).toBe("x");
});
