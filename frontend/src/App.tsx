import { useState } from "react";
import InterviewScreen from "./components/InterviewScreen";
import LoadingScreen from "./components/LoadingScreen";
import ResultsScreen from "./components/ResultsScreen";
import SetupScreen from "./components/SetupScreen";
import { CONNECTING_MESSAGES, ENDING_MESSAGES } from "./constants";
import type { EndReason, SessionSummary } from "./features/api/types";
import { useSetupForm } from "./hooks/useSetupForm";
import { useVoiceSession } from "./hooks/useVoiceSession";

type AppState = "setup" | "connecting" | "interview" | "ending" | "results";

// Keeps the loading screen up long enough to read at least one message
const MIN_CONNECTING_MS = 1500;

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function App() {
  const [appState, setAppState] = useState<AppState>("setup");
  const [summary, setSummary] = useState<SessionSummary | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const setup = useSetupForm();
  const session = useVoiceSession({ onSessionEnded: (reason) => handleEndInterview(reason) });

  async function handleStart() {
    setStartError(null);
    setAppState("connecting");
    try {
      await Promise.all([session.connect(setup.config), delay(MIN_CONNECTING_MS)]);
      // The session may already have ended (dropped) while the loading screen was up
      setAppState((s) => (s === "connecting" ? "interview" : s));
    } catch (err) {
      setAppState("setup");
      setStartError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleEndInterview(reason: EndReason) {
    // "connecting" covers a drop between connect() resolving and the loading screen closing
    if (appState !== "interview" && appState !== "connecting") return;
    setAppState("ending");
    try {
      setSummary(await session.endSession(reason));
    } catch (err) {
      console.error("Failed to end session:", err);
      setSummary(null);
    }
    setAppState("results");
  }

  function handleNewSession() {
    setSummary(null);
    setAppState("setup");
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {appState === "setup" && (
        <SetupScreen form={setup} error={startError} onStart={handleStart} />
      )}

      {appState === "connecting" && <LoadingScreen messages={CONNECTING_MESSAGES} />}

      {appState === "interview" && (
        <InterviewScreen
          connectionState={session.connectionState}
          agentState={session.agentState}
          transcript={session.transcript}
          activeConfig={session.activeConfig}
          durationMinutes={session.durationMinutes}
          elapsedSeconds={session.elapsedSeconds}
          error={session.error}
          agentAnalyser={session.agentAnalyser}
          userAnalyser={session.userAnalyser}
          // Mid-session changes apply to this session only, not the saved setup default
          onDurationChange={session.setDuration}
          onDismissError={session.dismissError}
          onEnd={() => handleEndInterview("user")}
        />
      )}

      {appState === "ending" && <LoadingScreen messages={ENDING_MESSAGES} />}

      {appState === "results" && (
        <ResultsScreen summary={summary} onNewSession={handleNewSession} />
      )}
    </div>
  );
}
