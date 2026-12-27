import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Plays a clip until it ends or the returned function stops it. Not an <audio> element: Safari
 * loads those in parts, which the online version doesn't serve, and its security rules block them.
 */
function playClip(voice: string, onEnd: (played: boolean) => void): () => void {
  // Made during the press, or the browser keeps it silent
  const context = new AudioContext();
  let over = false;
  const stop = () => {
    if (over) return;
    over = true;
    void context.close();
  };
  const end = (played: boolean) => {
    if (over) return;
    stop();
    onEnd(played);
  };
  const start = async () => {
    const response = await fetch(`./voices/${voice}.mp3`, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Voice sample: ${response.status}`);
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    if (over) return;
    const source = new AudioBufferSourceNode(context, { buffer });
    source.connect(context.destination);
    source.addEventListener("ended", () => end(true));
    source.start();
  };
  start().catch(() => end(false));
  return stop;
}

/** One voice sample at a time; it stops when the list that uses this closes */
export function useVoiceSample() {
  const [playing, setPlaying] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const toggle = useCallback(
    (voice: string) => {
      stop.current?.();
      stop.current = null;
      setFailed(null);
      setPlaying(null);
      if (voice === playing) return;
      try {
        stop.current = playClip(voice, (played) => {
          setPlaying(null);
          if (!played) setFailed(voice);
        });
        setPlaying(voice);
      } catch {
        setFailed(voice);
      }
    },
    [playing],
  );
  return { playing, failed, toggle };
}
