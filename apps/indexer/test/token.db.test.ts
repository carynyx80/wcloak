import { describe, expect, it } from "vitest";
import { asc } from "drizzle-orm";
import { buybacks, creditsPurchases, cursor, entitlements, extendEntitlement, tips, type Db } from "@qcloak/db";
import { memoryDb } from "@qcloak/db/testing";
import { Indexer, type IndexerOptions } from "../src/indexer.js";
import { createLogger } from "../src/log.js";
import { lateCursorName, Store } from "../src/store.js";
import { FakeChain } from "./fake-chain.js";

const log = createLogger("test", true);
const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";
const CREDITS = "0x00000000000000000000000000000000000000c1";
const TIPJAR = "0x00000000000000000000000000000000000000c2";
const late = (start = 0): NonNullable<IndexerOptions["late"]> => [
  { source: "credits", cursorName: lateCursorName("credits", CREDITS), startBlock: start },
  { source: "tipjar", cursorName: lateCursorName("tipjar", TIPJAR), startBlock: start },
];
const make = (chain: FakeChain, db: Db, opts: Partial<IndexerOptions> = {}) =>
  new Indexer(chain, new Store(db), { startBlock: 0, maxRange: 2000, reorgWindow: 64, late: late(), ...opts }, log);

/** Emits a purchase computed with the contract rule from the simulated on-chain paidUntil. */
function buy(chain: FakeChain, state: Map<string, number>, block: number, nowSec: number, beneficiary: string, product: number, units: number) {
  const k = `${beneficiary}:${product}`;
  const { validFrom, validUntil } = extendEntitlement(nowSec, state.get(k) ?? 0, units);
  state.set(k, validUntil);
  chain.emit(block, [
    {
      source: "credits",
      name: "CreditsPurchased",
      args: { buyer: A, beneficiary, product, units, amount: String(units * 10 ** 18), validFrom: String(validFrom), validUntil: String(validUntil) },
    },
  ]);
}

async function snap(db: Db) {
  return {
    purchases: await db.select().from(creditsPurchases).orderBy(asc(creditsPurchases.block), asc(creditsPurchases.logIndex)),
    ents: await db.select().from(entitlements).orderBy(asc(entitlements.account), asc(entitlements.product)),
    tips: await db.select().from(tips),
    buybacks: await db.select().from(buybacks),
  };
}

describe("credits + tip jar indexing", () => {
  it("indexes purchases, derives entitlements matching QcloakCredits.paidUntil, and is idempotent", async () => {
    const chain = new FakeChain(100);
    const paid = new Map<string, number>();
    buy(chain, paid, 10, 1_000_000, B, 1, 1);
    buy(chain, paid, 20, 1_000_100, B, 1, 2); // stacks on the active entitlement
    buy(chain, paid, 30, 1_000_200, B, 2, 1);
    buy(chain, paid, 40, 1_000_300, A, 3, 1); // gift from A to A
    chain.emit(50, [{ source: "credits", name: "PriceSet", args: { product: 1, pricePerUnit: "5" } }]);
    chain.emit(60, [
      { source: "tipjar", name: "Tipped", args: { from: A, forAccount: B, amount: "100" } },
      { source: "tipjar", name: "BuybackBurned", args: { ethIn: "100", tokenOut: "999", minOut: "900" } },
    ]);
    const { db } = await memoryDb();
    await make(chain, db).syncToHead();
    const s = await snap(db);
    expect(s.purchases).toHaveLength(4);
    expect(s.ents).toEqual([
      { account: A, product: 3, paidUntil: paid.get(`${A}:3`), updatedBlock: 40 },
      { account: B, product: 1, paidUntil: paid.get(`${B}:1`), updatedBlock: 20 },
      { account: B, product: 2, paidUntil: paid.get(`${B}:2`), updatedBlock: 30 },
    ]);
    expect(paid.get(`${B}:1`)).toBe(1_000_000 + 3 * 30 * 86400);
    expect(s.tips).toMatchObject([{ sender: A, forAccount: B, amount: "100" }]);
    expect(s.buybacks).toMatchObject([{ ethIn: "100", tokenOut: "999", minOut: "900" }]);

    await new Store(db).applyRange(await chain.getLogs(0, 100), [], 100);
    expect(await snap(db)).toEqual(s);
  });

  it("recomputes entitlements on a reorg", async () => {
    const chain = new FakeChain(100);
    const paid = new Map<string, number>();
    buy(chain, paid, 50, 1_000_000, B, 1, 1);
    buy(chain, paid, 90, 1_000_100, B, 1, 1);
    chain.emit(95, [{ source: "tipjar", name: "Tipped", args: { from: A, forAccount: B, amount: "1" } }]);
    const { db } = await memoryDb();
    const ix = make(chain, db);
    await ix.syncToHead();
    expect((await snap(db)).ents[0]!.paidUntil).toBe(1_000_000 + 2 * 30 * 86400);

    chain.reorg(85, 110); // drops the second purchase and the tip
    const t = await ix.tick();
    expect(t.rolledBackFrom).not.toBeNull();
    let s = await snap(db);
    expect(s.purchases).toHaveLength(1);
    expect(s.ents).toMatchObject([{ account: B, product: 1, paidUntil: 1_000_000 + 30 * 86400, updatedBlock: 50 }]);
    expect(s.tips).toHaveLength(0);

    // a reorg that removes the only purchase removes the entitlement
    chain.reorg(45, 120);
    await ix.tick();
    s = await snap(db);
    expect(s.purchases).toHaveLength(0);
    expect(s.ents).toHaveLength(0);
  });

  it("backfills a contract configured after the vault was indexed, then follows the main cursor", async () => {
    const chain = new FakeChain(300);
    const paid = new Map<string, number>();
    chain.emit(5, [{ name: "RootSet", args: { account: A, root: "0x" + "11".repeat(32) } }]);
    buy(chain, paid, 150, 1_000_000, B, 1, 1);
    const { db } = await memoryDb();
    // first run without credits configured
    await make(chain, db, { late: [], maxRange: 50 }).syncToHead();
    expect((await snap(db)).purchases).toHaveLength(0);

    // credits configured later (deployed at block 100)
    buy(chain, paid, 305, 1_000_100, B, 1, 1);
    chain.mine(10);
    const ix = make(chain, db, { late: late(100), maxRange: 50, maxRangesPerTick: 2 });
    await ix.syncToHead();
    const s = await snap(db);
    expect(s.purchases.map((p) => p.block)).toEqual([150, 305]);
    expect(s.ents[0]!.paidUntil).toBe(paid.get(`${B}:1`));
    const cursors = await db.select().from(cursor).orderBy(asc(cursor.name));
    expect(cursors.map((c) => c.block)).toEqual([310, 310, 310]);
  });
});
