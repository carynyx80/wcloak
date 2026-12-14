import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildTree,
  createSigner,
  H,
  IndexedDBLedger,
  LeafAlreadySignedError,
  LeafRetiredError,
  MemoryLedger,
  NoFreeLeafError,
  restoreRetiredLeaves,
  highestUsed,
  sign,
  toHex,
  verify,
  type Ledger,
  type Tree,
} from '../src/index';

const enc = new TextEncoder();
const seeds = { skSeed: H(enc.encode('ledger sk')), pubSeed: H(enc.encode('ledger pub')) };
let tree: Tree;
beforeAll(() => {
  tree = buildTree(seeds);
});

const m1 = H(enc.encode('digest one'));
const m2 = H(enc.encode('digest two'));

const ledgers: [string, () => Ledger][] = [
  ['MemoryLedger', () => new MemoryLedger()],
  ['IndexedDBLedger', () => new IndexedDBLedger(`test-${Math.random()}`, new IDBFactory())],
];

for (const [name, make] of ledgers) {
  describe(name, () => {
    it('same digest → identical signature; different digest → LeafAlreadySignedError', async () => {
      const ledger = make();
      const s = createSigner({ tree, skSeed: seeds.skSeed, ledger });
      expect(s.root).toBe(toHex(tree.root));
      const a = await s.signLeaf(3, m1);
      expect(verify(m1, tree.root, 3, a)).toBe(true);
      expect(toHex(a)).toBe(toHex(sign(tree, seeds.skSeed, 3, m1)));
      const b = await s.signLeaf(3, toHex(m1));
      expect(toHex(b)).toBe(toHex(a));
      await expect(s.signLeaf(3, m2)).rejects.toBeInstanceOf(LeafAlreadySignedError);
      const e = await ledger.get(toHex(tree.root), 3);
      expect(e?.digest).toBe(toHex(m1));
      expect(typeof e?.signedAt).toBe('number');
    });

    it('entry is written before the signature is returned', async () => {
      const ledger = make();
      const s = createSigner({ tree, skSeed: seeds.skSeed, ledger });
      const p = s.signLeaf(9, m1);
      await p;
      expect((await ledger.list(toHex(tree.root))).map((e) => e.leaf)).toEqual([9]);
      // a second signer over the same ledger (e.g. another tab) also refuses
      const s2 = createSigner({ tree, skSeed: seeds.skSeed, ledger });
      await expect(s2.signLeaf(9, m2)).rejects.toThrow(LeafAlreadySignedError);
    });

    it('concurrent different digests on one leaf: exactly one succeeds', async () => {
      const ledger = make();
      const s = createSigner({ tree, skSeed: seeds.skSeed, ledger });
      const s2 = createSigner({ tree, skSeed: seeds.skSeed, ledger });
      const r = await Promise.allSettled([s.signLeaf(20, m1), s2.signLeaf(20, m2), s.signLeaf(20, m2)]);
      expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    });

    it('nextLeaf = lowest unused on chain and absent from ledger; unconfirmed tray; tx hash', async () => {
      const ledger = make();
      const s = createSigner({ tree, skSeed: seeds.skSeed, ledger });
      expect(await s.nextLeaf([])).toBe(0);
      expect(await s.nextLeaf([0, 1, 3])).toBe(2);
      await s.signLeaf(2, m1);
      expect(await s.nextLeaf([0, 1, 3])).toBe(4);
      expect(await s.nextLeaf((l) => l < 10)).toBe(10);
      await s.markBroadcast(2, '0xABCDEF');
      const un = await s.unconfirmed([0, 1, 3]);
      expect(un.map((e) => [e.leaf, e.txHash])).toEqual([[2, '0xabcdef']]);
      expect(await s.unconfirmed([2])).toEqual([]);
      await expect(s.nextLeaf(() => true)).rejects.toBeInstanceOf(NoFreeLeafError);
    });

    it('restore rule retires leaves ≤ highestUsedOnChain + 16 and refuses to sign them', async () => {
      const ledger = make();
      const s = createSigner({ tree, skSeed: seeds.skSeed, ledger });
      await s.signLeaf(5, m1); // pre-existing entry is not overwritten
      const retired = await s.retireAfterRestore(highestUsed([0, 4, 7]));
      expect(retired).toEqual(Array.from({ length: 24 }, (_, i) => i));
      await expect(s.signLeaf(23, m1)).rejects.toBeInstanceOf(LeafRetiredError);
      await expect(s.signLeaf(23, m1)).rejects.toBeInstanceOf(LeafAlreadySignedError);
      expect(toHex(await s.signLeaf(5, m1))).toBe(toHex(sign(tree, seeds.skSeed, 5, m1)));
      expect(await s.nextLeaf([0, 4, 7])).toBe(24);
      expect((await s.entries()).length).toBe(24);
      expect((await s.unconfirmed([])).map((e) => e.leaf)).toEqual([5]);
    });
  });
}

describe('restoreRetiredLeaves', () => {
  it('edge cases', () => {
    expect(restoreRetiredLeaves(null)).toEqual(Array.from({ length: 16 }, (_, i) => i));
    expect(restoreRetiredLeaves(-1)).toHaveLength(16);
    expect(restoreRetiredLeaves(0)).toHaveLength(17);
    expect(restoreRetiredLeaves(1020)).toHaveLength(1024);
    expect(() => restoreRetiredLeaves(1024)).toThrow();
    expect(highestUsed([])).toBe(-1);
  });
});

describe('IndexedDBLedger persistence', () => {
  it('survives reopening the database', async () => {
    const f = new IDBFactory();
    const a = new IndexedDBLedger('persist', f);
    const root = toHex(tree.root);
    expect((await a.claim({ root, leaf: 1, digest: toHex(m1), signedAt: 1 })).status).toBe('new');
    await a.close();
    const b = new IndexedDBLedger('persist', f);
    expect((await b.claim({ root, leaf: 1, digest: toHex(m2), signedAt: 2 })).status).toBe('conflict');
    expect((await b.claim({ root, leaf: 1, digest: toHex(m1), signedAt: 2 })).status).toBe('same');
  });
});
