import { DEFAULT_VOICE } from "../../constants";

interface AgentSettingsInput {
  prompt: string;
  greeting: string;
  /** Aura-2 voice name, e.g. "thalia" */
  voice: string;
}

/** The Settings message that configures a Deepgram Voice Agent session. */
export function buildAgentSettings({ prompt, greeting, voice }: AgentSettingsInput) {
  return {
    type: "Settings",
    audio: {
      // Matches what mic-capture streams and what TTSPlayer expects
      input: { encoding: "linear16", sample_rate: 16000 },
      output: { encoding: "linear16", sample_rate: 24000, container: "none" },
    },
    agent: {
      listen: {
        // Flux end-of-turn detection: high threshold so long, pausing
        // answers aren't cut off mid-thought
        provider: {
          type: "deepgram",
          version: "v2",
          model: "flux-general-en",
          eot_threshold: 0.85,
          eot_timeout_ms: 7000,
        },
      },
      think: {
        provider: { type: "google", model: "gemini-3-flash-preview" },
        prompt,
      },
      speak: {
        provider: { type: "deepgram", model: `aura-2-${voice || DEFAULT_VOICE}-en` },
      },
      // Spoken on start and recorded in the LLM history as the agent's first turn
      greeting,
    },
  } as const;
}
