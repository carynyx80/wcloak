import { describe, expect, it } from 'vitest';
import { keccakP, sha3_256 } from '@noble/hashes/sha3';
import { keccakF1600 } from '../src/keccakf';
import { permute, ShortHasher } from '../src/hash';
import {
  adrs,
  adrsToBigInt,
  buildTree,
  checksum,
  digits,
  H,
  pkLeaf,
  getNode,
  sign,
  toHex,
  verify,
  treeFromNodes,
  type Tree,
} from '../src/index';
import { keccak_256 } from '@noble/hashes/sha3';

const PATTERN = new Uint8Array([0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef]);

describe('§5.5 sanity vectors', () => {
  it('0x00…00', () => {
    const d = digits(new Uint8Array(32));
    expect(d.slice(0, 64)).toEqual(new Array(64).fill(0));
    expect(checksum(new Uint8Array(32))).toBe(960);
    expect(d.slice(64)).toEqual([3, 12, 0]);
  });
  it('0xff…ff', () => {
    const m = new Uint8Array(32).fill(0xff);
    const d = digits(m);
    expect(d.slice(0, 64)).toEqual(new Array(64).fill(15));
    expect(checksum(m)).toBe(0);
    expect(d.slice(64)).toEqual([0, 0, 0]);
  });
  it('0x0123…ef pattern', () => {
    const d = digits(PATTERN);
    expect(d.slice(0, 64)).toEqual([...Array(4)].flatMap(() => [...Array(16).keys()]));
    expect(checksum(PATTERN)).toBe(480);
    expect(d.slice(64)).toEqual([1, 14, 0]);
    expect(d).toHaveLength(67);
  });
});

describe('hash', () => {
  it('keccak256("") is Keccak, not SHA3-256', () => {
    expect(toHex(H(new Uint8Array(0)))).toBe('0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
    expect(toHex(sha3_256(new Uint8Array(0)))).toBe('0xa7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a');
  });
  it('unrolled keccakF1600 == noble keccakP on random states; hot path uses it', () => {
    for (let t = 0; t < 200; t++) {
      const a = new Uint32Array(50);
      globalThis.crypto.getRandomValues(a);
      const b = a.slice();
      keccakP(a, 24);
      keccakF1600(b);
      expect(Array.from(b)).toEqual(Array.from(a));
    }
    expect(permute).toBe(keccakF1600);
  });
  it('ShortHasher matches keccak_256 for every single-block length', () => {
    const h = new ShortHasher();
    for (let len = 0; len < 136; len++) {
      const inp = new Uint8Array(len);
      globalThis.crypto.getRandomValues(inp);
      const out = new Uint8Array(32);
      h.hash(inp, len, out, 0);
      expect(toHex(out)).toBe(toHex(keccak_256(inp)));
    }
  });
  it('ShortHasher.chain matches the spec definition', () => {
    const h = new ShortHasher();
    const prefix = new Uint8Array(64);
    globalThis.crypto.getRandomValues(prefix);
    prefix.fill(0, 32, 64);
    prefix[39] = 7; // leaf
    prefix[43] = 3; // chain
    const x0 = new Uint8Array(32).fill(9);
    for (const [from, count] of [[0, 15], [3, 5], [14, 1], [0, 0]]) {
      const x = x0.slice();
      h.chain(prefix, x, from, count);
      let y: Uint8Array = x0.slice();
      for (let s = from; s < from + count; s++) {
        const a = adrs({ type: 0, leaf: 7, chain: 3, step: s });
        y = keccak_256(new Uint8Array([...prefix.subarray(0, 32), ...a, ...y]));
      }
      expect(toHex(x)).toBe(toHex(y));
    }
  });
});

describe('ADRS', () => {
  it('layout and uint256 form', () => {
    const f = { type: 2, leaf: 0x11223344, chain: 5, step: 6, height: 7, index: 8 };
    const a = adrs(f);
    expect(toHex(a)).toBe('0x00000002112233440000000500000006000000070000000800000000' + '00000000');
    expect(BigInt(toHex(a))).toBe(adrsToBigInt(f));
    expect(adrsToBigInt({ type: 3 })).toBe(3n << 224n);
    expect(() => adrs({ type: 2 ** 32 })).toThrow();
  });
});

describe('sign / verify', () => {
  const seeds = { skSeed: H(new TextEncoder().encode('vitest sk')), pubSeed: H(new TextEncoder().encode('vitest pub')) };
  let tree: Tree;
  it('builds a tree with progress', () => {
    const calls: number[] = [];
    tree = buildTree(seeds, (done, total) => {
      expect(total).toBe(1024);
      calls.push(done);
    });
    expect(calls.at(-1)).toBe(1024);
    expect(calls.length).toBeGreaterThan(100);
    expect(toHex(getNode(tree, 0, 77))).toBe(toHex(pkLeaf(seeds, 77)));
    const t2 = treeFromNodes(tree.pubSeed, tree.nodes);
    expect(toHex(t2.root)).toBe(toHex(tree.root));
  });
  it('round trip and one-bit-flip rejection', () => {
    const m = H(new TextEncoder().encode('message'));
    for (const leaf of [0, 1, 2, 511, 512, 1000, 1023]) {
      const sig = sign(tree, seeds.skSeed, leaf, m);
      expect(sig.length).toBe(2500);
      expect(verify(m, tree.root, leaf, sig)).toBe(true);
      expect(verify(m, tree.root, (leaf + 1) % 1024, sig)).toBe(false);
    }
    const sig = sign(tree, seeds.skSeed, 300, m);
    for (const pos of [0, 3, 4, 35, 36, 36 + 32 * 10 + 17, 2179, 2180, 2499]) {
      for (const bit of [0, 7]) {
        const bad = sig.slice();
        bad[pos] ^= 1 << bit;
        expect(verify(m, tree.root, 300, bad)).toBe(false);
      }
    }
    const m2 = m.slice();
    m2[31] ^= 1;
    expect(verify(m2, tree.root, 300, sig)).toBe(false);
  });
  it('malformed input returns false, never throws', () => {
    const m = new Uint8Array(32);
    const sig = sign(tree, seeds.skSeed, 5, m);
    expect(verify(m, tree.root, 5, sig.subarray(0, 2499))).toBe(false);
    expect(verify(m, tree.root, 5, new Uint8Array(2501))).toBe(false);
    expect(verify(m, tree.root, 1024, sig)).toBe(false);
    expect(verify(m, tree.root, -1, sig)).toBe(false);
    expect(verify(m, tree.root, 1.5, sig)).toBe(false);
    expect(verify('0xzz', tree.root, 5, sig)).toBe(false);
    expect(verify(m, new Uint8Array(31), 5, sig)).toBe(false);
    expect(() => sign(tree, seeds.skSeed, 1024, m)).toThrow();
  });
});
