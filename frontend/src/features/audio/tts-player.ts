const SAMPLE_RATE = 24000;
// When the queue has drained, schedule the next chunk slightly ahead so a
// late-arriving follow-up chunk lands seamlessly instead of leaving a gap
const JITTER_LEAD_SECONDS = 0.06;

/** Gapless playback of streamed linear16 24 kHz mono PCM. */
export class TTSPlayer {
  onPlayStart: (() => void) | null = null;
  onPlayStop: (() => void) | null = null;

  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private nextPlayTime = 0;
  private received = 0;
  private sources: AudioBufferSourceNode[] = [];
  private remainder: Uint8Array | null = null;
  private started = false;

  /** Call from a user gesture (Safari) so the context starts unsuspended. */
  async init() {
    const ctx = this.ensureContext();
    if (ctx.state === "suspended") await ctx.resume();
    return ctx;
  }

  getAnalyser() {
    return this.analyser;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
      // Created eagerly so consumers can grab it right after init(), before
      // the first chunk arrives
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  playChunk(arrayBuffer: ArrayBuffer) {
    const ctx = this.ensureContext();

    // Prepend any leftover byte from the previous chunk
    let bytes: Uint8Array;
    if (this.remainder) {
      bytes = new Uint8Array(this.remainder.length + arrayBuffer.byteLength);
      bytes.set(this.remainder, 0);
      bytes.set(new Uint8Array(arrayBuffer), this.remainder.length);
      this.remainder = null;
    } else {
      bytes = new Uint8Array(arrayBuffer);
    }

    // Int16 requires 2-byte alignment — save any trailing odd byte
    const usable = bytes.length - (bytes.length % 2);
    if (usable === 0) {
      this.remainder = bytes;
      return;
    }
    if (bytes.length % 2 !== 0) {
      this.remainder = bytes.slice(usable);
    }

    const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, usable / 2);
    const audioBuffer = ctx.createBuffer(1, int16.length, SAMPLE_RATE);
    const channel = audioBuffer.getChannelData(0);
    for (let i = 0; i < int16.length; i++) {
      channel[i] = int16[i] / 32768;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.analyser ?? ctx.destination);

    const now = ctx.currentTime;
    const startTime = this.nextPlayTime < now ? now + JITTER_LEAD_SECONDS : this.nextPlayTime;
    source.start(startTime);
    this.nextPlayTime = startTime + audioBuffer.duration;
    this.received += audioBuffer.duration;
    this.sources.push(source);

    if (!this.started) {
      this.started = true;
      this.onPlayStart?.();
    }

    source.onended = () => {
      const idx = this.sources.indexOf(source);
      // Not tracked means stop() already cleared it; a late onended from it
      // must not end a newer utterance that has started since
      if (idx === -1) return;
      this.sources.splice(idx, 1);
      if (this.sources.length === 0 && this.started) {
        this.started = false;
        this.onPlayStop?.();
      }
    };
  }

  /** Seconds of audio remaining in the playback buffer */
  remainingTime() {
    if (!this.ctx) return 0;
    return Math.max(0, this.nextPlayTime - this.ctx.currentTime);
  }

  /** Seconds of audio received so far, played or not */
  receivedTime() {
    return this.received;
  }

  /** Seconds of audio played so far. Audio that was stopped counts as played. */
  playedTime() {
    return this.received - this.remainingTime();
  }

  stop() {
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // already stopped
      }
    }
    this.sources = [];
    this.nextPlayTime = 0;
    this.remainder = null;
    this.started = false;
    this.onPlayStop?.();
  }
}
