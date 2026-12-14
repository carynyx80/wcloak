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
