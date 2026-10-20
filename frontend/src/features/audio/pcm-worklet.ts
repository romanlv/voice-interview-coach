// Runs on the audio rendering thread. Downsamples mic input from the context's
// native rate to 16 kHz linear16 and posts fixed-size chunks to the main thread.
// The context runs at native rate because Firefox refuses to connect a mic
// stream to a context with a different sample rate.

// The DOM lib has no AudioWorkletGlobalScope types
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessorBase): void;
declare class AudioWorkletProcessorBase {
  readonly port: MessagePort;
}
declare const AudioWorkletProcessor: typeof AudioWorkletProcessorBase;

const TARGET_RATE = 16000;
// 80 ms per message: small enough to keep turn latency low, large enough to
// avoid flooding the websocket with tiny frames
const CHUNK_SAMPLES = 1280;

class PcmDownsampler extends AudioWorkletProcessor {
  private readonly ratio = sampleRate / TARGET_RATE;
  private out = new Int16Array(CHUNK_SAMPLES);
  private outLen = 0;
  // Box-filter decimation: average every input sample that falls into an
  // output slot. Cheap low-pass that handles non-integer ratios (44.1k).
  private acc = 0;
  private accCount = 0;
  private pos = 0;
  private stopped = false;

  constructor() {
    super();
    this.port.addEventListener("message", () => {
      this.stopped = true;
    });
    this.port.start();
  }

  process(inputs: Float32Array[][]): boolean {
    if (this.stopped) return false;
    const channel = inputs[0]?.[0];
    if (!channel) return true;

    for (let i = 0; i < channel.length; i++) {
      this.acc += channel[i];
      this.accCount++;
      this.pos += 1;
      if (this.pos >= this.ratio) {
        this.pos -= this.ratio;
        this.push(this.acc / this.accCount);
        this.acc = 0;
        this.accCount = 0;
      }
    }
    return true;
  }

  private push(sample: number) {
    const s = Math.max(-1, Math.min(1, sample));
    this.out[this.outLen++] = s < 0 ? s * 0x8000 : s * 0x7fff;
    if (this.outLen === CHUNK_SAMPLES) {
      const buffer = this.out.buffer;
      this.port.postMessage(buffer, [buffer]);
      this.out = new Int16Array(CHUNK_SAMPLES);
      this.outLen = 0;
    }
  }
}

registerProcessor("pcm-downsampler", PcmDownsampler);
