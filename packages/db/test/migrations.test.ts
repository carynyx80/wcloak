import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { MIGRATIONS, rowsOf, runMigrations } from "../src/index.js";
import { memoryDb } from "../src/testing.js";

describe("migrations", () => {
  it("apply once, then are a no-op", async () => {
    const { db, close } = await memoryDb(false);
    expect(await runMigrations(db)).toEqual(MIGRATIONS.map((m) => m.version));
    expect(await runMigrations(db)).toEqual([]);
    const res = await db.execute(sql`SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'`);
    expect(Number(rowsOf(res)[0]!.n)).toBeGreaterThanOrEqual(12);
    await close();
  });
});

import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import * as schema from "../src/schema.js";

describe("schema.ts matches migration DDL", () => {
  it("every drizzle column exists with the same name in the migrated database", async () => {
    const { db, close } = await memoryDb(false);
    await runMigrations(db);
    const res = await db.execute(sql`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`);
    const have = new Set(rowsOf(res).map((r) => `${r.table_name}.${r.column_name}`));
    const tables = (Object.values(schema) as unknown[]).filter((v) => typeof v === "object" && v !== null && Symbol.for("drizzle:IsDrizzleTable") in v) as PgTable[];
    expect(tables.length).toBe(11);
    const want = tables.flatMap((t) => {
      const c = getTableConfig(t);
      return c.columns.map((col) => `${c.name}.${col.name}`);
    });
    for (const w of want) expect(have, w).toContain(w);
    const wantTables = new Set(tables.map((t) => getTableConfig(t).name));
    const extra = [...have].filter((h) => wantTables.has(h.split(".")[0]!) && !want.includes(h));
    expect(extra).toEqual([]);
    await close();
  });
});
