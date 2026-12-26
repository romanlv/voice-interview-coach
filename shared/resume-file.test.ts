import { expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { convertResume, removeName, ResumeFileError } from "./resume-file.ts";
import type { AgentTask } from "./runner.ts";

const RESUME = { name: "Zoë", plainName: "Zoe", content: "Engineer" };
const FOUND =
  "<name> Zoë </name><plain-name>Zoe</plain-name><resume>\n# Zoë\n\nEngineer\n</resume>";
const NONE = "<resume>NONE</resume>";

/** Converts a file with a model that gives these answers; also returns what it was asked. */
async function convert(content: string | Uint8Array, ...answers: string[]) {
  const tasks: AgentTask[] = [];
  const result = await convertResume(new Uint8Array(Buffer.from(content)), async (task) => {
    tasks.push(task);
    return answers.shift() ?? FOUND;
  }).catch((err: unknown) => err);
  return { result, tasks, message: tasks[0]?.message ?? "" };
}

function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(text);
    const local = Buffer.alloc(30);
    local.write("PK\x03\x04", "latin1");
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.write("PK\x01\x02", "latin1");
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, Buffer.from(name), data);
    list.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...list, end]);
}

test("reads a Word file's text, header included", async () => {
  const file = zip({
    "word/document.xml":
      "<w:p><w:r><w:t>R&amp;D &#233;</w:t></w:r></w:p><w:p><w:pPr><w:numPr><w:ilvl/></w:numPr></w:pPr><w:t>Built</w:t><w:tab/><w:t>it</w:t></w:p><mc:Fallback><w:t>twice</w:t></mc:Fallback>",
    "word/header1.xml": "<w:p><w:t>zoe@example.com</w:t></w:p>",
    "word/styles.xml": "<w:style>Heading</w:style>",
  });
  const { result, message, tasks } = await convert(file);
  expect(result).toEqual(RESUME);
  expect(message).toContain("R&D é\n- Built\tit\n");
  expect(message).toContain("zoe@example.com");
  expect(message).not.toMatch(/twice|Heading|w:p/);
  expect(tasks[0]).not.toHaveProperty("files");
});

test("reads OpenDocument, RTF, HTML and old encodings", async () => {
  const odt = zip({ "content.xml": "<text:h>Zoë</text:h><text:p>Engineer</text:p>" });
  expect((await convert(odt)).message).toContain("Zoë\nEngineer\n");
  const picture = "0a1b".repeat(100);
  const rtf = "{\\rtf1{\\pict " + picture + "}\\u1047 ?\\u1086\\'3f Zo\\'eb}";
  const { message } = await convert(rtf);
  expect(message).toContain("Зо Zo\\'eb");
  expect(message).not.toContain("0a1b0a1b");
  const html = await convert("<html><style>p{}</style><p>Engineer</p></html>");
  expect(html.message).toContain("<html><p>Engineer</p></html>");
  expect((await convert(Buffer.from("Zoë", "latin1"))).message).toContain("Zoë");
});

test("finds the text in an old .doc file, in both of its encodings", async () => {
  const doc = Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 1, 2]),
    Buffer.from("Инженер, Zoë Smith", "utf16le"),
    Buffer.from([0, 0, 1, 2]),
    Buffer.from("Engineer at Zoë's\r", "latin1"),
  ]);
  const { message } = await convert(doc);
  expect(message).toContain("Инженер, Zoë Smith");
  expect(message).toContain("Engineer at Zoë's");
});

test("sends PDFs and images as they are", async () => {
  const pdf = await convert("%PDF-1.7 x");
  expect(pdf.tasks.map((t) => t.files)).toEqual([
    [{ type: "application/pdf", base64: btoa("%PDF-1.7 x") }],
  ]);
  const jpeg = await convert(Buffer.from([0xff, 0xd8, 0xff, 1]));
  expect(jpeg.tasks[0]?.files?.[0]?.type).toBe("image/jpeg");
});

test("a scanned PDF is read from the pictures of its pages", async () => {
  const page = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(30_000, 7)]);
  const logo = Buffer.from([0xff, 0xd8, 0xff, 7]);
  const stream = (data: Buffer) => [
    Buffer.from("<</Filter/DCTDecode>>stream\r\n"),
    data,
    Buffer.from("endstream"),
  ];
  const pdf = Buffer.concat([Buffer.from("%PDF-1.4"), ...stream(page), ...stream(logo)]);
  const { result, tasks } = await convert(pdf, NONE, FOUND);
  expect(result).toEqual(RESUME);
  expect(tasks[1]?.files).toEqual([{ type: "image/jpeg", base64: page.toString("base64") }]);
});

test("says when a file can't be used", async () => {
  const cases: [content: string | Uint8Array, message: string, requests: number][] = [
    ["A shopping list", "No resume could be read", 1],
    ["%PDF-1.4", "No resume could be read", 1],
    [" \n", "No resume could be read", 0],
    [Buffer.from([1, 0, 2, 0]), "isn't supported", 0],
    [zip({ "xl/workbook.xml": "" }), "isn't supported", 0],
    [zip({ "word/document.xml": "<w:t>a</w:t>" }).subarray(0, 40), "No resume could be read", 0],
    [zip({ "word/document.xml": " ".repeat(20_000_001) }), "too large", 0],
    ["word ".repeat(50_000), "too much text", 0],
    [Buffer.alloc(5_000_001, "a"), "over 5 MB", 0],
  ];
  for (const [content, message, requests] of cases) {
    // oxlint-disable-next-line no-await-in-loop -- few and quick
    const { result, tasks } = await convert(content, NONE);
    expect(result).toBeInstanceOf(ResumeFileError);
    expect((result as Error).message).toContain(message);
    expect(tasks).toHaveLength(requests);
  }
});

test("a resume without a name still counts", async () => {
  const { result } = await convert("Engineer", "<name></name><resume>Engineer</resume>");
  expect(result).toEqual({ name: "", plainName: "", content: "Engineer" });
});

test.each([
  ["# Zoë Kovács\n\nEngineer", "Engineer"],
  ["**ZOË KOVÁCS**\nEngineer", "Engineer"],
  ["# Zoë Kovács | Engineer\n\nLviv", "Engineer\n\nLviv"],
  ["# ZOË M. KOVÁCS\n\nEngineer", "Engineer"],
  ["Engineer\n\nZoë Kovács\n\nLviv", "Engineer\n\nLviv"],
  ["Zoë Kovács is an engineer", "[name] is an engineer"],
  ["Wrote it with Zoë Kovács's team", "Wrote it with [name]'s team"],
  ["## Zoë Kovácsová\nKovács Ltd", "## Zoë Kovácsová\nKovács Ltd"],
])("takes the name out of %j", (text, expected) => {
  expect(removeName(text, "Zoë Kovács")).toBe(expected);
});

test("a name can have punctuation, or be an ordinary word", () => {
  expect(removeName("# Anne-Marie O’Neil Jr.\n\nNurse", "Anne-Marie O'Neil Jr.")).toBe("Nurse");
  expect(removeName("# D'Arcy (Dee) Roy\n\nNurse", "D'Arcy (Dee) Roy")).toBe("Nurse");
  expect(removeName("# Will\n\nWill travel", "Will")).toBe("Will travel");
});

test("masks contact details that the model left in, and no other numbers", async () => {
  const contacts = "zoe.k+cv@mail.example.com, +1 (555) 010-0142, (555) 010-0142, 555.010.0142";
  const facts =
    "03/2021 - 11/2024, 2016 – 2021, 2012-2016, $1 300 000, 99.95%, C++ 17, 10 000 000+ users, sales +40\n2016 - 2021";
  const { result } = await convert("Zoë", `<resume>${contacts}\n${facts}</resume>`);
  expect(result).toMatchObject({ content: `[email], [phone], [phone], [phone]\n${facts}` });
});

test("a cut-off answer is an error, not a shorter resume", async () => {
  const { result } = await convert("Zoë", "<resume># Zoë");
  expect(result).toBeInstanceOf(Error);
  expect(result).not.toBeInstanceOf(ResumeFileError);
});
