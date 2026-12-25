import { DeepgramClient } from "@deepgram/sdk";
import {
  catalogHas,
  listCandidates,
  listInterviewers,
  listPositions,
} from "./features/storage/catalog.ts";
import { saveSession, saveSummary } from "./features/storage/session-writer.ts";
import { parsePromptRequest, parseSessionEndRequest } from "./features/session/params.ts";
import { describeTokenError } from "./features/session/token-error.ts";
import { generatePrompt, analyzeSession } from "./features/llm/agent.ts";
import { parseFileContent, parseFilePath } from "./features/files/params.ts";
import { readUserFile, writeUserFile } from "./features/storage/user-files.ts";
import type { SessionSummary } from "./features/llm/output.ts";
import { GREETING } from "./features/llm/system-prompt.ts";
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
    return content === null
      ? Response.json({ error: "File not found" }, { status: 404 })
      : Response.json({ content });
  } catch (err) {
    console.error("File read error:", err);
    return Response.json({ error: "Couldn't read the file" }, { status: 500 });
  }
}

/** POST creates and refuses to replace; PUT replaces. */
const saveFileRoute = (overwrite: boolean) => async (req: Request) => {
  const file = parseFileUrl(req);
  if (!file) return badRequest(INVALID_FILE);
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

const SAMPLE_RESUME = Bun.file(
  new URL("../eval-fixtures/data/candidates/alex-rivera/resume.md", import.meta.url),
);

const HOST = process.env.HOST || "0.0.0.0";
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

    "/api/candidates": listRoute("candidates", listCandidates),
    "/api/interviewers": listRoute("interviewers", listInterviewers),
    "/api/positions": listRoute("positions", listPositions),

    "/api/files/*": {
      GET: readFileRoute,
      POST: saveFileRoute(false),
      PUT: saveFileRoute(true),
    },

    "/api/sample-resume": {
      GET: async () => Response.json({ name: "alex-rivera", content: await SAMPLE_RESUME.text() }),
    },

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
