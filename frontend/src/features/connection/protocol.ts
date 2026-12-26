// Deepgram Voice Agent server events
export const EVT_CONVERSATION_TEXT = "ConversationText";
export const EVT_USER_STARTED_SPEAKING = "UserStartedSpeaking";
// Only sent for non-verbalized LLM output; most turns go straight from the
// user's ConversationText to AgentStartedSpeaking
export const EVT_AGENT_THINKING = "AgentThinking";
export const EVT_AGENT_STARTED_SPEAKING = "AgentStartedSpeaking";
export const EVT_AGENT_AUDIO_DONE = "AgentAudioDone";
export const EVT_INJECTION_REFUSED = "InjectionRefused";
export const EVT_ERROR = "Error";
export const EVT_WARNING = "Warning";
// Deepgram can also refuse an injection as a Warning with one of these codes,
// e.g. INJECT_AGENT_MESSAGE_DURING_USER_SPEECH
export const WARN_INJECTION_REFUSED_PREFIX = "INJECT_AGENT_MESSAGE_DURING";

/** Client messages sent after Settings */
export type ClientMessage =
  | { type: "KeepAlive" }
  // Spoken verbatim, bypassing the LLM
  | { type: "InjectAgentMessage"; message: string }
  // Appended to the LLM prompt, never spoken
  | { type: "UpdatePrompt"; prompt: string }
  // Used from the agent's next turn
  | { type: "UpdateSpeak"; speak: { provider: { type: string; model: string } } };

/** The fields we read from server events; which ones are present depends on `type` */
export interface AgentEvent {
  type: string;
  role?: string;
  content?: string;
  /** InjectionRefused, and older Error/Warning payloads */
  message?: string;
  /** Error/Warning */
  description?: string;
  code?: string;
}
