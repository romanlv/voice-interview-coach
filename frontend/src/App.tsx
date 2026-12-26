import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CallScreen from "./components/CallScreen";
import {
  FeedbackPage,
  FilesPage,
  InterviewerPage,
  JobPage,
  NewInterviewerPage,
  NewPositionPage,
  NewProfilePage,
  NotesPage,
  ResumePage,
} from "./components/FilePages";
import HomePage from "./components/HomePage";
import { LinkPage, PrivacyPage } from "./components/online/SpacePages";
import { TabBar } from "./components/Page";
import PositionPage from "./components/PositionPage";
import SessionPage from "./components/SessionPage";
import { UnsavedCall } from "./components/UnsavedCall";
import WaitingScreen from "./components/WaitingScreen";
import { CONNECTING_MESSAGES, ENDING_MESSAGES } from "./constants";
import type { EndReason } from "./features/api/types";
import { openLocalCall } from "./features/connection/local-call.ts";
import { openOnlineCall } from "./features/connection/online-call.ts";
import { AppContext, type AppValue, type OnlineSpace, type StartOptions } from "./hooks/useApp";
import { useLibrary } from "./hooks/useLibrary";
import { useSettings } from "./hooks/useSettings";
import { useVoiceSession } from "./hooks/useVoiceSession";
import { interviewerName, NO_TINT, positionLabel, tintFor } from "./lib/library";
import { navigate, parseRoute, useHash } from "./lib/router";

type Phase = "browsing" | "connecting" | "call" | "ending" | "unsaved";

// Keeps the waiting screen up long enough to read
const MIN_CONNECTING_MS = 1500;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function App({ online = null }: { online?: OnlineSpace | null }) {
  const [phase, setPhase] = useState<Phase>("browsing");
  const [startError, setStartError] = useState<string | null>(null);
  // Null when nobody spoke, so there was nothing to save
  const [saveError, setSaveError] = useState<string | null>(null);
  const library = useLibrary();
  const settings = useSettings(online !== null);
  const session = useVoiceSession({
    openCall: online ? openOnlineCall : openLocalCall,
    onSessionEnded: (reason) => endCall(reason),
  });
  // Changes when a start is cancelled, so its late failure isn't shown
  const attempt = useRef(0);
  const hash = useHash();

  async function start({ interviewer, position, mode }: StartOptions) {
    const current = ++attempt.current;
    setStartError(null);
    setPhase("connecting");
    try {
      const connected = session.connect({
        candidate: library.candidate,
        interviewer,
        position: position ?? "",
        positionDescription: "",
        mode,
        ttsVoice: settings.voiceFor(interviewer, library.interviewers),
        durationMinutes: settings.length,
      });
      await Promise.all([connected, delay(MIN_CONNECTING_MS)]);
      // The call may already have ended (dropped) while the waiting screen was up
      if (current === attempt.current) setPhase((p) => (p === "connecting" ? "call" : p));
    } catch (err) {
      if (current !== attempt.current) return;
      setPhase("browsing");
      setStartError((err as Error).message);
    }
  }

  function cancelStart() {
    attempt.current++;
    session.cancel();
    setPhase("browsing");
  }

  async function endCall(reason: EndReason) {
    // "connecting" covers a drop between connect() resolving and the waiting screen closing
    if (phase !== "call" && phase !== "connecting") return;
    setPhase("ending");
    const before = new Set(library.sessions.map((s) => s.name));
    try {
      const name = await session.endSession(reason);
      const record = await library.reloadRecord();
      const saved = name ?? record?.sessions.find((s) => !before.has(s.name))?.name;
      if (saved) {
        navigate({ page: "session", name: saved, view: "feedback" });
        setPhase("browsing");
        return;
      }
      setSaveError(null);
    } catch (err) {
      setSaveError((err as Error).message);
    }
    setPhase("unsaved");
  }

  const busy = phase === "call" || phase === "ending" || phase === "unsaved";
  const hasWords = session.transcript.length > 0;
  const onBusyChange = online?.onBusyChange;
  useEffect(() => onBusyChange?.(phase !== "browsing"), [onBusyChange, phase]);
  useEffect(() => {
    if (!busy || (phase === "unsaved" && !hasWords)) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [busy, phase, hasWords]);

  // A new page starts at its top
  useEffect(() => {
    scrollTo(0, 0);
  }, [hash, phase]);

  const latestStart = useRef(start);
  useEffect(() => {
    latestStart.current = start;
  });
  const startCall = useCallback((options: StartOptions) => void latestStart.current(options), []);
  const [drafts] = useState(() => new Map<string, unknown>());
  const app = useMemo<AppValue>(
    () => ({
      online,
      library,
      settings,
      start: startCall,
      startError,
      dismissStartError: () => setStartError(null),
      drafts,
    }),
    [online, library, settings, startCall, startError, drafts],
  );

  const config = session.activeConfig;
  const interviewer = config?.interviewer ?? "";
  const voice = session.voice ?? settings.voiceFor(interviewer, library.interviewers);
  const who = interviewerName(library.interviewers, interviewer);

  function screen() {
    if (phase === "connecting") {
      return (
        <WaitingScreen
          key="connecting"
          title="Preparing your interview"
          messages={CONNECTING_MESSAGES}
          voice={voice}
          onCancel={cancelStart}
        />
      );
    }
    if (phase === "ending") {
      return (
        <WaitingScreen
          key="ending"
          title="Saving and scoring"
          messages={ENDING_MESSAGES}
          voice={voice}
        />
      );
    }
    if (phase === "unsaved") {
      return (
        <UnsavedCall
          error={saveError}
          transcript={session.transcript}
          interviewer={who}
          onClose={() => setPhase("browsing")}
        />
      );
    }
    if (phase === "call" && config) {
      const position = library.positions.find((p) => p.id === config.position);
      return (
        <CallScreen
          practice={config.mode === "practice"}
          interviewer={who}
          position={position ? positionLabel(position).primary : null}
          tint={position ? tintFor(position.id) : NO_TINT}
          voice={voice}
          orb={
            settings.hasOwnOrb(interviewer)
              ? settings.orbFor(interviewer, library.interviewers)
              : voice
          }
          agentState={session.agentState}
          transcript={session.transcript}
          captions={settings.captions ? session.captions : null}
          onCaptionsChange={settings.setCaptions}
          playedTime={session.playedTime}
          durationMinutes={session.durationMinutes}
          elapsedSeconds={session.elapsedSeconds}
          error={session.error}
          agentAnalyser={session.agentAnalyser}
          userAnalyser={session.userAnalyser}
          // For this call only; the remembered length stays
          onDurationChange={online ? undefined : session.setDuration}
          canChangeVoice={session.canChangeVoice}
          onVoiceChange={session.changeVoice}
          onDismissError={session.dismissError}
          onEnd={() => endCall("user")}
        />
      );
    }
    return (
      <>
        <CurrentPage hash={hash} online={online !== null} candidate={library.candidate} />
        {library.candidate && <TabBar />}
      </>
    );
  }

  return (
    <AppContext value={app}>
      <div className="flex min-h-dvh flex-col">{screen()}</div>
    </AppContext>
  );
}

function CurrentPage({
  hash,
  online,
  candidate,
}: {
  hash: string;
  online: boolean;
  candidate: string;
}) {
  const route = parseRoute(hash);
  if (online && route.page === "link") return <LinkPage />;
  if (online && route.page === "privacy") return <PrivacyPage />;
  if (!online && route.page === "new-profile") return <NewProfilePage />;
  switch (route.page) {
    case "position":
      return <PositionPage id={route.id} interviewer={route.interviewer} />;
    case "feedback":
      return <FeedbackPage position={route.position} />;
    case "files":
      return <FilesPage />;
    case "notes":
      return <NotesPage />;
    case "resume":
      // An open form must not end up saving into another profile
      return <ResumePage key={candidate} />;
    case "session":
      return <SessionPage key={route.name} name={route.name} view={route.view} from={route.from} />;
    case "job":
      return <JobPage id={route.id} from={route.from} edit={route.edit} />;
    case "new-position":
      return <NewPositionPage from={route.from} />;
    case "new-interviewer":
      return (
        <NewInterviewerPage key={route.basedOn} position={route.position} basedOn={route.basedOn} />
      );
    case "interviewer":
      return <InterviewerPage id={route.id} editFor={route.editFor} />;
    default:
      return <HomePage />;
  }
}
