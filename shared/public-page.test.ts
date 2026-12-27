import { expect, test } from "bun:test";
import {
  checkAddresses,
  isPublicAddress,
  LinkError,
  type OpenPage,
  parsePageUrl,
  readPage,
} from "./public-page.ts";

const html = (body: string, headers = {}) =>
  new Response(body, { headers: { "content-type": "text/html; charset=utf-8", ...headers } });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

/** Reads a link from a made-up web; also returns the addresses that were requested. */
async function read(link: string, pages: Record<string, () => Response>) {
  const opened: string[] = [];
  const open: OpenPage = async (url) => {
    opened.push(url.href);
    const page = pages[url.href];
    if (!page) throw new Error(`secret detail about ${url.href}`);
    return page();
  };
  const result = await readPage(link, open).catch((err: unknown) => err);
  return { result, opened, error: result instanceof LinkError ? result.message : null };
}

test("accepts ordinary links, also without https", () => {
  expect(parsePageUrl(" https://jobs.example.com/a?b=1#apply ").href).toBe(
    "https://jobs.example.com/a?b=1",
  );
  expect(parsePageUrl("jobs.example.com/a").href).toBe("https://jobs.example.com/a");
  expect(parsePageUrl("http://jobs.example.com:80/").href).toBe("http://jobs.example.com/");
});

test.each([
  "",
  "not a link",
  "file:///etc/passwd",
  "ftp://example.com/",
  "javascript:alert(1)",
  "http://localhost/",
  "http://LOCALHOST./",
  "http://app.localhost/",
  "http://printer/",
  "http://printer.local/",
  "http://db.internal/",
  "http://127.0.0.1/",
  "http://127.1/",
  "http://2130706433/",
  "http://0x7f.0.0.1/",
  "http://0177.0.0.1/",
  "http://93.184.216.34/",
  "http://[::1]/",
  "http://[::ffff:10.0.0.1]/",
  "http://jobs.example.com:8080/",
  "https://jobs.example.com:22/",
  "https://user:pass@jobs.example.com/",
  `https://jobs.example.com/${"a".repeat(2_000)}`,
])("refuses the link %j", (link) => {
  expect(() => parsePageUrl(link)).toThrow(LinkError);
});

test("tells public addresses from private ones", () => {
  for (const ip of ["93.184.216.34", "172.15.0.1", "172.32.0.1", "2606:4700::1111"]) {
    expect([ip, isPublicAddress(ip)]).toEqual([ip, true]);
  }
  const privateOnes =
    "0.0.0.0 10.1.2.3 100.64.0.1 127.0.0.1 169.254.169.254 172.16.0.1 172.31.255.255 192.168.1.1 198.18.0.1 224.0.0.1 255.255.255.255 :: ::1 ::ffff:10.0.0.1 ::ffff:a00:1 64:ff9b::a00:1 fc00::1 fd12::1 fe80::1 fe80::1%en0 ff02::1 2001::1 2001:db8::1 2002:a00:1::1 1.2.3 1.2.3.999 name";
  for (const ip of privateOnes.split(" ")) expect([ip, isPublicAddress(ip)]).toEqual([ip, false]);
  expect(() => checkAddresses(["93.184.216.34", "10.0.0.1"])).toThrow(LinkError);
  expect(() => checkAddresses([])).toThrow(LinkError);
});

test("follows redirects, and checks every address on the way", async () => {
  const pages = {
    "https://a.example/": () => redirect("/next"),
    "https://a.example/next": () => redirect("https://b.example/ad"),
    "https://b.example/ad": () => html("<p>Ad é</p>"),
    "https://c.example/": () => redirect("http://169.254.169.254/latest"),
    "https://d.example/": () => redirect("file:///etc/passwd"),
    "https://loop.example/": () => redirect("/"),
  };
  expect((await read("https://a.example/", pages)).result).toEqual({
    text: "<p>Ad é</p>",
    isHtml: true,
  });
  for (const link of ["https://c.example/", "https://d.example/"]) {
    const { error, opened } = await read(link, pages);
    expect(error).not.toBeNull();
    expect(opened).toEqual([link]);
  }
  const loop = await read("https://loop.example/", pages);
  expect(loop.error).toContain("couldn't be opened");
  expect(loop.opened).toHaveLength(6);
});

test("explains pages it can't read, without quoting the link", async () => {
  const link = "https://a.example/";
  const status = (code: number) => () => new Response("", { status: code });
  const reasons: [() => Response, string][] = [
    [status(403), "doesn't let the app read"],
    [status(429), "doesn't let the app read"],
    [status(404), "doesn't exist"],
    [status(500), "couldn't be opened"],
    [() => html("%PDF", { "content-type": "application/pdf" }), "isn't a web page"],
    [() => html("x".repeat(4_000_001)), "too large"],
    [
      () => {
        throw new Error(`refused ${link}`);
      },
      "couldn't be opened",
    ],
  ];
  for (const [page, reason] of reasons) {
    const { error } = await read(link, { [link]: page });
    expect(error).toContain(reason);
    expect(error).not.toContain("a.example");
  }
});

test("reads other alphabets", async () => {
  const link = "https://a.example/";
  const body = new Uint8Array([...Buffer.from('<meta charset="windows-1251">'), 0xc4, 0xe0]);
  const { result } = await read(link, {
    [link]: () => new Response(body, { headers: { "content-type": "text/html" } }),
  });
  expect(result).toMatchObject({ text: '<meta charset="windows-1251">Да' });
});
