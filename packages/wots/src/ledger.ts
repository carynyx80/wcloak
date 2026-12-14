import type { Hex } from './bytes';

/**
 * Signing ledger entry (§5.9): ledger(rootHex, leaf) → digestHex, signedAt, txHash?.
 * `digest === null` marks a leaf retired locally (restore rule): it may never sign anything.
 */
export interface LedgerEntry {
  root: Hex;
  leaf: number;
  digest: Hex | null;
  signedAt: number;
  txHash?: Hex;
}

export type ClaimStatus = 'new' | 'same' | 'conflict' | 'retired';

export interface Ledger {
  /**
   * Atomically: if no entry exists for (root, leaf), write `entry` durably and return 'new';
   * if one exists with the same digest return 'same'; with a different digest 'conflict';
   * if the leaf is retired 'retired'. Returns the stored entry in every case.
   */
  claim(entry: LedgerEntry): Promise<{ status: ClaimStatus; entry: LedgerEntry }>;
  get(root: Hex, leaf: number): Promise<LedgerEntry | undefined>;
  list(root: Hex): Promise<LedgerEntry[]>;
  /** Marks leaves retired; existing entries (signed or retired) are left untouched. */
  retire(root: Hex, leaves: number[], at: number): Promise<void>;
  /** Records the tx hash a signature was broadcast in. No-op if the entry doesn't exist. */
  setTxHash(root: Hex, leaf: number, txHash: Hex): Promise<void>;
}

const norm = (h: string): Hex => h.toLowerCase() as Hex;

function decide(existing: LedgerEntry | undefined, entry: LedgerEntry): ClaimStatus {
  if (!existing) return 'new';
  if (existing.digest === null) return 'retired';
  return existing.digest === entry.digest ? 'same' : 'conflict';
}

/** In-memory ledger (tests, Node tools). */
export class MemoryLedger implements Ledger {
  private m = new Map<string, LedgerEntry>();
  private k(root: Hex, leaf: number) {
    return `${norm(root)}:${leaf}`;
  }
  async claim(entry: LedgerEntry) {
    const e = { ...entry, root: norm(entry.root), digest: entry.digest && norm(entry.digest) };
    const key = this.k(e.root, e.leaf);
    const existing = this.m.get(key);
    const status = decide(existing, e);
    if (status === 'new') this.m.set(key, e);
    return { status, entry: { ...(existing ?? e) } };
  }
  async get(root: Hex, leaf: number) {
    const e = this.m.get(this.k(root, leaf));
    return e && { ...e };
  }
  async list(root: Hex) {
    const r = norm(root);
    return [...this.m.values()].filter((e) => e.root === r).sort((a, b) => a.leaf - b.leaf).map((e) => ({ ...e }));
  }
  async retire(root: Hex, leaves: number[], at: number) {
    for (const leaf of leaves) {
      const key = this.k(root, leaf);
      if (!this.m.has(key)) this.m.set(key, { root: norm(root), leaf, digest: null, signedAt: at });
    }
  }
  async setTxHash(root: Hex, leaf: number, txHash: Hex) {
    const e = this.m.get(this.k(root, leaf));
    if (e) e.txHash = norm(txHash);
  }
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error ?? new Error('transaction aborted'));
  });
}

/**
 * IndexedDB ledger. Object store `ledger` keyed by [root, leaf]. claim() runs get+put inside one
 * readwrite transaction (IndexedDB serialises overlapping readwrite transactions, also across tabs)
 * and resolves only after the transaction commits — i.e. the entry is written before the signature
 * is released.
 */
export class IndexedDBLedger implements Ledger {
  static readonly STORE = 'ledger';
  private dbp: Promise<IDBDatabase>;

  constructor(
    readonly dbName = 'qcloak-ledger',
    factory: IDBFactory = globalThis.indexedDB,
  ) {
    if (!factory) throw new Error('IndexedDB is not available');
    this.dbp = new Promise((res, rej) => {
      const r = factory.open(dbName, 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains(IndexedDBLedger.STORE)) {
          const s = db.createObjectStore(IndexedDBLedger.STORE, { keyPath: ['root', 'leaf'] });
          s.createIndex('root', 'root', { unique: false });
        }
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }

  private async store(mode: IDBTransactionMode) {
    const db = await this.dbp;
    const tx = db.transaction(IndexedDBLedger.STORE, mode, { durability: 'strict' } as IDBTransactionOptions);
    return { tx, s: tx.objectStore(IndexedDBLedger.STORE) };
  }

  async claim(entry: LedgerEntry) {
    const e: LedgerEntry = { ...entry, root: norm(entry.root), digest: entry.digest && norm(entry.digest) };
    if (e.txHash === undefined) delete e.txHash;
    const { tx, s } = await this.store('readwrite');
    const done = txDone(tx);
    const existing = (await req(s.get([e.root, e.leaf]))) as LedgerEntry | undefined;
    const status = decide(existing, e);
    if (status === 'new') s.put(e);
    await done;
    return { status, entry: existing ?? e };
  }

  async get(root: Hex, leaf: number) {
    const { s } = await this.store('readonly');
    return ((await req(s.get([norm(root), leaf]))) as LedgerEntry | undefined) ?? undefined;
  }

  async list(root: Hex) {
    const { s } = await this.store('readonly');
    const all = (await req(s.index('root').getAll(norm(root)))) as LedgerEntry[];
    return all.sort((a, b) => a.leaf - b.leaf);
  }

  async retire(root: Hex, leaves: number[], at: number) {
    const r = norm(root);
    const { tx, s } = await this.store('readwrite');
    const done = txDone(tx);
    for (const leaf of leaves) {
      const existing = await req(s.get([r, leaf]));
      if (!existing) s.put({ root: r, leaf, digest: null, signedAt: at } satisfies LedgerEntry);
    }
    await done;
  }

  async setTxHash(root: Hex, leaf: number, txHash: Hex) {
    const { tx, s } = await this.store('readwrite');
    const done = txDone(tx);
    const existing = (await req(s.get([norm(root), leaf]))) as LedgerEntry | undefined;
    if (existing) s.put({ ...existing, txHash: norm(txHash) });
    await done;
  }

  async close() {
    (await this.dbp).close();
  }
}
