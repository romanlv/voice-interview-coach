import { DeepgramClient } from "@deepgram/sdk";
import {
  catalogHas,
  listCandidates,
  listInterviewers,
  listPositions,
} from "./features/storage/catalog.ts";
import { saveSession } from "./features/storage/session-writer.ts";
import { parsePromptRequest, parseSessionEndRequest } from "./features/session/params.ts";
import { generatePrompt, analyzeSession } from "./features/llm/agent.ts";
import { GREETING } from "./features/llm/system-prompt.ts";
import { parseModelConfig } from "./features/llm/runners/config.ts";

const DEEPGRAM_API_KEY = process.env.DEEPGRAM_API_KEY;
if (!DEEPGRAM_API_KEY) {
  console.error("DEEPGRAM_API_KEY is required");
  process.exit(1);
}

// Fail fast on a malformed LLM_MODEL / LLM_EFFORT rather than on the first request.
// Credentials depend on the provider, so the provider itself reports a missing one.
try {
  const { provider, model, effort } = parseModelConfig();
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
          return Response.json({ error: "Failed to generate token" }, { status: 500 });
        }
      },
    },

    "/api/candidates": listRoute("candidates", listCandidates),
    "/api/interviewers": listRoute("interviewers", listInterviewers),
    "/api/positions": listRoute("positions", listPositions),

    "/api/session/end": {
      POST: async (req, server) => {
        // Analysis is an agent run that can exceed idleTimeout
        server.timeout(req, 0);
        try {
          const request = parseSessionEndRequest(await req.json());
          if (!request || !(await catalogHas(request))) return badRequest(INVALID_REQUEST);

          const sessionFile = await saveSession(request);

          // Transcript is saved at this point — an analysis failure shouldn't fail the request
          try {
            return Response.json(await analyzeSession({ ...request, sessionFile }));
          } catch (err) {
            console.error(`Session analysis failed (transcript saved to ${sessionFile}):`, err);
            return Response.json(null);
          }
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
