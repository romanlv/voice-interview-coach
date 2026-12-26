const TITLE = "Evaluation Criteria";
const HEADING = /^ {0,3}#{1,6}\s/;
/** One list marker: a point may itself start with a dash or a number */
const MARKER = /^(?:[-*+•]|\d{1,3}[.)])(?:\s+|$)/;

const isTitle = (line: string) =>
  HEADING.test(line) &&
  line.replace(/^ *#+/, "").trim().replace(/:$/, "").trim().toLowerCase() === TITLE.toLowerCase();

/**
 * Splits an interviewer's text into what describes them and the list a session is scored on. Every
 * line under an "Evaluation Criteria" heading, up to the next heading, is a point.
 */
export function splitCriteria(text: string): { description: string; criteria: string[] } {
  const description: string[] = [];
  const criteria: string[] = [];
  let inList = false;
  for (const line of text.split(/\r?\n/)) {
    if (HEADING.test(line)) inList = isTitle(line);
    if (!inList) description.push(line);
    else if (!HEADING.test(line)) criteria.push(line.trim().replace(MARKER, ""));
  }
  return { description: description.join("\n").trim(), criteria: criteria.filter(Boolean) };
}

/** Writes both back into one text, which splitCriteria reads the same way. Drops empty points. */
export function joinCriteria(description: string, criteria: string[]): string {
  const points = criteria.map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean);
  const list = points.length > 0 && `## ${TITLE}\n${points.map((p) => `- ${p}`).join("\n")}`;
  return [description.trim(), list].filter(Boolean).join("\n\n");
}
