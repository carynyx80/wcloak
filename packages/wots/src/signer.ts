import { LEAVES } from './constants';
import { toBytes, toHex, type BytesLike, type Hex } from './bytes';
import type { Ledger, LedgerEntry } from './ledger';
import { sign, type Tree } from './wots';

/** Thrown when a leaf already signed a different digest (§5.8/§5.9). */
export class LeafAlreadySignedError extends Error {
  constructor(
    readonly root: Hex,
    readonly leaf: number,
    readonly existingDigest: Hex | null,
    readonly requestedDigest: Hex,
  ) {
    super(
      existingDigest === null
        ? `leaf ${leaf} is retired on this device and must not sign`
        : `leaf ${leaf} already signed a different digest (${existingDigest})`,
    );
    this.name = 'LeafAlreadySignedError';
  }
}

/** Subclass for leaves retired by the restore rule (digest === null in the ledger). */
export class LeafRetiredError extends LeafAlreadySignedError {
  constructor(root: Hex, leaf: number, requestedDigest: Hex) {
    super(root, leaf, null, requestedDigest);
    this.name = 'LeafRetiredError';
  }
}

export class NoFreeLeafError extends Error {
  constructor() {
    super('all 1024 one-time keys of this root are used or retired; rotate to a new root');
    this.name = 'NoFreeLeafError';
  }
}

/** Which leaves the vault has consumed on chain: a set/array of leaf indices or a predicate. */
export type UsedOnChain = Iterable<number> | ((leaf: number) => boolean);

function usedFn(u: UsedOnChain): (leaf: number) => boolean {
  if (typeof u === 'function') return u;
  const s = new Set(u);
  return (l) => s.has(l);
}

/** Margin for the restore rule (§5.9). */
export const RESTORE_RETIRE_MARGIN = 16;

/**
 * Restore rule (§5.9): after restoring from the mnemonic on a device with no ledger, every leaf
 * ≤ highestUsedOnChain + 16 is retired. `highestUsedOnChain` = -1 (or null) when no leaf was used,
 * which retires leaves 0..15 (a signature may have left another device without landing).
 */
export function restoreRetiredLeaves(highestUsedOnChain: number | null): number[] {
  const hi = highestUsedOnChain ?? -1;
  if (!Number.isInteger(hi) || hi < -1 || hi >= LEAVES) throw new RangeError('highestUsedOnChain out of range');
  const last = Math.min(hi + RESTORE_RETIRE_MARGIN, LEAVES - 1);
  const out: number[] = [];
  for (let l = 0; l <= last; l++) out.push(l);
  return out;
}

/** Highest used leaf from an on-chain used set (-1 if none). */
export function highestUsed(used: Iterable<number>): number {
  let hi = -1;
  for (const l of used) if (l > hi) hi = l;
  return hi;
}

export interface SignerOptions {
  tree: Pick<Tree, 'root' | 'nodes' | 'pubSeed'>;
  skSeed: BytesLike;
  ledger: Ledger;
  now?: () => number;
}

export interface Signer {
  readonly root: Hex;
  /**
   * One-time signing with ledger discipline (§5.9): a different digest on a used leaf throws
   * LeafAlreadySignedError (LeafRetiredError for retired leaves); the same digest returns the identical
   * signature; otherwise the ledger entry is written durably BEFORE the signature is returned.
   */
  signLeaf(leaf: number, m: BytesLike): Promise<Uint8Array>;
  /** Lowest leaf unused on chain AND absent from the ledger. Throws NoFreeLeafError. */
  nextLeaf(usedOnChain: UsedOnChain): Promise<number>;
  /** Record the tx hash a signature went out in (for the "signed, not confirmed" tray). */
  markBroadcast(leaf: number, txHash: Hex): Promise<void>;
  /** Ledger entries with a digest whose leaf is not (yet) used on chain: the "signed, not confirmed" tray. */
  unconfirmed(usedOnChain: UsedOnChain): Promise<LedgerEntry[]>;
  /** Applies the restore rule; returns the retired leaves. Caller should then prompt the user to rotate. */
  retireAfterRestore(highestUsedOnChain: number | null): Promise<number[]>;
  /** Count of ledger entries (signed + retired) — for the usage meter together with on-chain usage. */
  entries(): Promise<LedgerEntry[]>;
}

export function createSigner({ tree, skSeed, ledger, now = Date.now }: SignerOptions): Signer {
  const root = toHex(toBytes(tree.root, 32));
  const sk = toBytes(skSeed, 32).slice();
  // serialise signLeaf calls inside this signer (the ledger also claims atomically)
  let lock: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = lock.then(fn, fn);
    lock = p.catch(() => undefined);
    return p;
  };

  return {
    root,
    signLeaf(leaf, m) {
      return serial(async () => {
        if (!Number.isInteger(leaf) || leaf < 0 || leaf >= LEAVES) throw new RangeError('leaf out of range 0..1023');
        const digest = toHex(toBytes(m, 32));
        const { status, entry } = await ledger.claim({ root, leaf, digest, signedAt: now() });
        if (status === 'retired') throw new LeafRetiredError(root, leaf, digest);
        if (status === 'conflict') throw new LeafAlreadySignedError(root, leaf, entry.digest, digest);
        // 'new' (entry now durable) or 'same' (deterministic → identical signature)
        return sign(tree, sk, leaf, digest);
      });
    },
    async nextLeaf(usedOnChain) {
      const used = usedFn(usedOnChain);
      const inLedger = new Set((await ledger.list(root)).map((e) => e.leaf));
      for (let l = 0; l < LEAVES; l++) if (!used(l) && !inLedger.has(l)) return l;
      throw new NoFreeLeafError();
    },
    markBroadcast(leaf, txHash) {
      return ledger.setTxHash(root, leaf, txHash);
    },
    async unconfirmed(usedOnChain) {
      const used = usedFn(usedOnChain);
      return (await ledger.list(root)).filter((e) => e.digest !== null && !used(e.leaf));
    },
    async retireAfterRestore(highestUsedOnChain) {
      const leaves = restoreRetiredLeaves(highestUsedOnChain);
      await ledger.retire(root, leaves, now());
      return leaves;
    },
    entries() {
      return ledger.list(root);
    },
  };
}
