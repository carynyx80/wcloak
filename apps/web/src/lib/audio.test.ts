import { describe, expect, it } from "vitest";
import { AudioEngine } from "./audio";

/** Minimal Web Audio stand-in that tracks connections so leaks are visible. */
function fakeContext() {
  const connected = new Set<object>();
  class Param {
    value = 0;
    setValueAtTime() { return this; }
    setTargetAtTime() { return this; }
    exponentialRampToValueAtTime() { return this; }
  }
  class Node {
    connect(_n: unknown) { connected.add(this); return _n; }
    disconnect() { connected.delete(this); }
  }
  class Src extends Node {
    onended: (() => void) | null = null;
    buffer: unknown = null;
    loop = false;
    frequency = new Param();
    type = "sine";
    start() {}
    stop() { queueMicrotask(() => this.onended?.()); }
  }
  class Gain extends Node { gain = new Param(); }
  class Filter extends Node { frequency = new Param(); Q = new Param(); type = "lowpass"; }
  class Comp extends Node { threshold = new Param(); knee = new Param(); ratio = new Param(); attack = new Param(); release = new Param(); }
  class Conv extends Node { buffer: unknown = null; }
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    state: "running",
    destination: new Node(),
    createGain: () => new Gain(),
    createOscillator: () => new Src(),
    createBufferSource: () => new Src(),
    createBiquadFilter: () => new Filter(),
    createDynamicsCompressor: () => new Comp(),
    createConvolver: () => new Conv(),
    createBuffer: (ch: number, len: number) => ({ getChannelData: () => new Float32Array(len), numberOfChannels: ch }),
    resume: async () => {},
    close: async () => {},
  };
  return { ctx, connected };
}

describe("audio engine", () => {
  it("disconnects every one-shot node after it ends", async () => {
    const { ctx, connected } = fakeContext();
    const e = new AudioEngine(() => ctx as never);
    await e.start(false);
    const baseline = connected.size;
    for (const s of ["draw", "burn", "tick", "verified", "alarm"] as const) e.play(s);
    expect(e.live.size).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 0));
    expect(e.live.size).toBe(0);
    expect(connected.size).toBe(baseline);
  });

  it("plays nothing while muted", async () => {
    const { ctx } = fakeContext();
    const e = new AudioEngine(() => ctx as never);
    await e.start(true);
    e.play("draw");
    expect(e.live.size).toBe(0);
  });

  it("dispose releases the bed and all nodes", async () => {
    const { ctx, connected } = fakeContext();
    const e = new AudioEngine(() => ctx as never);
    await e.start(false);
    await e.dispose();
    await new Promise((r) => setTimeout(r, 0));
    expect(connected.size).toBe(0);
  });
});
