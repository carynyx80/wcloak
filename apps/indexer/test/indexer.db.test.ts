import { describe, expect, it } from "vitest";
import { asc, sql } from "drizzle-orm";
import { accounts, exits, keysUsed, transfers, events, routerEvents, keyAnnouncements, type Db } from "@qcloak/db";
import { memoryDb } from "@qcloak/db/testing";
import { Indexer } from "../src/indexer.js";
import { createLogger } from "../src/log.js";
import { Store } from "../src/store.js";
import { FakeChain } from "./fake-chain.js";

const log = createLogger("test", true);
const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";
const R1 = "0x" + "11".repeat(32);
const R2 = "0x" + "22".repeat(32);
const R3 = "0x" + "33".repeat(32);
const TOKEN = "0x0000000000000000000000000000000000000000";

async function freshDb(): Promise<Db> {
  return (await memoryDb()).db;
}

async function snapshot(db: Db) {
  return {
    events: await db.select().from(events).orderBy(asc(events.blockNumber), asc(events.logIndex)),
    accounts: await db.select().from(accounts).orderBy(asc(accounts.address)),
    keysUsed: await db.select().from(keysUsed).orderBy(asc(keysUsed.block), asc(keysUsed.logIndex)),
    exits: await db.select().from(exits).orderBy(asc(exits.account), asc(exits.nonce)),
    transfers: await db.select().from(transfers).orderBy(asc(transfers.block), asc(transfers.logIndex)),
    routerEvents: await db.select().from(routerEvents),
    keyAnnouncements: await db.select().from(keyAnnouncements),
  };
}

function seed(chain: FakeChain) {
  chain.emit(3, [{ source: "router", name: "VerifierSet", args: { scheme: 2, impl: "0x00000000000000000000000000000000000000c2" } }]);
  chain.emit(10, [{ name: "RootSet", args: { account: A, root: R1 } }]);
  chain.emit(11, [{ name: "Deposited", args: { account: A, token: TOKEN, amount: "1000000000000000000" } }]);
  chain.emit(12, [{ source: "keys", name: "RootAnnounced", args: { account: A, root: R1 } }]);
  chain.emit(20, [
    { name: "KeyUsed", args: { root: R1, leaf: 0, action: 1 } },
    { name: "Withdrawn", args: { account: A, token: TOKEN, to: B, amount: "1", leaf: 0 } },
  ]);
  chain.emit(30, [{ name: "ExitRequested", args: { account: A, nonce: "1", to: B, unlockAt: "1000", expiresAt: "2000" } }]);
  chain.emit(31, [{ name: "RootSet", args: { account: B, root: R3 } }]);
}

const make = (chain: FakeChain, db: Db, start = 0) =>
  new Indexer(chain, new Store(db), { startBlock: start, maxRange: 2000, reorgWindow: 64 }, log);

describe("indexer against a fake chain + pglite", () => {
  it("indexes, derives account state and is idempotent", async () => {
    const chain = new FakeChain(100);
    seed(chain);
    const db = await freshDb();
    const ix = make(chain, db);
    const r = await ix.syncToHead();
    expect(r.cursor).toBe(100);
    const s = await snapshot(db);
    expect(s.events).toHaveLength(8);
    const a = s.accounts.find((x) => x.address === A)!;
    expect(a).toMatchObject({ root: R1, closed: false, usedCount: 1 });
    expect(s.exits).toHaveLength(1);
    expect(s.exits[0]).toMatchObject({ account: A, nonce: 1, state: "pending" });
    expect(s.transfers.map((t) => t.kind)).toEqual(["deposit", "withdraw"]);
    expect(s.routerEvents).toHaveLength(1);
    expect(s.keyAnnouncements).toHaveLength(1);

    // replaying the same range is a no-op
    const store = new Store(db);
    await store.applyRange(await chain.getLogs(0, 100), [], 100);
    expect(await snapshot(db)).toEqual(s);
  });

  it("rolls back and replays on a reorg, matching a fresh index of the new chain", async () => {
    const chain = new FakeChain(100);
    seed(chain);
    const db = await freshDb();
    const ix = make(chain, db);
    await ix.syncToHead();

    // fork at block 60: nothing to undo yet (no events >= 60) but hashes in window change
    chain.mine(5); // head 105
    chain.emit(103, [
      { name: "KeyUsed", args: { root: R1, leaf: 5, action: 4 } },
      { name: "ExitCancelled", args: { account: A, nonce: "1", leaf: 5, wasPending: true }, txHash: "0x" + "ab".repeat(32) },
    ]);
    await ix.tick();
    let s = await snapshot(db);
    expect(s.exits[0]!.state).toBe("cancelled");
    expect(s.accounts.find((x) => x.address === A)!.usedCount).toBe(2);

    // reorg from 102: the cancel is re-included later, in block 107, and a rotation appears at 106
    chain.reorg(102, 110);
    chain.emit(106, [
      { name: "KeyUsed", args: { root: R1, leaf: 6, action: 2 } },
      { name: "KeyUsed", args: { root: R2, leaf: 0, action: 3 } },
      { name: "RootRotated", args: { account: A, oldRoot: R1, newRoot: R2 } },
      { name: "RootRetired", args: { account: A, root: R1 } },
      { name: "ExitCancelled", args: { account: A, nonce: "1", leaf: 6, wasPending: true } },
    ]);
    const t = await ix.tick();
    expect(t.rolledBackFrom).not.toBeNull();
    expect(t.rolledBackFrom!).toBeLessThanOrEqual(103);
    expect(ix.reorgs).toBe(1);
    s = await snapshot(db);
    const a = s.accounts.find((x) => x.address === A)!;
    expect(a.root).toBe(R2);
    expect(a.usedCount).toBe(1);
    expect(s.exits[0]).toMatchObject({ state: "cancelled", cancelLeaf: 6 });
    expect(s.events.some((e) => e.txHash === "0x" + "ab".repeat(32))).toBe(false);

    // a fresh indexer over the post-reorg chain produces the identical database
    const db2 = await freshDb();
    await make(chain, db2).syncToHead();
    expect(await snapshot(db2)).toEqual(s);

    // and a full reindex (reset + sync) does too
    const store = new Store(db);
    await store.reset(0);
    expect((await snapshot(db)).events).toHaveLength(0);
    await make(chain, db).syncToHead();
    expect(await snapshot(db)).toEqual(s);
  });

  it("reorg that removes an account's only events deletes the account row", async () => {
    const chain = new FakeChain(80);
    chain.emit(70, [{ name: "RootSet", args: { account: B, root: R3 } }]);
    const db = await freshDb();
    const ix = make(chain, db);
    await ix.syncToHead();
    expect((await snapshot(db)).accounts).toHaveLength(1);
    chain.reorg(65, 85);
    await ix.tick();
    const s = await snapshot(db);
    expect(s.accounts).toHaveLength(0);
    expect(s.events).toHaveLength(0);
    const n = await db.execute(sql`SELECT block FROM cursor`);
    expect(Number((n as unknown as { rows: { block: string }[] }).rows[0]!.block)).toBe(85);
  });

  it("shrinks the range on RPC errors and still reaches head", async () => {
    const chain = new FakeChain(5000);
    seed(chain);
    chain.failAbove = 300;
    const db = await freshDb();
    const ix = make(chain, db);
    const r = await ix.syncToHead();
    expect(r.cursor).toBe(5000);
    expect(ix.rangeSize).toBeLessThanOrEqual(500);
    // 5000 blocks at <=250 per call plus a bounded number of failed attempts
    expect(chain.calls.getLogs).toBeLessThan(40);
    expect((await snapshot(db)).events).toHaveLength(8);
  });

  it("respects START_BLOCK", async () => {
    const chain = new FakeChain(100);
    seed(chain);
    const db = await freshDb();
    await make(chain, db, 25).syncToHead();
    const s = await snapshot(db);
    expect(s.events.every((e) => e.blockNumber >= 25)).toBe(true);
    expect(s.events).toHaveLength(2);
  });
});
