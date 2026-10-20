const buffers = new WeakMap<AnalyserNode, Uint8Array<ArrayBuffer>>();
// Only the speech band counts, so the scale stays the same whether the
// analyser sits on a 16k, 24k or 48k context
const SPEECH_BAND_HZ = 8000;

/** Mean spectral magnitude of `analyser`'s speech band, scaled to roughly 0..1. */
export function readVolume(analyser: AnalyserNode | null): number {
  if (!analyser) return 0;
  let data = buffers.get(analyser);
  if (!data) {
    data = new Uint8Array(analyser.frequencyBinCount);
    buffers.set(analyser, data);
  }
  analyser.getByteFrequencyData(data);
  const nyquist = analyser.context.sampleRate / 2;
  const bins = Math.max(
    1,
    Math.min(data.length, Math.round((data.length * SPEECH_BAND_HZ) / nyquist)),
  );
  let sum = 0;
  for (let i = 0; i < bins; i++) sum += data[i];
  // 48 ≈ typical mean for normal speech, so conversation fills the range
  return Math.min(1, sum / bins / 48);
}
