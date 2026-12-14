import { bytesEqual, toBytes, type BytesLike } from './bytes';
import { deriveSeeds, type Seeds } from './seeds';
import { buildTree } from './wots';

/** Computes the account root for given seeds (expensive: a full tree build). Pass a worker-backed one in the browser. */
export type BuildRootFn = (seeds: Seeds, epoch: number) => Promise<BytesLike> | BytesLike;

export const defaultBuildRoot: BuildRootFn = (seeds) => buildTree(seeds).root;

/**
 * Epoch discovery on restore (§5.9): derive roots for epoch 0..maxEpoch (inclusive) until one equals
 * `targetRoot` (rootOf(account) on chain). Returns the epoch, or null if this mnemonic does not control
 * that root at any epoch in range.
 */
export async function discoverEpoch(
  M: BytesLike,
  chainId: number | bigint,
  vault: BytesLike,
  targetRoot: BytesLike,
  maxEpoch = 255,
  buildRoot: BuildRootFn = defaultBuildRoot,
  onEpoch?: (epoch: number) => void,
): Promise<number | null> {
  const target = toBytes(targetRoot, 32);
  for (let epoch = 0; epoch <= maxEpoch; epoch++) {
    onEpoch?.(epoch);
    const seeds = deriveSeeds(M, chainId, vault, epoch);
    const r = toBytes(await buildRoot(seeds, epoch), 32);
    if (bytesEqual(r, target)) return epoch;
  }
  return null;
}
