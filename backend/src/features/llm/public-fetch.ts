import { lookup } from "node:dns/promises";
import { checkAddresses, LinkError, type OpenPage } from "../../../../shared/public-page.ts";

/**
 * Connects to an address it has checked itself. This computer is inside a private network, and
 * looking the name up a second time could give another answer.
 */
export const openPublicPage: OpenPage = async (url, { headers, signal }) => {
  const found = await lookup(url.hostname, { all: true }).catch(() => []);
  checkAddresses(found.map((a) => a.address));
  // Not every home connection has IPv6
  const target = found.find((a) => a.family === 4) ?? found[0];
  if (!target) throw new LinkError("This page couldn't be opened");
  const host = target.family === 6 ? `[${target.address}]` : target.address;
  return fetch(`${url.protocol}//${host}${url.pathname}${url.search}`, {
    headers: { ...headers, Host: url.hostname },
    redirect: "manual",
    signal,
    // The certificate must still be the one for the name
    tls: { serverName: url.hostname },
  });
};
