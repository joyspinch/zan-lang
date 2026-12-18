// zan-audio-page.js — page side of the Zan wasm32 WebAudio output ("/dev/zan-audio").
//
// The worker posts { t: 'audio', op: 'open' | 'start' | 'stop' | 'close', ring, sampleRate,
// channels }. On 'open' this creates an AudioContext at the program's sample rate and an
// AudioWorkletNode (zan-audio-worklet.js) that reads the worker's SharedArrayBuffer ring
// directly. Browsers keep a new AudioContext suspended until a user gesture, so the context is
// resumed on 'start' and on the first pointer/key/touch event.
// ZanGuiHost (zan-gui-page.js) routes 'audio' messages here; other hosts can do the same.

export class ZanAudioOutput {
  constructor(opts = {}) {
    this.Ctor = opts.AudioContext || globalThis.AudioContext || globalThis.webkitAudioContext || null;
    this.workletUrl = opts.workletUrl || new URL('./zan-audio-worklet.js', import.meta.url);
    this.gestureTarget = opts.gestureTarget || (typeof window !== 'undefined' ? window : null);
    this.log = opts.log || (() => {});
    this.ctx = null;
    this.node = null;
    this.opening = null;
    this.armed = false;
  }

  handle(msg) {
    if (msg.op === 'open') this.opening = this.open(msg).catch((e) => this.log('stderr', 'zan-audio: ' + e));
    else if (msg.op === 'start') this.whenOpen(() => this.resume());
    else if (msg.op === 'close') this.whenOpen(() => this.close());
    // 'stop' needs nothing here: the worklet sees running=0 and plays silence.
  }

  whenOpen(fn) {
    if (this.opening) this.opening.then(fn); else fn();
  }

  async open(msg) {
    this.close();
    if (!this.Ctor) { this.log('stderr', 'zan-audio: WebAudio is not available'); return; }
    let ctx;
    try { ctx = new this.Ctor({ sampleRate: msg.sampleRate, latencyHint: 'interactive' }); }
    catch (e) { ctx = new this.Ctor({ latencyHint: 'interactive' }); }
    if (ctx.sampleRate !== msg.sampleRate) {
      this.log('stderr', 'zan-audio: context runs at ' + ctx.sampleRate + ' Hz, program renders ' + msg.sampleRate + ' Hz');
    }
    await ctx.audioWorklet.addModule(this.workletUrl);
    const node = new AudioWorkletNode(ctx, 'zan-audio', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [msg.channels],
      processorOptions: { ring: msg.ring },
    });
    node.connect(ctx.destination);
    this.ctx = ctx;
    this.node = node;
    this.armGesture();
  }

  resume() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  armGesture() {
    if (this.armed || !this.gestureTarget) return;
    this.armed = true;
    const kick = () => {
      this.resume();
      if (this.ctx && this.ctx.state === 'running') {
        for (const t of ['pointerdown', 'keydown', 'touchend']) this.gestureTarget.removeEventListener(t, kick, true);
        this.armed = false;
      }
    };
    for (const t of ['pointerdown', 'keydown', 'touchend']) this.gestureTarget.addEventListener(t, kick, true);
  }

  close() {
    if (this.node) { try { this.node.disconnect(); } catch (e) { /* already gone */ } this.node = null; }
    if (this.ctx) { this.ctx.close().catch(() => {}); this.ctx = null; }
  }
}
