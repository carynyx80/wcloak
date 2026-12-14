/** Pure fee and rate-limit policy for the relay. */

export interface Fees {
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
}

/**
 * Initial EIP-1559 fees: priority = min(estimate, cap); maxFee = min(2·baseFee + priority, cap).
 * Returns null when the base fee alone is above the cap (the tx could not be included).
 */
export function initialFees(baseFee: bigint, priorityEstimate: bigint, cap: bigint): Fees | null {
  if (baseFee > cap) return null;
  const prio = priorityEstimate < cap ? priorityEstimate : cap;
  let max = 2n * baseFee + prio;
  if (max > cap) max = cap;
  return { maxFeePerGas: max, maxPriorityFeePerGas: prio < max ? prio : max };
}

/** Replacement fees: +12.5% (+1 wei) on both fields, clamped to the cap; null if no increase is possible. */
export function bumpFees(prev: Fees, cap: bigint): Fees | null {
  const up = (x: bigint) => x + x / 8n + 1n;
  let max = up(prev.maxFeePerGas);
  if (max > cap) max = cap;
  let prio = up(prev.maxPriorityFeePerGas);
  if (prio > max) prio = max;
  // Nodes require both fields to rise by >= 10% for a replacement to be accepted.
  const enough = (n: bigint, o: bigint) => n * 10n >= o * 11n;
  if (!enough(max, prev.maxFeePerGas) || !enough(prio, prev.maxPriorityFeePerGas)) return null;
  return { maxFeePerGas: max, maxPriorityFeePerGas: prio };
}

export interface Limits {
  perAccountPerHour: number;
  globalPerHour: number;
}

export type LimitDecision = { ok: true } | { ok: false; scope: "global" | "account"; retryAt: number };

/**
 * Sliding one-hour window. `globalSends` / `accountSends` are send timestamps (ms).
 */
export function checkLimits(globalSends: number[], accountSends: number[], now: number, limits: Limits): LimitDecision {
  const hour = 3_600_000;
  const g = globalSends.filter((t) => t > now - hour).sort((a, b) => a - b);
  if (g.length >= limits.globalPerHour) return { ok: false, scope: "global", retryAt: g[g.length - limits.globalPerHour]! + hour };
  const a = accountSends.filter((t) => t > now - hour).sort((x, y) => x - y);
  if (a.length >= limits.perAccountPerHour) return { ok: false, scope: "account", retryAt: a[a.length - limits.perAccountPerHour]! + hour };
  return { ok: true };
}

/** Local nonce tracking that never goes below the chain's pending nonce. */
export class NonceManager {
  private local: number | null = null;
  constructor(private readonly pending: () => Promise<number>) {}
  async next(): Promise<number> {
    const chain = await this.pending();
    const n = this.local === null || chain > this.local ? chain : this.local;
    this.local = n;
    return n;
  }
  /** Call after a broadcast was accepted. */
  commit(n: number): void {
    this.local = n + 1;
  }
  /** Call after "nonce too low"/"already known" style errors. */
  reset(): void {
    this.local = null;
  }
}
