import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { newVisitor, Visitor } from "./visitor.ts";

const LINK = "https://jobs.example.com/secret-link";
const DUTIES =
  "You plan the menu, order the food and lead a kitchen of six people every evening, and you train the new cooks who join us in spring.";
const NEEDS = "At least three years as a cook in a busy restaurant, and a food safety certificate.";
const PAGE = `<h1>Head Cook</h1><p>${DUTIES}</p><p>${NEEDS}</p><p>Free meals</p>`;

let pageRequests: { url: string; init: RequestInit }[];
let modelRequests: Record<string, unknown>[];
let addresses: string[];
let page: () => Response;
let model: () => Response;
const logged: string[] = [];

const html = (body: string) => new Response(body, { headers: { "Content-Type": "text/html" } });
const answer = (content: string) => Response.json({ choices: [{ message: { content } }] });

beforeEach(() => {
  pageRequests = [];
  modelRequests = [];
  logged.length = 0;
  addresses = ["93.184.216.34"];
  page = () => html(PAGE);
  model = () => answer("<company></company><title>Head Cook</title><lines>1-3</lines>");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.includes("turnstile")) return Response.json({ success: true });
    if (url.startsWith("https://cloudflare-dns.com/")) {
      const type = Number(new URL(url).searchParams.get("type"));
      const found = type === 1 ? addresses.map((data) => ({ type, data })) : [];
      return Response.json({ Answer: [{ type: 5, data: "alias.example.com." }, ...found] });
    }
    if (url.includes("openrouter")) {
      modelRequests.push(JSON.parse(String(init.body)));
      return model();
    }
    pageRequests.push({ url, init });
    return page();
  });
  const log = (...args: unknown[]) => void logged.push(args.join(" "));
  vi.spyOn(console, "log").mockImplementation(log);
  vi.spyOn(console, "warn").mockImplementation(log);
  vi.spyOn(console, "error").mockImplementation(log);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const send = (visitor: Visitor, url: unknown = LINK) => visitor.send("POST", "job-link", { url });

test("reads an ad for a space and saves nothing", async () => {
  const visitor = await newVisitor();
  expect(await send(visitor)).toMatchObject({
    status: 200,
    body: { company: "", jobTitle: "Head Cook", content: `## Head Cook\n\n${DUTIES}\n\n${NEEDS}` },
  });
  expect(await visitor.get("positions")).toEqual([]);
  expect(pageRequests).toHaveLength(1);
  expect(pageRequests[0]?.init.redirect).toBe("manual");
  const headers = new Headers(pageRequests[0]?.init.headers);
  expect(headers.has("Cookie") || headers.has("Authorization")).toBe(false);
  expect(modelRequests[0]?.provider).toMatchObject({ data_collection: "deny", zdr: true });
});

test("needs a space, and a request from our own page", async () => {
  expect(await send(new Visitor())).toMatchObject({ status: 401, body: { code: "no_space" } });
  const visitor = await newVisitor();
  const elsewhere = { Origin: "https://evil.example" };
  expect((await visitor.send("POST", "job-link", { url: LINK }, elsewhere)).status).toBe(400);
  expect((await visitor.send("POST", "job-link", {})).status).toBe(400);
  expect(pageRequests).toHaveLength(0);
});

test("doesn't request private addresses", async () => {
  const visitor = await newVisitor();
  const refused = { status: 400, body: { code: "bad_job_link" } };
  for (const link of ["http://localhost/", "http://10.0.0.1/", "https://a.example:8443/"]) {
    expect(await send(visitor, link)).toMatchObject(refused);
  }
  addresses = ["93.184.216.34", "192.168.1.1"];
  expect(await send(visitor)).toMatchObject(refused);
  expect(pageRequests).toHaveLength(0);
  addresses = ["93.184.216.34"];
  page = () => new Response(null, { status: 302, headers: { Location: "http://127.0.0.1/" } });
  expect(await send(visitor)).toMatchObject(refused);
  expect(pageRequests).toHaveLength(1);
});

test("explains failures, and logs neither the link nor the page", async () => {
  const visitor = await newVisitor();
  page = () => new Response("no", { status: 403 });
  const blocked = await send(visitor);
  expect(blocked).toMatchObject({ status: 400, body: { code: "bad_job_link" } });
  expect(blocked.body.error).toContain("paste it instead");
  page = () => html(PAGE);
  model = () => answer("<lines>1-3");
  expect(await send(visitor)).toMatchObject({ status: 503, body: { code: "model_down" } });
  model = () => Response.json({ error: { code: 402, message: DUTIES } }, { status: 402 });
  expect(await send(visitor)).toMatchObject({ status: 503, body: { code: "no_credit" } });
  expect(logged).toContain("Job link failed (402)");
  expect(logged.join()).not.toMatch(/secret-link|jobs\.example|menu/);
});
