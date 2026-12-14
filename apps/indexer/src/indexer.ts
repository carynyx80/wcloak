import { adaptRangeSize, findFirstMismatch, MAX_RANGE, nextRange, REORG_WINDOW, refsToStore } from "./core/ranges.js";
import type { BlockRef, ChainSource } from "./core/types.js";
import type { Logger } from "./log.js";
import type { Store } from "./store.js";

export interface IndexerOptions {
  startBlock: number;
  maxRange?: number;
  reorgWindow?: number;
  /** Stop a tick after this many ranges so health/status stay responsive during backfill. */
  maxRangesPerTick?: number;
}

export interface TickResult {
  head: number;
  cursor: number;
  rolledBackFrom: number | null;
  ranges: number;
}

export class Indexer {
  private size: number;
  private okStreak = 0;
  private readonly maxRange: number;
  private readonly window: number;
  private readonly maxRangesPerTick: number;
  head: number | null = null;
  cursor: number | null = null;
  lastError: string | null = null;
  lastTickAt: number | null = null;
  reorgs = 0;

  constructor(
    private readonly chain: ChainSource,
    private readonly store: Store,
    private readonly opts: IndexerOptions,
    private readonly log: Logger,
  ) {
    this.maxRange = opts.maxRange ?? MAX_RANGE;
    this.size = this.maxRange;
    this.window = opts.reorgWindow ?? REORG_WINDOW;
    this.maxRangesPerTick = opts.maxRangesPerTick ?? 50;
  }

  get rangeSize(): number {
    return this.size;
  }

  /** One polling iteration: reorg check, then scan forward towards head. */
  async tick(): Promise<TickResult> {
    const head = await this.chain.getBlockNumber();
    this.head = head;
    let cur = (await this.store.getCursor()) ?? this.opts.startBlock - 1;
    if (cur < this.opts.startBlock - 1) cur = this.opts.startBlock - 1;

    const rolledBackFrom = await this.checkReorg();
    if (rolledBackFrom !== null) cur = rolledBackFrom - 1;

    let ranges = 0;
    while (ranges < this.maxRangesPerTick) {
      const r = nextRange(cur, head, this.size);
      if (!r) break;
      let logs;
      try {
        logs = await this.chain.getLogs(r.from, r.to);
      } catch (err) {
        if (this.size === 1) throw err;
        this.size = adaptRangeSize(this.size, false, this.maxRange);
        this.okStreak = 0;
        this.log.warn("getLogs failed; shrinking range", { from: r.from, to: r.to, size: this.size, error: errMsg(err) });
        continue;
      }
      const endHash = await this.chain.getBlockHash(r.to);
      if (endHash == null) throw new Error(`block ${r.to} not found while indexing`);
      const logRefs: BlockRef[] = logs.map((l) => ({ number: l.blockNumber, hash: l.blockHash }));
      const refs = refsToStore(logRefs, { number: r.to, hash: endHash }, head, this.window);
      await this.store.applyRange(logs, refs, r.to);
      cur = r.to;
      ranges++;
      // grow back only after a run of successes so a provider limit isn't hit every other call
      if (++this.okStreak >= 5 && this.size < this.maxRange) {
        this.size = adaptRangeSize(this.size, true, this.maxRange);
        this.okStreak = 0;
      }
    }
    await this.store.pruneBlocks(head - this.window);
    this.cursor = cur;
    this.lastTickAt = Date.now();
    this.lastError = null;
    return { head, cursor: cur, rolledBackFrom, ranges };
  }

  /** Compares the provisional window with the chain; rolls back on mismatch. */
  async checkReorg(): Promise<number | null> {
    const stored = await this.store.getStoredBlocks();
    if (stored.length === 0) return null;
    const hashes = new Map<number, string | null>();
    await Promise.all(
      stored.map(async (b) => {
        hashes.set(b.number, await this.chain.getBlockHash(b.number));
      }),
    );
    const bad = findFirstMismatch(stored, hashes);
    if (bad === null) return null;
    if (bad === stored[0]!.number) {
      this.log.warn("reorg reaches the oldest remembered block; deeper divergence cannot be ruled out", { block: bad });
    }
    const res = await this.store.rollback(bad);
    this.reorgs++;
    this.log.warn("reorg detected; rolled back", { fromBlock: bad, accountsRefolded: res.accounts });
    return bad;
  }

  /** Scan until caught up with the head observed at call time (used by reindex). */
  async syncToHead(): Promise<TickResult> {
    let last: TickResult;
    do {
      last = await this.tick();
    } while (last.cursor < last.head);
    return last;
  }
}

export function errMsg(err: unknown): string {
  if (err instanceof Error) return err.message.split("\n")[0]!.slice(0, 300);
  return String(err).slice(0, 300);
}
