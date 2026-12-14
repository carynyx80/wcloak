import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import {
  accounts,
  blocks,
  cursor,
  events,
  exits,
  INDEXER_TABLES,
  keyAnnouncements,
  keysUsed,
  routerEvents,
  transfers,
  type Db,
} from "@qcloak/db";
import { accountOf, derive, foldAccount } from "./core/fold.js";
import type { BlockRef, IndexedEvent } from "./core/types.js";

export const CURSOR_NAME = "chain";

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

  /** Writes one scanned range atomically: events, derived rows, block refs, cursor. */
  async applyRange(evs: IndexedEvent[], refs: BlockRef[], to: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      const touched = new Set<string>();
      const roots = new Set<string>();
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
        if (d.table === "keys_used") {
          roots.add(d.root);
          await tx.insert(keysUsed).values({ ...key, root: d.root, leaf: d.leaf, action: d.action }).onConflictDoNothing();
        } else if (d.table === "transfers") {
          await tx
            .insert(transfers)
            .values({ ...key, kind: d.kind, account: d.account, token: d.token, to: d.to, amount: d.amount, ok: d.ok })
            .onConflictDoNothing();
        } else if (d.table === "router_events") {
          await tx.insert(routerEvents).values({ ...key, name: e.name, args: e.args }).onConflictDoNothing();
        } else {
          await tx.insert(keyAnnouncements).values({ ...key, account: d.account, root: d.root }).onConflictDoNothing();
        }
      }
      for (const a of touched) await recomputeAccount(tx, a);
      await refreshUsedCounts(tx, [...touched], [...roots]);
      for (const r of refs) {
        await tx.insert(blocks).values(r).onConflictDoUpdate({ target: blocks.number, set: { hash: r.hash } });
      }
      await setCursor(tx, to);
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
      await tx.delete(events).where(gte(events.blockNumber, fromBlock));
      await tx.delete(keysUsed).where(gte(keysUsed.block, fromBlock));
      await tx.delete(transfers).where(gte(transfers.block, fromBlock));
      await tx.delete(routerEvents).where(gte(routerEvents.block, fromBlock));
      await tx.delete(keyAnnouncements).where(gte(keyAnnouncements.block, fromBlock));
      await tx.delete(blocks).where(gte(blocks.number, fromBlock));
      for (const a of touched) await recomputeAccount(tx, a);
      await refreshUsedCounts(tx, touched, rootRows.map((r) => r.root));
      await setCursor(tx, fromBlock - 1);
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

async function setCursor(tx: Exec, block: number): Promise<void> {
  await tx
    .insert(cursor)
    .values({ name: CURSOR_NAME, block })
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
