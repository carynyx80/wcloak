/**
 * $QCLOAK credits: product ids and the entitlement rule shared by indexer, api, relay
 * and watcher. Mirrors QcloakCredits exactly (docs/token/spec.md):
 *   validFrom = max(now, paidUntil); paidUntil = validFrom + units * UNIT; active iff now < paidUntil.
 */
import { and, eq, gt } from "drizzle-orm";
import type { Db } from "./client.js";
import { entitlements } from "./schema.js";

export const PRODUCT = { EXIT_WATCH: 1, RELAY_PRIORITY: 2, SCAN_WATCH_SLOT: 3 } as const;
export type ProductId = (typeof PRODUCT)[keyof typeof PRODUCT];
export const PRODUCT_IDS: readonly ProductId[] = [1, 2, 3];

/** QcloakCredits.UNIT = 30 days, in seconds. */
export const UNIT_SECONDS = 30 * 24 * 60 * 60;

/** One purchase under the contract rule. All times are unix seconds. */
export function extendEntitlement(nowSec: number, paidUntil: number, units: number): { validFrom: number; validUntil: number } {
  if (!Number.isInteger(units) || units <= 0) throw new Error("units must be a positive integer");
  const validFrom = Math.max(nowSec, paidUntil);
  return { validFrom, validUntil: validFrom + units * UNIT_SECONDS };
}

export const isActive = (paidUntil: number | null | undefined, nowSec: number): boolean => !!paidUntil && nowSec < paidUntil;

/** paid_until for (account, product) from the indexed entitlements table, or null if never bought. */
export async function paidUntilOf(db: Db, account: string, product: ProductId): Promise<number | null> {
  const rows = await db
    .select({ paidUntil: entitlements.paidUntil })
    .from(entitlements)
    .where(and(eq(entitlements.account, account.toLowerCase()), eq(entitlements.product, product)));
  return rows[0]?.paidUntil ?? null;
}

/** Accounts with an active entitlement for `product` at nowSec. */
export async function activeAccounts(db: Db, product: ProductId, nowSec: number): Promise<string[]> {
  const rows = await db
    .select({ account: entitlements.account })
    .from(entitlements)
    .where(and(eq(entitlements.product, product), gt(entitlements.paidUntil, nowSec)));
  return rows.map((r) => r.account);
}

/**
 * Scan slots held by an account. QcloakCredits keeps one paidUntil per (account, product), so
 * extra units extend time rather than add parallel slots: an account holds one slot while active.
 */
export function scanSlots(paidUntil: number | null, nowSec: number): { count: number; paidUntil: number[] } {
  return isActive(paidUntil, nowSec) ? { count: 1, paidUntil: [paidUntil!] } : { count: 0, paidUntil: [] };
}

