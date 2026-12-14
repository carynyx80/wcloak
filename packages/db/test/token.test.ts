import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { extendEntitlement, isActive, MIGRATIONS, rowsOf, runMigrations, scanSlots, UNIT_SECONDS } from "../src/index.js";
import * as schema from "../src/schema.js";
import type { Db } from "../src/client.js";

describe("entitlement extension rule (validFrom = max(now, paidUntil))", () => {
  it("starts now when nothing is paid", () => {
    expect(extendEntitlement(1000, 0, 1)).toEqual({ validFrom: 1000, validUntil: 1000 + UNIT_SECONDS });
  });
  it("stacks on an active entitlement", () => {
    const a = extendEntitlement(1000, 0, 2);
    const b = extendEntitlement(2000, a.validUntil, 1);
    expect(b.validFrom).toBe(a.validUntil);
    expect(b.validUntil).toBe(1000 + 3 * UNIT_SECONDS);
  });
  it("restarts from now after expiry", () => {
    const a = extendEntitlement(1000, 0, 1);
    const later = a.validUntil + 500;
    expect(extendEntitlement(later, a.validUntil, 1)).toEqual({ validFrom: later, validUntil: later + UNIT_SECONDS });
  });
  it("rejects zero units", () => {
    expect(() => extendEntitlement(1, 0, 0)).toThrow();
  });
  it("active iff now < paidUntil", () => {
    expect(isActive(100, 99)).toBe(true);
    expect(isActive(100, 100)).toBe(false);
    expect(isActive(null, 0)).toBe(false);
    expect(scanSlots(100, 50)).toEqual({ count: 1, paidUntil: [100] });
    expect(scanSlots(100, 100)).toEqual({ count: 0, paidUntil: [] });
  });
});

describe("migration 2 on a database already at version 1 (live upgrade)", () => {
  it("adds the token tables and keeps existing rows", async () => {
    const client = new PGlite();
    const db = drizzle(client, { schema }) as unknown as Db;
    // simulate production: only v1 applied, with data
    const v1 = MIGRATIONS.filter((m) => m.version === 1);
    await db.execute(sql.raw(`CREATE TABLE schema_migrations (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`));
    for (const s of v1[0]!.statements) await db.execute(sql.raw(s));
    await db.execute(sql`INSERT INTO schema_migrations (version, name) VALUES (1, 'initial')`);
    await db.execute(sql`INSERT INTO cursor (name, block) VALUES ('chain', 123)`);
    await db.execute(sql`INSERT INTO exits (account, nonce, "to", unlock_at, expires_at, state, tx_request, request_block) VALUES ('0xaa', 1, '0xbb', 1, 2, 'pending', '0x01', 5)`);

    expect(await runMigrations(db)).toEqual([2]);
    const c = rowsOf(await db.execute(sql`SELECT block FROM cursor WHERE name = 'chain'`));
    expect(Number(c[0]!.block)).toBe(123);
    expect(rowsOf(await db.execute(sql`SELECT count(*)::int AS n FROM exits`))[0]!.n).toBe(1);
    for (const t of ["credits_purchases", "entitlements", "tips", "buybacks", "watch_nonces", "watch_channels", "telegram_links", "watchlist", "alert_deliveries", "watcher_status"]) {
      expect(rowsOf(await db.execute(sql.raw(`SELECT count(*)::int AS n FROM ${t}`)))[0]!.n).toBe(0);
    }
    // re-running every statement of v2 is harmless (IF NOT EXISTS everywhere)
    for (const s of MIGRATIONS.find((m) => m.version === 2)!.statements) await db.execute(sql.raw(s));
    await client.close();
  });
});
