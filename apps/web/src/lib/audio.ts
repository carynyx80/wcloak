/**
 * Synthesised sound. No audio files: every sound is built from oscillators,
 * noise buffers and filters, routed through one master gain and a short
 * generated reverb. The context is created only after a user gesture.
 */

export type SoundName = "draw" | "burn" | "tick" | "verified" | "alarm";

type Ctx = BaseAudioContext & {
  resume?: () => Promise<void>;
  suspend?: () => Promise<void>;
  close?: () => Promise<void>;
  state?: string;
};

const MASTER_LEVEL = 0.25; // ≈ −12 dBFS peak budget
const BED_LEVEL = 0.02; // ≈ −34 dB

function dbSafe(n: number) {
  return Math.max(0.0001, n);
}

export class AudioEngine {
  ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private wet: GainNode | null = null;
  private dry: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private bedNodes: AudioNode[] = [];
  private graph: AudioNode[] = [];
  private bedSources: AudioScheduledSourceNode[] = [];
  private lastTick = 0;
  private muted = false;
  /** Live one-shot nodes; each is disconnected when its source ends. */
  readonly live = new Set<AudioNode>();

  constructor(private factory: () => Ctx = () => new AudioContext({ latencyHint: "interactive" })) {}

  get started() {
    return this.ctx !== null;
  }

  /** Must be called from a user gesture. Safe to call repeatedly. */
  async start(muted: boolean) {
    this.muted = muted;
    if (!this.ctx) {
      const ctx = this.factory();
      this.ctx = ctx;
      const master = ctx.createGain();
      master.gain.value = muted ? 0 : MASTER_LEVEL;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 6;
      comp.ratio.value = 8;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      master.connect(comp);
      comp.connect(ctx.destination);
      const dry = ctx.createGain();
      dry.gain.value = 0.85;
      dry.connect(master);
      const wet = ctx.createGain();
      wet.gain.value = 0.22;
      const verb = ctx.createConvolver();
      verb.buffer = this.impulse(1.2);
      wet.connect(verb);
      verb.connect(master);
      this.graph = [master, comp, dry, wet, verb];
      this.master = master;
      this.dry = dry;
      this.wet = wet;
      this.noise = this.pinkNoise(2);
      this.startBed();
    }
    if (this.ctx.state === "suspended" && this.ctx.resume) await this.ctx.resume();
    this.setMuted(muted);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(muted ? 0 : MASTER_LEVEL, this.ctx.currentTime, 0.08);
  }

  /** Called on visibilitychange: silence while hidden, restore after. */
  setHidden(hidden: boolean) {
    if (!this.ctx || !this.master) return;
    const target = hidden || this.muted ? 0 : MASTER_LEVEL;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
  }

  play(name: SoundName) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case "draw":
        return this.draw();
      case "burn":
        return this.burn();
      case "tick":
        return this.tick();
      case "verified":
        return this.verified();
      case "alarm":
        return this.alarm();
    }
  }

  async dispose() {
    for (const s of this.bedSources) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.bedNodes.forEach((n) => n.disconnect());
    this.bedNodes = [];
    this.bedSources = [];
    this.live.forEach((n) => n.disconnect());
    this.live.clear();
    this.graph.forEach((n) => n.disconnect());
    this.graph = [];
    if (this.ctx?.close) await this.ctx.close();
    this.ctx = null;
    this.master = null;
  }

  // ---------------------------------------------------------------- building blocks

  private impulse(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  private pinkNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    // Paul Kellet's economy pink filter
    let b0 = 0,
      b1 = 0,
      b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
    }
    return buf;
  }

  /** Track nodes of a one-shot and disconnect them all when `src` ends. */
  private track(src: AudioScheduledSourceNode, nodes: AudioNode[]) {
    const all = [src, ...nodes];
    all.forEach((n) => this.live.add(n));
    src.onended = () => {
      all.forEach((n) => {
        n.disconnect();
        this.live.delete(n);
      });
    };
  }

  private out(reverb = true): AudioNode[] {
    return reverb ? [this.dry!, this.wet!] : [this.dry!];
  }

  private envGain(peak: number, attack: number, decay: number, at: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.setTargetAtTime(dbSafe(peak), at, attack / 3);
    g.gain.setTargetAtTime(0.0001, at + attack, decay / 4);
    return g;
  }

  private startBed() {
    const ctx = this.ctx!;
    const bed = ctx.createGain();
    bed.gain.value = BED_LEVEL;
    bed.connect(this.dry!);
    const o1 = ctx.createOscillator();
    o1.frequency.value = 49;
    const o2 = ctx.createOscillator();
    o2.frequency.value = 49.3;
    const og = ctx.createGain();
    og.gain.value = 0.5;
    o1.connect(og);
    o2.connect(og);
    og.connect(bed);
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    n.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 600;
    lp.Q.value = 0.4;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 300; // 600 ± 300 → 300 to 900 Hz
    lfo.connect(lfoAmt);
    lfoAmt.connect(lp.frequency);
    const ng = ctx.createGain();
    ng.gain.value = 1.4;
    n.connect(lp);
    lp.connect(ng);
    ng.connect(bed);
    [o1, o2, n, lfo].forEach((s) => s.start());
    this.bedSources = [o1, o2, n, lfo];
    this.bedNodes = [bed, og, lp, lfoAmt, ng, o1, o2, n, lfo];
  }

  // ---------------------------------------------------------------- sounds

  private draw() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(400, t);
    bp.frequency.exponentialRampToValueAtTime(3000, t + 0.7);
    const g = this.envGain(0.9, 0.18, 0.55, t);
    src.connect(bp);
    bp.connect(g);
    this.out().forEach((o) => g.connect(o));
    src.start(t);
    src.stop(t + 0.95);
    this.track(src, [bp, g]);

    const sub = ctx.createOscillator();
    sub.frequency.value = 98;
    const sg = this.envGain(0.35, 0.35, 0.6, t);
    sub.connect(sg);
    this.out().forEach((o) => sg.connect(o));
    sub.start(t);
    sub.stop(t + 1.1);
    this.track(sub, [sg]);
  }

  private burn() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 2000;
    const g = this.envGain(0.7, 0.004, 0.03, t);
    src.connect(hp);
    hp.connect(g);
    this.out().forEach((o) => g.connect(o));
    src.start(t);
    src.stop(t + 0.06);
    this.track(src, [hp, g]);

    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(660, t);
    o.frequency.exponentialRampToValueAtTime(330, t + 0.16);
    const og = this.envGain(0.45, 0.005, 0.16, t);
    o.connect(og);
    this.out().forEach((x) => og.connect(x));
    o.start(t);
    o.stop(t + 0.32);
    this.track(o, [og]);
  }

  private tick() {
    const ctx = this.ctx!;
    const now = performance.now();
    if (now - this.lastTick < 1000 / 30) return;
    this.lastTick = now;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = 2400 * (0.95 + Math.random() * 0.1);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.setTargetAtTime(0.0001, t + 0.001, 0.0015);
    o.connect(g);
    g.connect(this.dry!);
    o.start(t);
    o.stop(t + 0.006);
    this.track(o, [g]);
  }

  private verified() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const notes: [number, number][] = [
      [659.25, 0],
      [987.77, 0.14],
    ];
    for (const [f, d] of notes) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = this.envGain(0.32, 0.03, 0.9, t + d);
      o.connect(g);
      this.out().forEach((x) => g.connect(x));
      o.start(t + d);
      o.stop(t + d + 1.3);
      this.track(o, [g]);
    }
  }

  private alarm() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    for (const d of [0, 0.32]) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(70, t + d);
      o.frequency.exponentialRampToValueAtTime(48, t + d + 0.25);
      const g = this.envGain(0.9, 0.01, 0.25, t + d);
      o.connect(g);
      this.out(false).forEach((x) => g.connect(x));
      o.start(t + d);
      o.stop(t + d + 0.4);
      this.track(o, [g]);
    }
  }
}

let engine: AudioEngine | null = null;

export function getEngine(): AudioEngine {
  if (!engine) engine = new AudioEngine();
  return engine;
}
