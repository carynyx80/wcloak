import { beforeAll, describe, expect, it } from 'vitest';
import {
  authPath,
  buildTree,
  cancelDigest,
  CANCEL_TAG,
  ctxBytes,
  deriveSeeds,
  digits,
  getNode,
  rotateDigest,
  ROTATE_TAG,
  sign,
  toHex,
  verify,
  withdrawDigest,
  WITHDRAW_TAG,
  checksum,
  H,
  type Tree,
  type Seeds,
} from '../src/index';
import { loadKat } from './kat-files';

const wots = loadKat('wots.json');
const proof = loadKat('proof-vectors.json');
const dig = loadKat('digests.json');

describe('kat/wots.json', () => {
  it('has 12 cases and sane params', () => {
    expect(wots.cases).toHaveLength(12);
    expect(wots.params.sigBytes).toBe(2500);
    expect(wots.keccakEmpty).toBe(toHex(H(new Uint8Array(0))));
  });

  it('sanity digits', () => {
    for (const s of wots.sanity) {
      expect(digits(s.digest)).toEqual(s.digits);
      expect(checksum(s.digest)).toBe(s.checksum);
    }
  });

  for (const c of wots.cases) {
    describe(`M${c.masterIndex} chain ${c.chainId} epoch ${c.epoch}`, () => {
      let seeds: Seeds;
      let tree: Tree;
      beforeAll(() => {
        seeds = deriveSeeds(c.M, c.chainId, c.vault, c.epoch);
        tree = buildTree(seeds);
      });

      it('seeds, ctx, roots', () => {
        expect(toHex(ctxBytes(c.chainId, c.vault, c.epoch))).toBe(c.ctx);
        expect(toHex(seeds.skSeed)).toBe(c.skSeed);
        expect(toHex(seeds.pubSeed)).toBe(c.pubSeed);
        expect(toHex(tree.merkleRoot)).toBe(c.merkleRoot);
        expect(toHex(tree.root)).toBe(c.root);
        expect(tree.nodes.length).toBe(2047 * 32);
      });

      it('leaves: pkLeaf, auth paths, signatures, digits', () => {
        for (const lv of c.leaves) {
          expect(toHex(getNode(tree, 0, lv.leaf))).toBe(lv.pkLeaf);
          expect(authPath(tree, lv.leaf).map(toHex)).toEqual(lv.authPath);
          for (const s of lv.sigs) {
            expect(digits(s.digest)).toEqual(s.digits);
            const sig = sign(tree, seeds.skSeed, lv.leaf, s.digest);
            expect(toHex(sig)).toBe(s.sig);
            expect(verify(s.digest, c.root, lv.leaf, s.sig)).toBe(true);
          }
        }
      });
    });
  }
});

describe('kat/proof-vectors.json', () => {
  it('has exactly 28 rows: 14 valid + 14 corrupted', () => {
    expect(proof.vectors).toHaveLength(28);
    expect(proof.vectors.filter((v: any) => v.expected).length).toBe(14);
    expect(proof.vectors.map((v: any) => v.no)).toEqual(Array.from({ length: 28 }, (_, i) => i + 1));
  });
  for (const v of proof.vectors) {
    it(`#${v.no} ${v.corruption} -> ${v.expected}`, () => {
      expect(verify(v.digest, v.root, v.leaf, v.sig)).toBe(v.expected);
    });
  }
});

describe('kat/digests.json', () => {
  it('tags', () => {
    expect(WITHDRAW_TAG).toBe(dig.tags.WITHDRAW_TAG);
    expect(ROTATE_TAG).toBe(dig.tags.ROTATE_TAG);
    expect(CANCEL_TAG).toBe(dig.tags.CANCEL_TAG);
  });
  it('withdraw', () => {
    expect(dig.withdraw.length).toBeGreaterThan(0);
    for (const r of dig.withdraw) {
      expect(withdrawDigest({ ...r, amount: BigInt(r.amount) })).toBe(r.digest);
    }
  });
  it('rotate', () => {
    for (const r of dig.rotate) expect(rotateDigest(r)).toBe(r.digest);
  });
  it('cancel', () => {
    for (const r of dig.cancel) expect(cancelDigest({ ...r, exitNonce: BigInt(r.exitNonce) })).toBe(r.digest);
  });
});
