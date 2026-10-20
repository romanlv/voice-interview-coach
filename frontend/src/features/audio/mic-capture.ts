/// <reference types="vite/client" />
import workletUrl from "./pcm-worklet.ts?worker&url";

let audioContext: AudioContext | null = null;
let workletReady: Promise<void> | null = null;
let mediaStream: MediaStream | null = null;
let sourceNode: MediaStreamAudioSourceNode | null = null;
let workletNode: AudioWorkletNode | null = null;
let analyserNode: AnalyserNode | null = null;
let chunkListener: ((e: MessageEvent<ArrayBuffer>) => void) | null = null;
// Bumped by stopMicrophone so an acquireMic/startStreaming still awaiting
// knows it was cancelled and must not keep or wire up a stale stream
let micGeneration = 0;

/**
 * Must be called from a user gesture (Safari): the context is created and
 * resumed before the first await. Runs at the device's native rate; the
 * worklet downsamples to 16 kHz.
 */
export async function initAudioContext() {
  if (!audioContext || audioContext.state === "closed") {
    const ctx = new AudioContext();
    audioContext = ctx;
    workletReady = ctx.audioWorklet.addModule(workletUrl).catch((err) => {
      // Drop the failed context so the next start retries instead of
      // awaiting this same rejection forever
      if (audioContext === ctx) {
        audioContext = null;
        workletReady = null;
        void ctx.close();
      }
      throw err;
    });
  }
  const ctx = audioContext;
  const ready = workletReady;
  if (ctx.state === "suspended") {
    await ctx.resume();
  }
  await ready;
  return ctx;
}

/**
 * Asks for the microphone. The stream is held here until stopMicrophone, so
 * teardown releases it even if streaming never starts.
 */
export async function acquireMic(): Promise<MediaStream> {
  // A previous session may not have been torn down — never keep its stream
  stopMicrophone();
  const generation = micGeneration;

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });
  if (generation !== micGeneration) {
    for (const t of stream.getTracks()) t.stop();
    throw new Error("Microphone stopped before it started");
  }
  mediaStream = stream;
  return stream;
}

/** Streams 16 kHz mono linear16 PCM from an acquireMic() stream in ~80 ms chunks to `onAudioChunk`. */
export async function startStreaming(
  stream: MediaStream,
  onAudioChunk: (buffer: ArrayBuffer) => void,
) {
  const generation = micGeneration;
  const ctx = await initAudioContext();
  // stopMicrophone ran meanwhile (or before): the stream is already stopped
  if (generation !== micGeneration || stream !== mediaStream) {
    throw new Error("Microphone stopped before it started");
  }

  sourceNode = ctx.createMediaStreamSource(stream);

  analyserNode = ctx.createAnalyser();
  analyserNode.fftSize = 256;
  sourceNode.connect(analyserNode);

  // No outputs: the node is pulled by its input alone, so it needn't reach
  // the destination (which would also risk echoing the mic to speakers)
  workletNode = new AudioWorkletNode(ctx, "pcm-downsampler", {
    numberOfInputs: 1,
    numberOfOutputs: 0,
    channelCount: 1,
    channelCountMode: "explicit",
  });
  chunkListener = (e) => onAudioChunk(e.data);
  workletNode.port.addEventListener("message", chunkListener);
  workletNode.port.start();
  sourceNode.connect(workletNode);
}

export function getMicAnalyser() {
  return analyserNode;
}

export function stopMicrophone() {
  micGeneration++;
  if (workletNode) {
    // Chunks already in flight must not reach the old session's callback
    if (chunkListener) workletNode.port.removeEventListener("message", chunkListener);
    chunkListener = null;
    // Processors live until process() returns false, even when disconnected.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- MessagePort has no targetOrigin
    workletNode.port.postMessage("stop");
    workletNode.disconnect();
    workletNode = null;
  }
  if (sourceNode) {
    sourceNode.disconnect();
    sourceNode = null;
  }
  if (analyserNode) {
    analyserNode.disconnect();
    analyserNode = null;
  }
  if (mediaStream) {
    for (const t of mediaStream.getTracks()) t.stop();
    mediaStream = null;
  }
}
