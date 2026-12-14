/**
 * Pure helpers for range scanning and reorg detection. No I/O here so that the
 * reorg logic can be unit-tested without a chain or database.
 */
import type { BlockRef } from "./types.js";

export const MAX_RANGE = 2000;
export const REORG_WINDOW = 64;

/** Next inclusive [from, to] range after `cursor`, or null when caught up. */
export function nextRange(cursor: number, head: number, size: number): { from: number; to: number } | null {
  const from = cursor + 1;
  if (from > head) return null;
  const span = Math.max(1, Math.floor(size));
  return { from, to: Math.min(head, from + span - 1) };
}

/** Halve on RPC error (min 1), grow back by doubling on success (max MAX_RANGE). */
export function adaptRangeSize(size: number, ok: boolean, max = MAX_RANGE): number {
  if (!ok) return Math.max(1, Math.floor(size / 2));
  return Math.min(max, Math.max(1, size * 2));
}

/**
 * Compares stored block hashes against the chain. Returns the lowest block number
 * whose stored hash no longer matches (everything at or above it must be rolled
 * back), or null when the stored view is consistent.
 * `chainHashes` maps block number → current canonical hash (null = block missing).
 */
export function findFirstMismatch(stored: BlockRef[], chainHashes: Map<number, string | null>): number | null {
  let first: number | null = null;
  for (const b of stored) {
    if (!chainHashes.has(b.number)) continue; // not checked this tick
    const h = chainHashes.get(b.number);
    if (h == null || h.toLowerCase() !== b.hash.toLowerCase()) {
      if (first === null || b.number < first) first = b.number;
    }
  }
  return first;
}

/** Blocks whose hashes must be remembered: everything newer than head - window. */
export function inWindow(n: number, head: number, window = REORG_WINDOW): boolean {
  return n > head - window;
}

/** Block refs to store after indexing [.., to]: log blocks + the range end, de-duplicated, window only. */
export function refsToStore(logRefs: BlockRef[], end: BlockRef, head: number, window = REORG_WINDOW): BlockRef[] {
  const m = new Map<number, string>();
  for (const r of [...logRefs, end]) if (inWindow(r.number, head, window)) m.set(r.number, r.hash.toLowerCase());
  return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([number, hash]) => ({ number, hash }));
}
