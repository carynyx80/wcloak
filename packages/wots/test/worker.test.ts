import { describe, expect, it } from 'vitest';
import { buildTreeInWorker, deriveSeeds, toHex, type WorkerResponse } from '../src/index';
import { loadKat } from './kat-files';

const c = loadKat('wots.json').cases[5];

/** Minimal in-process stand-in for a Worker running src/worker.ts (tests only). */
async function fakeWorker() {
  const listeners = new Set<(ev: MessageEvent) => void>();
  const scope: any = {
    onmessage: null,
    postMessage: (msg: WorkerResponse) => queueMicrotask(() => listeners.forEach((l) => l({ data: msg } as MessageEvent))),
  };
  (globalThis as any).self = scope;
  await import('../src/worker');
  delete (globalThis as any).self;
  return {
    postMessage: (msg: unknown) => setTimeout(() => scope.onmessage({ data: msg })),
    addEventListener: (_: 'message', fn: (ev: MessageEvent) => void) => listeners.add(fn),
    removeEventListener: (_: 'message', fn: (ev: MessageEvent) => void) => listeners.delete(fn),
  };
}

describe('worker entry + buildTreeInWorker', () => {
  it('builds from M/chainId/vault/epoch with progress and matches the KAT', async () => {
    const w = await fakeWorker();
    const progress: number[] = [];
    const t = await buildTreeInWorker(w, { M: c.M, chainId: c.chainId, vault: c.vault, epoch: c.epoch }, (d, total) => {
      expect(total).toBe(1024);
      progress.push(d);
    });
    expect(toHex(t.root)).toBe(c.root);
    expect(toHex(t.merkleRoot)).toBe(c.merkleRoot);
    expect(t.nodes.length).toBe(2047 * 32);
    expect(progress.at(-1)).toBe(1024);
    expect(progress.length).toBe(128);
    const t2 = await buildTreeInWorker(w, deriveSeeds(c.M, c.chainId, c.vault, c.epoch));
    expect(toHex(t2.root)).toBe(c.root);
  }, 60_000);
});
