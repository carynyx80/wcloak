/** A decoded log, normalised: addresses/hashes lower-case, integers as decimal strings or numbers. */
export interface IndexedEvent {
  blockNumber: number;
  blockHash: string;
  txHash: string;
  logIndex: number;
  /** Emitting contract (lower-case). */
  address: string;
  /** "vault" | "router" | "keys" | "credits" | "tipjar" */
  source: ContractSource;
  name: string;
  args: Record<string, string | number | boolean>;
}

export type ContractSource = "vault" | "router" | "keys" | "credits" | "tipjar";

/** Contracts added after the indexer was already running; each keeps its own cursor and is backfilled up to the main cursor. */
export const LATE_SOURCES = ["credits", "tipjar"] as const;
export type LateSource = (typeof LATE_SOURCES)[number];

export interface BlockRef {
  number: number;
  hash: string;
}

/** Read-only view of the chain the indexer needs. */
export interface ChainSource {
  getBlockNumber(): Promise<number>;
  /** null when the block does not exist (e.g. above a shortened head after a reorg). */
  getBlockHash(n: number): Promise<string | null>;
  /** `sources` restricts the query to those contracts (default: all configured). */
  getLogs(fromBlock: number, toBlock: number, sources?: readonly ContractSource[]): Promise<IndexedEvent[]>;
}

/** Orders events canonically. */
export function compareEvents(a: IndexedEvent, b: IndexedEvent): number {
  return a.blockNumber - b.blockNumber || a.logIndex - b.logIndex;
}
