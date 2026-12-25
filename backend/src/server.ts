import { DeepgramClient } from "@deepgram/sdk";
import {
  catalogHas,
  listCandidates,
  listInterviewers,
  listPositions,
} from "./features/storage/catalog.ts";
import { saveSession, saveSummary } from "./features/storage/session-writer.ts";
import { isSlug, parsePromptRequest, parseSessionEndRequest } from "../../shared/session-params.ts";
import { isSessionName } from "../../shared/session-record.ts";
import { describeTokenError } from "./features/session/token-error.ts";
import { generatePrompt, analyzeSession } from "./features/llm/agent.ts";
import { parseFileContent, parseFilePath } from "../../shared/file-params.ts";
import { EXAMPLE_NAME, readExample, readExampleResume } from "./features/storage/example.ts";
import { listSessionItems, readSession } from "./features/storage/session-reader.ts";
import { readUserFile, writeUserFile } from "./features/storage/user-files.ts";
import type { SessionSummary } from "../../shared/output.ts";
import { GREETING } from "../../shared/prompts.ts";
import { parseModelConfig } from "./features/llm/runners/config.ts";
import { getRunner } from "./features/llm/runners/index.ts";

const DEEPGRAM_API_KEY = process.env.DEEPGRAM_API_KEY;
if (!DEEPGRAM_API_KEY) {
  console.error("DEEPGRAM_API_KEY is required");
  process.exit(1);
}

// Fail fast on malformed LLM settings rather than on the first request. Except for OpenRouter,
// the provider itself reports a missing credential when it is first used.
try {
  const { provider, model, effort } = parseModelConfig();
  getRunner();
  console.log(`LLM: ${provider}:${model}${effort ? ` (effort ${effort})` : ""}`);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

const deepgram = new DeepgramClient({ apiKey: DEEPGRAM_API_KEY });

const badRequest = (error: string) => Response.json({ error }, { status: 400 });
const notFound = (error: string) => Response.json({ error }, { status: 404 });
const INVALID_REQUEST = "Invalid or unknown candidate, interviewer, position or mode";

const listRoute = (name: string, list: () => Promise<string[]>) => ({
  GET: async () => {
    try {
      return Response.json(await list());
    } catch (err) {
      console.error(`Failed to list ${name}:`, err);
      return Response.json({ error: `Failed to list ${name}` }, { status: 500 });
    }
  },
});

const FILES_ROUTE = "/api/files/";
const parseFileUrl = (req: Request) =>
  parseFilePath(new URL(req.url).pathname.slice(FILES_ROUTE.length));
const INVALID_FILE =
  "Names can use letters A-Z, numbers, spaces, dots, dashes and underscores, up to 80 characters";

async function readFileRoute(req: Request): Promise<Response> {
  const file = parseFileUrl(req);
  if (!file) return badRequest(INVALID_FILE);
  try {
    const content = await readUserFile(file);
    return content === null ? notFound("File not found") : Response.json({ content });
  } catch (err) {
    console.error("File read error:", err);
    return Response.json({ error: "Couldn't read the file" }, { status: 500 });
  }
}

/** POST creates and refuses to replace; PUT replaces. */
const saveFileRoute = (overwrite: boolean) => async (req: Request) => {
  const file = parseFileUrl(req);
  if (!file) return badRequest(INVALID_FILE);
  if (file.kind === "profile") return badRequest("The coach's notes can't be edited");
  // Other websites can't send this type without a CORS preflight, which we never approve
  if (!req.headers.get("content-type")?.startsWith("application/json")) {
    return badRequest("Expected JSON");
  }
  const parsed = parseFileContent(await req.json().catch(() => null));
  if ("error" in parsed) return badRequest(parsed.error);
  try {
    if (await writeUserFile(file, parsed.content, { overwrite })) return Response.json({});
    return Response.json({ error: "That name is already used" }, { status: 409 });
  } catch (err) {
    console.error("File save error:", err);
    return Response.json({ error: "Couldn't write the file" }, { status: 500 });
  }
};

/** What the candidate has: which files exist, and past sessions, newest first. */
async function candidateRoute(candidate: string): Promise<Response> {
  if (!isSlug(candidate)) return badRequest(INVALID_FILE);
  try {
    if (!(await listCandidates()).includes(candidate)) return notFound("Profile not found");
    const [resume, profile, sessions] = await Promise.all([
      readUserFile({ kind: "resume", candidate }),
      readUserFile({ kind: "profile", candidate }),
      listSessionItems(candidate),
    ]);
    return Response.json({ hasResume: resume !== null, hasProfile: profile !== null, sessions });
  } catch (err) {
    console.error("Candidate read error:", err);
    return Response.json({ error: "Couldn't read the profile" }, { status: 500 });
  }
}

async function sessionRoute(candidate: string, name: string): Promise<Response> {
  if (!isSlug(candidate) || !isSessionName(name)) return badRequest("Invalid session");
  try {
    const session = await readSession(candidate, name);
    return session ? Response.json(session) : notFound("Session not found");
  } catch (err) {
    console.error("Session read error:", err);
    return Response.json({ error: "Couldn't read the session" }, { status: 500 });
  }
}

// Only this computer by default: there is no login
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT) || 8082;

Bun.serve({
  hostname: HOST,
  port: PORT,
  idleTimeout: 120,

  routes: {
    "/api/deepgram-token": {
      GET: async () => {
        try {
          const tokenData = await deepgram.auth.v1.tokens.grant();
          return Response.json({ access_token: tokenData.access_token });
        } catch (err) {
          console.error("Token generation error:", err);
          return Response.json({ error: describeTokenError(err) }, { status: 500 });
        }
      },
    },

    // Tells the screens which version of the app they are in
    "/api/config": { GET: () => Response.json({ mode: "local" }) },

    "/api/candidates": listRoute("candidates", listCandidates),
    "/api/candidates/:candidate": { GET: (req) => candidateRoute(req.params.candidate) },
    "/api/candidates/:candidate/sessions/:name": {
      GET: (req) => sessionRoute(req.params.candidate, req.params.name),
    },
    "/api/interviewers": listRoute("interviewers", listInterviewers),
    "/api/positions": listRoute("positions", listPositions),

    "/api/files/*": {
      GET: readFileRoute,
      POST: saveFileRoute(false),
      PUT: saveFileRoute(true),
    },

    "/api/sample-resume": {
      GET: async () => Response.json({ name: EXAMPLE_NAME, content: await readExampleResume() }),
    },

    "/api/example": { GET: async () => Response.json(await readExample()) },

    "/api/session/end": {
      POST: async (req, server) => {
        // Analysis is an agent run that can exceed idleTimeout
        server.timeout(req, 0);
        try {
          const request = parseSessionEndRequest(await req.json());
          if (!request || !(await catalogHas(request))) return badRequest(INVALID_REQUEST);

          const sessionFile = await saveSession(request);

          // Transcript is saved at this point — an analysis failure shouldn't fail the request
          let summary: SessionSummary;
          try {
            summary = await analyzeSession({ ...request, sessionFile });
          } catch (err) {
            console.error(`Session analysis failed (transcript saved to ${sessionFile}):`, err);
            return Response.json(null);
          }
          // The user still sees the feedback if only saving it fails
          await saveSummary(sessionFile, summary).catch((err) =>
            console.error(`Couldn't save the feedback for ${sessionFile}:`, err),
          );
          return Response.json(summary);
        } catch (err) {
          console.error("Session end error:", err);
          return Response.json({ error: "Failed to process session end" }, { status: 500 });
        }
      },
    },

    "/api/prompt": {
      POST: async (req, server) => {
        // Prompt generation is an agent run that can exceed idleTimeout
        server.timeout(req, 0);
        try {
          const request = parsePromptRequest(await req.json());
          if (!request || !(await catalogHas(request))) return badRequest(INVALID_REQUEST);

          const prompt = await generatePrompt(request, req.signal);
          return Response.json({ prompt, greeting: GREETING });
        } catch (err) {
          console.error("Prompt generation error:", err);
          return Response.json({ error: "Failed to generate prompt" }, { status: 500 });
        }
      },
    },
  },
});

console.log(`Server listening on ${HOST}:${PORT}`);
