import type { ChainSource, ContractSource, IndexedEvent } from "../src/core/types.js";

const ADDR: Record<ContractSource, string> = {
  vault: "0x00000000000000000000000000000000000000b1",
  router: "0x00000000000000000000000000000000000000b2",
  keys: "0x00000000000000000000000000000000000000b3",
  credits: "0x00000000000000000000000000000000000000c1",
  tipjar: "0x00000000000000000000000000000000000000c2",
};

type Spec = Omit<IndexedEvent, "blockNumber" | "blockHash" | "logIndex" | "address" | "txHash" | "source"> & {
  source?: IndexedEvent["source"];
  txHash?: string;
};

/** Deterministic in-memory chain with controllable reorgs. */
export class FakeChain implements ChainSource {
  hashes: string[] = [];
  logs = new Map<number, IndexedEvent[]>();
  failAbove = Infinity; // getLogs throws for ranges wider than this
  calls = { getLogs: 0 };
  private fork = 0;

  constructor(height: number) {
    for (let i = 0; i <= height; i++) this.hashes.push(this.h(i));
  }
  private h(n: number) {
    return "0x" + n.toString(16).padStart(8, "0") + this.fork.toString(16).padStart(56, "0");
  }
  get head() {
    return this.hashes.length - 1;
  }
  mine(n = 1) {
    for (let i = 0; i < n; i++) this.hashes.push(this.h(this.hashes.length));
  }
  /** Adds events to block `n` (in order). */
  emit(n: number, specs: Spec[]) {
    const list = this.logs.get(n) ?? [];
    for (const s of specs) {
      const logIndex = list.length;
      list.push({
        ...s,
        source: s.source ?? "vault",
        address: ADDR[s.source ?? "vault"],
        txHash: s.txHash ?? "0x" + (this.fork.toString(16).padStart(4, "0") + n.toString(16).padStart(8, "0") + logIndex.toString(16).padStart(4, "0")).padStart(64, "0"),
        blockNumber: n,
        blockHash: this.hashes[n]!,
        logIndex,
      });
    }
    this.logs.set(n, list);
  }
  /** Replace every block >= n with new hashes (and drop their logs). New height = newHead. */
  reorg(n: number, newHead: number) {
    this.fork++;
    this.hashes = this.hashes.slice(0, n);
    for (const k of [...this.logs.keys()]) if (k >= n) this.logs.delete(k);
    while (this.hashes.length <= newHead) this.hashes.push(this.h(this.hashes.length));
  }
  async getBlockNumber() {
    return this.head;
  }
  async getBlockHash(n: number) {
    return this.hashes[n] ?? null;
  }
  async getLogs(from: number, to: number, sources?: readonly ContractSource[]) {
    this.calls.getLogs++;
    if (to - from + 1 > this.failAbove) throw new Error("query returned more than 10000 results");
    const out: IndexedEvent[] = [];
    for (let i = from; i <= to; i++) out.push(...(this.logs.get(i) ?? []).filter((e) => !sources || sources.includes(e.source)).map((e) => ({ ...e, blockHash: this.hashes[i]! })));
    return out;
  }
}
