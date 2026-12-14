import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import {
  accounts,
  blocks,
  buybacks,
  creditsPurchases,
  cursor,
  entitlements,
  events,
  exits,
  INDEXER_TABLES,
  keyAnnouncements,
  keysUsed,
  routerEvents,
  tips,
  transfers,
  type Db,
} from "@qcloak/db";
import { accountOf, derive, foldAccount } from "./core/fold.js";
import type { BlockRef, IndexedEvent } from "./core/types.js";

export const CURSOR_NAME = "chain";
/** Cursor-name prefix of late contracts (credits, tipjar); lowered together with the main cursor on rollback. */
export const LATE_CURSOR_PREFIX = "src:";
export const lateCursorName = (source: string, address: string) => `${LATE_CURSOR_PREFIX}${source}:${address.toLowerCase()}`;

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Exec = Db | Tx;

/** All indexer writes. Every write path is idempotent (keys: (tx, log_index)). */
export class Store {
  constructor(private readonly db: Db) {}

  async getCursor(): Promise<number | null> {
    const rows = await this.db.select().from(cursor).where(eq(cursor.name, CURSOR_NAME));
    return rows[0]?.block ?? null;
  }

  async getStoredBlocks(): Promise<BlockRef[]> {
    return this.db.select().from(blocks).orderBy(asc(blocks.number));
  }

  async getCursorNamed(name: string): Promise<number | null> {
    const rows = await this.db.select().from(cursor).where(eq(cursor.name, name));
    return rows[0]?.block ?? null;
  }

  /**
   * Writes one scanned range atomically: events, derived rows, block refs, cursor.
   * `lateCursors` (already caught up with the main cursor) advance to `to` together with it.
   */
  async applyRange(evs: IndexedEvent[], refs: BlockRef[], to: number, lateCursors: string[] = []): Promise<void> {
    await this.db.transaction(async (tx) => {
      await insertEvents(tx, evs);
      await storeRefs(tx, refs);
      await setCursor(tx, to);
      for (const name of lateCursors) await setCursor(tx, to, name);
    });
  }

  /** Backfills a late contract below the main cursor; only its own cursor moves. */
  async applyCatchUp(name: string, evs: IndexedEvent[], refs: BlockRef[], to: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      await insertEvents(tx, evs);
      await storeRefs(tx, refs);
      await setCursor(tx, to, name);
    });
  }

  /** Deletes everything at or above `fromBlock` and re-folds the affected accounts. */
  async rollback(fromBlock: number): Promise<{ accounts: number }> {
    let n = 0;
    await this.db.transaction(async (tx) => {
      const acc = await tx
        .selectDistinct({ account: events.account })
        .from(events)
        .where(gte(events.blockNumber, fromBlock));
      const touched = acc.map((r) => r.account).filter((a): a is string => !!a);
      const rootRows = await tx.selectDistinct({ root: keysUsed.root }).from(keysUsed).where(gte(keysUsed.block, fromBlock));
      const ents = await tx
        .selectDistinct({ account: creditsPurchases.beneficiary, product: creditsPurchases.product })
        .from(creditsPurchases)
        .where(gte(creditsPurchases.block, fromBlock));
      await tx.delete(events).where(gte(events.blockNumber, fromBlock));
      await tx.delete(keysUsed).where(gte(keysUsed.block, fromBlock));
      await tx.delete(transfers).where(gte(transfers.block, fromBlock));
      await tx.delete(routerEvents).where(gte(routerEvents.block, fromBlock));
      await tx.delete(keyAnnouncements).where(gte(keyAnnouncements.block, fromBlock));
      await tx.delete(creditsPurchases).where(gte(creditsPurchases.block, fromBlock));
      await tx.delete(tips).where(gte(tips.block, fromBlock));
      await tx.delete(buybacks).where(gte(buybacks.block, fromBlock));
      await tx.delete(blocks).where(gte(blocks.number, fromBlock));
      for (const a of touched) await recomputeAccount(tx, a);
      await refreshUsedCounts(tx, touched, rootRows.map((r) => r.root));
      for (const e of ents) await recomputeEntitlement(tx, e.account, e.product);
      await setCursor(tx, fromBlock - 1);
      await tx
        .update(cursor)
        .set({ block: sql`LEAST(${cursor.block}, ${fromBlock - 1})`, updatedAt: sql`now()` })
        .where(sql`${cursor.name} LIKE ${LATE_CURSOR_PREFIX + "%"}`);
      n = touched.length;
    });
    return { accounts: n };
  }

  async pruneBlocks(belowOrAt: number): Promise<void> {
    await this.db.delete(blocks).where(lt(blocks.number, belowOrAt + 1));
  }

  /** Empties every indexer table and sets the cursor to startBlock - 1. */
  async reset(startBlock: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql.raw(`TRUNCATE ${INDEXER_TABLES.join(", ")}`));
      await setCursor(tx, startBlock - 1);
    });
  }
}

async function insertEvents(tx: Exec, evs: IndexedEvent[]): Promise<void> {
  const touched = new Set<string>();
  const roots = new Set<string>();
  const ents = new Map<string, { account: string; product: number }>();
  for (const e of evs) {
    const account = accountOf(e.args);
    const inserted = await tx
      .insert(events)
      .values({
        txHash: e.txHash,
        logIndex: e.logIndex,
        blockNumber: e.blockNumber,
        blockHash: e.blockHash,
        address: e.address,
        name: e.name,
        account,
        args: e.args,
      })
      .onConflictDoNothing()
      .returning({ txHash: events.txHash });
    if (account && e.source === "vault") touched.add(account);
    if (inserted.length === 0) continue; // already applied (idempotent replay)
    const d = derive(e.source, e.name, e.args);
    const key = { tx: e.txHash, logIndex: e.logIndex, block: e.blockNumber };
    if (!d) continue;
    switch (d.table) {
      case "keys_used":
        roots.add(d.root);
        await tx.insert(keysUsed).values({ ...key, root: d.root, leaf: d.leaf, action: d.action }).onConflictDoNothing();
        break;
      case "transfers":
        await tx
          .insert(transfers)
          .values({ ...key, kind: d.kind, account: d.account, token: d.token, to: d.to, amount: d.amount, ok: d.ok })
          .onConflictDoNothing();
        break;
      case "router_events":
        await tx.insert(routerEvents).values({ ...key, name: e.name, args: e.args }).onConflictDoNothing();
        break;
      case "key_announcements":
        await tx.insert(keyAnnouncements).values({ ...key, account: d.account, root: d.root }).onConflictDoNothing();
        break;
      case "credits_purchases": {
        const { table: _t, ...row } = d;
        await tx.insert(creditsPurchases).values({ txHash: e.txHash, logIndex: e.logIndex, block: e.blockNumber, ...row }).onConflictDoNothing();
        ents.set(`${d.beneficiary}:${d.product}`, { account: d.beneficiary, product: d.product });
        break;
      }
      case "tips":
        await tx
          .insert(tips)
          .values({ txHash: e.txHash, logIndex: e.logIndex, block: e.blockNumber, sender: d.sender, forAccount: d.forAccount, amount: d.amount })
          .onConflictDoNothing();
        break;
      case "buybacks":
        await tx
          .insert(buybacks)
          .values({ txHash: e.txHash, logIndex: e.logIndex, block: e.blockNumber, ethIn: d.ethIn, tokenOut: d.tokenOut, minOut: d.minOut })
          .onConflictDoNothing();
        break;
    }
  }
  for (const a of touched) await recomputeAccount(tx, a);
  await refreshUsedCounts(tx, [...touched], [...roots]);
  for (const e of ents.values()) await recomputeEntitlement(tx, e.account, e.product);
}

async function storeRefs(tx: Exec, refs: BlockRef[]): Promise<void> {
  for (const r of refs) {
    await tx.insert(blocks).values(r).onConflictDoUpdate({ target: blocks.number, set: { hash: r.hash } });
  }
}

/**
 * entitlements.paid_until = latest validUntil of the remaining purchases. Under the contract rule
 * (validFrom = max(now, paidUntil)) validUntil only grows, so the max equals QcloakCredits.paidUntil.
 */
async function recomputeEntitlement(tx: Exec, account: string, product: number): Promise<void> {
  const [agg] = await tx
    .select({ paidUntil: sql<string | null>`max(${creditsPurchases.validUntil})`, block: sql<string | null>`max(${creditsPurchases.block})` })
    .from(creditsPurchases)
    .where(and(eq(creditsPurchases.beneficiary, account), eq(creditsPurchases.product, product)));
  if (!agg || agg.paidUntil == null) {
    await tx.delete(entitlements).where(and(eq(entitlements.account, account), eq(entitlements.product, product)));
    return;
  }
  const row = { account, product, paidUntil: Number(agg.paidUntil), updatedBlock: Number(agg.block) };
  await tx
    .insert(entitlements)
    .values(row)
    .onConflictDoUpdate({ target: [entitlements.account, entitlements.product], set: { paidUntil: row.paidUntil, updatedBlock: row.updatedBlock } });
}

async function setCursor(tx: Exec, block: number, name = CURSOR_NAME): Promise<void> {
  await tx
    .insert(cursor)
    .values({ name, block })
    .onConflictDoUpdate({ target: cursor.name, set: { block, updatedAt: sql`now()` } });
}

const VAULT_ACCOUNT_EVENTS = ["RootSet", "RootRotated", "RootRetired", "ExitRequested", "ExitCancelled", "ExitExecuted"];

async function recomputeAccount(tx: Exec, account: string): Promise<void> {
  const rows = await tx
    .select()
    .from(events)
    .where(and(eq(events.account, account), inArray(events.name, VAULT_ACCOUNT_EVENTS)))
    .orderBy(asc(events.blockNumber), asc(events.logIndex));
  await tx.delete(exits).where(eq(exits.account, account));
  if (rows.length === 0) {
    await tx.delete(accounts).where(eq(accounts.address, account));
    return;
  }
  const s = foldAccount(rows);
  await tx
    .insert(accounts)
    .values({ address: account, root: s.root, closed: s.closed, usedCount: 0, updatedBlock: s.updatedBlock })
    .onConflictDoUpdate({
      target: accounts.address,
      set: { root: s.root, closed: s.closed, updatedBlock: s.updatedBlock },
    });
  if (s.exits.length) await tx.insert(exits).values(s.exits.map((x) => ({ ...x, account })));
}

async function refreshUsedCounts(tx: Exec, addrs: string[], roots: string[]): Promise<void> {
  if (!addrs.length && !roots.length) return;
  const conds = [];
  if (addrs.length) conds.push(inArray(accounts.address, addrs));
  if (roots.length) conds.push(inArray(accounts.root, roots));
  await tx
    .update(accounts)
    .set({ usedCount: sql`(SELECT count(*)::int FROM keys_used k WHERE k.root = ${accounts.root})` })
    .where(conds.length === 1 ? conds[0] : sql`${conds[0]} OR ${conds[1]}`);
}
