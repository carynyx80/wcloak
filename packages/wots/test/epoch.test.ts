import { describe, expect, it } from 'vitest';
import { buildTree, deriveSeeds, discoverEpoch, toHex } from '../src/index';
import { loadKat } from './kat-files';

const wots = loadKat('wots.json');
const c1 = wots.cases.find((c: any) => c.masterIndex === 0 && c.chainId === 4663 && c.epoch === 1);

describe('discoverEpoch', () => {
  it('finds the KAT epoch-1 root with real tree builds (maxEpoch = 2)', async () => {
    const seen: number[] = [];
    const e = await discoverEpoch(c1.M, 4663, c1.vault, c1.root, 2, undefined, (ep) => seen.push(ep));
    expect(e).toBe(1);
    expect(seen).toEqual([0, 1]);
  });
  it('returns null when no epoch in range matches (maxEpoch = 0)', async () => {
    expect(await discoverEpoch(c1.M, 4663, c1.vault, c1.root, 0)).toBeNull();
  });
  it('custom buildRoot (e.g. worker-backed) is called with the derived seeds', async () => {
    const roots = new Map<number, string>();
    const target = toHex(new Uint8Array(32).fill(5));
    const e = await discoverEpoch(c1.M, 46630, c1.vault, target, 7, async (seeds, epoch) => {
      expect(toHex(seeds.pubSeed)).toBe(toHex(deriveSeeds(c1.M, 46630, c1.vault, epoch).pubSeed));
      roots.set(epoch, 'x');
      return epoch === 6 ? target : new Uint8Array(32);
    });
    expect(e).toBe(6);
    expect([...roots.keys()]).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(buildTree).toBeTypeOf('function');
  });
});
