// Test helper: in-process Postgres (PGlite) with migrations applied. Not used by services.
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "./schema.js";
import type { Db } from "./client.js";
import { runMigrations } from "./migrations.js";

export async function memoryDb(migrate = true): Promise<{ db: Db; close: () => Promise<void> }> {
  const client = new PGlite();
  const db = drizzle(client, { schema }) as unknown as Db;
  if (migrate) await runMigrations(db);
  return { db, close: () => client.close() };
}
