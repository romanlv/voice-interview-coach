import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import worker from "../src/index.ts";
import { SpaceStore } from "../src/store.ts";

export const ORIGIN = "https://coach.example";
export const RESUME = "# José\nBackend engineer\n";

export type Settings = Partial<Record<string, unknown>>;
type Answer = { status: number; body: any; headers: Headers };

/** A browser: keeps its cookie, sends Origin */
export class Visitor {
  cookie = "";
  link = "";
  readonly #settings: Settings;

  constructor(settings: Settings = {}) {
    this.#settings = settings;
  }

  async send(method: string, path: string, body?: unknown, headers = {}): Promise<Answer> {
    const request = new Request<unknown, IncomingRequestCfProperties>(`${ORIGIN}/api/${path}`, {
      method,
      headers: {
        ...(method !== "GET" && { Origin: ORIGIN }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
        ...(this.cookie && { Cookie: `theme=dark; ${this.cookie}` }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const res = await worker.fetch(request, { ...env, ...this.#settings } as Cloudflare.Env);
    const cookie = res.headers.get("Set-Cookie");
    if (cookie) this.cookie = cookie.split(";")[0] ?? "";
    const answer: Answer = { status: res.status, body: await res.json(), headers: res.headers };
    if (answer.body?.link) this.link = answer.body.link;
    return answer;
  }

  /** Sends a file's bytes, as the page does */
  async upload(content: string | Uint8Array, headers = {}) {
    const request = new Request<unknown, IncomingRequestCfProperties>(`${ORIGIN}/api/resume-file`, {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "Content-Type": "application/octet-stream",
        ...(this.cookie && { Cookie: this.cookie }),
        ...headers,
      },
      body: content,
    });
    const res = await worker.fetch(request, { ...env, ...this.#settings } as Cloudflare.Env);
    return { status: res.status, body: await res.json<{ content?: string; code?: string }>() };
  }

  get = async (path: string) => (await this.send("GET", path)).body;

  get key() {
    const [spaceId = "", secret = ""] = this.link.split("#")[1]?.split(".") ?? [];
    return { spaceId, secret };
  }

  get stub() {
    return env.USER_SPACE.get(env.USER_SPACE.idFromString(this.key.spaceId));
  }

  /** Settings that the Durable Object reads itself */
  setInSpace = (settings: Settings) =>
    runInDurableObject(this.stub, (space) => {
      const target = space as unknown as { env: object };
      target.env = { ...target.env, ...settings };
    });

  inStore = <T>(run: (store: SpaceStore, state: DurableObjectState) => T) =>
    runInDurableObject(this.stub, (_, state) => run(new SpaceStore(state.storage), state));
}

export async function newVisitor(name = "José", settings: Settings = {}): Promise<Visitor> {
  const visitor = new Visitor(settings);
  const { status } = await visitor.send("POST", "space", {
    name,
    resume: RESUME,
    turnstileToken: "ok",
  });
  expect(status).toBe(200);
  return visitor;
}
