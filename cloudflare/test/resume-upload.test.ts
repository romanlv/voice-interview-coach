import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BOT_CHECK_HEADER } from "../../shared/space.ts";
import { newVisitor, Visitor } from "./visitor.ts";

let modelRequests: string[];
let model: () => Response;
let usedTokens: string[];
const logged: string[] = [];

const answer = (content: string) => Response.json({ choices: [{ message: { content } }] });

beforeEach(() => {
  modelRequests = [];
  usedTokens = [];
  logged.length = 0;
  model = () =>
    answer("<name>José</name><plain-name>Jose</plain-name><resume># José\nEngineer</resume>");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.includes("turnstile")) {
      const { response } = JSON.parse(String(init.body));
      const success = response.startsWith("ok") && !usedTokens.includes(response);
      usedTokens.push(response);
      return Response.json({ success });
    }
    modelRequests.push(JSON.parse(String(init.body)).messages[1].content);
    return model();
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation((...args) => void logged.push(args.join(" ")));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a new visitor needs a bot check for every file, and nothing is saved", async () => {
  const visitor = new Visitor();
  const refused = { status: 403, body: { code: "bot_check_failed" } };
  expect(await visitor.upload("José")).toMatchObject(refused);
  expect(modelRequests).toHaveLength(0);
  const check = { [BOT_CHECK_HEADER]: "ok-1" };
  expect(await visitor.upload("José", check)).toEqual({
    status: 200,
    body: { name: "José", plainName: "Jose", content: "Engineer" },
  });
  expect(await visitor.upload("José", check)).toMatchObject(refused);
  expect(modelRequests).toHaveLength(1);
});

test("a closed copy reads files only for people who have a space", async () => {
  const closed = new Visitor({ ALLOW_NEW_SPACES: false });
  const refused = await closed.upload("José", { [BOT_CHECK_HEADER]: "ok" });
  expect(refused).toMatchObject({ status: 403, body: { code: "closed" } });
  expect(modelRequests).toHaveLength(0);
});

test("a space has a limited number of uploads, also after its data was deleted", async () => {
  const visitor = await newVisitor();
  await visitor.setInSpace({ MAX_RESUME_UPLOADS: 2 });
  expect((await visitor.upload("José")).status).toBe(200);
  await visitor.send("DELETE", "space");
  expect((await visitor.upload("José")).status).toBe(200);
  expect(await visitor.upload("José")).toMatchObject({
    status: 403,
    body: { code: "too_many_uploads" },
  });
  expect(modelRequests).toHaveLength(2);
});

test("unpacks a Word file in the Worker", async () => {
  // Only word/document.xml, made with "zip -X"
  const docx = Uint8Array.from(
    atob(
      "UEsDBBQAAAAIAAZsml0LMRavLwAAAD4AAAARAAAAd29yZC9kb2N1bWVudC54bWyzKbdKyU8uzU3NK7GzKbcqABEldl75xYdX6iik5qVn5qWmFtnogwRBZAGYhOsAAFBLAQIeAxQAAAAIAAZsml0LMRavLwAAAD4AAAARAAAAAAAAAAEAAACkgQAAAAB3b3JkL2RvY3VtZW50LnhtbFBLBQYAAAAAAQABAD8AAABeAAAAAAA=",
    ),
    (c) => c.charCodeAt(0),
  );
  const visitor = await newVisitor();
  expect((await visitor.upload(docx)).status).toBe(200);
  expect(modelRequests[0]).toContain("\nJosé, engineer\n");
});

test("refuses other websites, empty and huge files, and explains failures", async () => {
  const visitor = await newVisitor();
  const elsewhere = await visitor.upload("José", { Origin: "https://evil.example" });
  expect(elsewhere.status).toBe(400);
  expect(await visitor.upload("")).toMatchObject({ status: 400, body: { code: "bad_file" } });
  expect(await visitor.upload(new Uint8Array(5_000_001))).toMatchObject({
    status: 413,
    body: { code: "too_long" },
  });
  expect(modelRequests).toHaveLength(0);
  model = () => answer("<resume>NONE</resume>");
  expect(await visitor.upload("Milk")).toMatchObject({ status: 400, body: { code: "bad_file" } });
  model = () => Response.json({ error: { code: 402, message: "José" } }, { status: 402 });
  expect(await visitor.upload("José")).toMatchObject({ status: 503, body: { code: "no_credit" } });
  expect(logged).toContain("Resume file failed (402)");
  expect(logged.join()).not.toContain("José");
});
