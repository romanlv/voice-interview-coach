import { expect, test } from "bun:test";
import { LinkError, readPage } from "../../../../shared/public-page.ts";
import { openPublicPage } from "./public-fetch.ts";

const init = { headers: {}, signal: AbortSignal.timeout(5_000) };

test("doesn't connect to a name that points to this computer", async () => {
  let requests = 0;
  const server = Bun.serve({
    port: 0,
    fetch: () => {
      requests++;
      return new Response("private");
    },
  });
  try {
    // The name itself is refused earlier; this is the check of the address behind it
    const opened = openPublicPage(new URL(`http://localhost:${server.port}/`), init);
    expect(await opened.catch((err: unknown) => err)).toBeInstanceOf(LinkError);
    expect(requests).toBe(0);
  } finally {
    await server.stop(true);
  }
});

test("a name that doesn't exist is the link's fault", async () => {
  const read = readPage("https://nothing.invalid/", openPublicPage);
  expect(await read.catch((err: unknown) => err)).toBeInstanceOf(LinkError);
});
