"use client";

import { deriveKey, deriveSeeds, open, seal, toBytes, toHex, treeFromNodes, type Hex, type Seeds, type Tree } from "@qcloak/wots";

/**
 * Device key storage. The master secret M and the 2,047 tree nodes are each
 * sealed with AES-256-GCM under a key from scrypt(password, salt, N = 2¹⁷).
 */
export type KeyRecord = {
  id: string;
  account: string;
  chainId: number;
  vault: string;
  epoch: number;
  salt: Hex;
  m: { iv: Hex; ct: Hex };
  nodes: { iv: Hex; ct: Hex };
  pubSeed: Hex;
  root: Hex;
  createdAt: number;
};

export type OutboxEntry = {
  id: string; // root:leaf
  root: Hex;
  leaf: number;
  fn: "withdraw" | "rotateRoot" | "cancelExit";
  args: string; // JSON with bigints as strings
  txHash?: Hex;
  createdAt: number;
};

const DB = "qc-vault";
const KEYS = "keys";
const OUTBOX = "outbox";

function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains(KEYS)) d.createObjectStore(KEYS, { keyPath: "id" });
      if (!d.objectStoreNames.contains(OUTBOX)) d.createObjectStore(OUTBOX, { keyPath: "id" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => res(r ? (r.result as T) : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export function keyId(chainId: number, vault: string, account: string) {
  return `${chainId}:${vault.toLowerCase()}:${account.toLowerCase()}`;
}

export const keystore = {
  get: (id: string) => tx<KeyRecord>(KEYS, "readonly", (s) => s.get(id)),
  put: (rec: KeyRecord) => tx(KEYS, "readwrite", (s) => void s.put(rec)),
  remove: (id: string) => tx(KEYS, "readwrite", (s) => void s.delete(id)),
};

export const outbox = {
  put: (e: OutboxEntry) => tx(OUTBOX, "readwrite", (s) => void s.put(e)),
  get: (id: string) => tx<OutboxEntry>(OUTBOX, "readonly", (s) => s.get(id)),
  all: async () => ((await tx<OutboxEntry[]>(OUTBOX, "readonly", (s) => s.getAll())) ?? []) as OutboxEntry[],
};

export function jsonArgs(args: readonly unknown[]): string {
  return JSON.stringify(args, (_, v) => (typeof v === "bigint" ? { $big: v.toString() } : v));
}
export function parseArgs(s: string): unknown[] {
  return JSON.parse(s, (_, v) => (v && typeof v === "object" && "$big" in v ? BigInt(v.$big) : v));
}

export async function sealKey(opts: {
  password: string;
  M: Uint8Array;
  tree: Tree;
  account: string;
  chainId: number;
  vault: string;
  epoch: number;
  onProgress?: (f: number) => void;
}): Promise<KeyRecord> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await deriveKey(opts.password, salt, undefined, opts.onProgress);
  return {
    id: keyId(opts.chainId, opts.vault, opts.account),
    account: opts.account,
    chainId: opts.chainId,
    vault: opts.vault,
    epoch: opts.epoch,
    salt: toHex(salt),
    m: await seal(key, opts.M),
    nodes: await seal(key, opts.tree.nodes),
    pubSeed: toHex(opts.tree.pubSeed),
    root: toHex(opts.tree.root),
    createdAt: Date.now(),
  };
}

export type Unlocked = { M: Uint8Array; seeds: Seeds; tree: Tree; epoch: number; record: KeyRecord };

export async function unlockKey(rec: KeyRecord, password: string, onProgress?: (f: number) => void): Promise<Unlocked> {
  const key = await deriveKey(password, rec.salt, undefined, onProgress);
  const M = await open(key, rec.m);
  const nodes = await open(key, rec.nodes);
  const tree = treeFromNodes(rec.pubSeed, nodes);
  if (toHex(tree.root) !== rec.root.toLowerCase()) throw new Error("stored tree does not match its root");
  const seeds = deriveSeeds(M, rec.chainId, toBytes(rec.vault as Hex, 20), rec.epoch);
  if (toHex(seeds.pubSeed) !== rec.pubSeed.toLowerCase()) throw new Error("stored key does not match its seeds");
  return { M, seeds, tree, epoch: rec.epoch, record: rec };
}
