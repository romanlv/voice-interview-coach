import { resolve } from "node:path";
import { removeName } from "../../../../shared/resume-file.ts";
import { readSessionsIn } from "./session-reader.ts";

// A made-up person with one finished session. Outside data/, so it isn't listed as a profile.
const EXAMPLE_DIR = resolve(import.meta.dir, "../../../../shared/example");
const read = (name: string) => Bun.file(resolve(EXAMPLE_DIR, name)).text();

export const EXAMPLE_NAME = "alex-rivera";

const readExampleResume = () => read("resume.md");
/** As an uploaded one would be: the form has the name in its own field */
export const readSampleResume = async () => removeName(await readExampleResume(), EXAMPLE_NAME);

export async function readExample() {
  const [resume, profile, sessions] = await Promise.all([
    readExampleResume(),
    read("profile.md"),
    readSessionsIn(resolve(EXAMPLE_DIR, "sessions")),
  ]);
  return { name: EXAMPLE_NAME, resume, profile, sessions };
}
