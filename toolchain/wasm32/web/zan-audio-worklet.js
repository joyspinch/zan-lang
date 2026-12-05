// zan-audio-worklet.js — AudioWorklet side of the Zan wasm32 WebAudio output ("/dev/zan-audio").
//
// The worker (zan-gui-worker.js, zan-audio section) owns a SharedArrayBuffer PCM ring that the
// Zan program fills through the WASI device (packages/Zan.Desktop/src/System/Media/AudioEngine/
// AudioDevice.Wasm.zan). This processor drains it on the audio rendering thread; nothing goes
// through the page's main thread, so a busy page cannot starve the audio.
//
// Ring layout: Int32 header (64 bytes), then interleaved float32 frames.
//   [0] write frame counter   [1] read frame counter   [2] capacity frames (power of two)
//   [3] channels              [4] running (1/0)        [5] flush requested (1/0)
//   [6] underrun count        [7] sample rate          [8] flush target (read counter)
// Counters are free-running int32; slot = counter & (capacity - 1), so wrap-around is exact.

export const ZAN_AUDIO_RING_HEADER = 64;
export const ZAN_AUDIO_RING_SLOTS = 16;

// Pulls up to `frames` frames into planar `outputs` (one Float32Array per output channel) and
// zero-fills the rest. Returns the number of frames taken from the ring. Shared by the
// processor below and the headless test (tests/wasm32/audio_webaudio_smoke.mjs).
export function zanAudioPull(ring, data, outputs, frames) {
  if (Atomics.load(ring, 5) === 1) {
    Atomics.store(ring, 1, Atomics.load(ring, 8));
    Atomics.store(ring, 5, 0);
  }
  const mask = ring[2] - 1;
  const ch = ring[3];
  let n = 0;
  if (Atomics.load(ring, 4) === 1 && ch > 0) {
    const w = Atomics.load(ring, 0);
    const r = Atomics.load(ring, 1);
    const avail = (w - r) | 0;
    n = Math.max(0, Math.min(avail, frames));
    for (let i = 0; i < n; i++) {
      const base = ((r + i) & mask) * ch;
      for (let c = 0; c < outputs.length; c++) outputs[c][i] = data[base + (c < ch ? c : ch - 1)];
    }
    Atomics.store(ring, 1, (r + n) | 0);
    if (n < frames) Atomics.add(ring, 6, 1);
  }
  for (let c = 0; c < outputs.length; c++) outputs[c].fill(0, n, frames);
  return n;
}

if (typeof registerProcessor === 'function' && typeof AudioWorkletProcessor === 'function') {
  class ZanAudioProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const sab = options.processorOptions.ring;
      this.ring = new Int32Array(sab, 0, ZAN_AUDIO_RING_SLOTS);
      this.data = new Float32Array(sab, ZAN_AUDIO_RING_HEADER);
    }
    process(inputs, outputs) {
      const out = outputs[0];
      if (out && out.length) zanAudioPull(this.ring, this.data, out, out[0].length);
      return true;
    }
  }
  registerProcessor('zan-audio', ZanAudioProcessor);
}
