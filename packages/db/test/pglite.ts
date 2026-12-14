import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../src/schema.js";
import type { Db } from "../src/client.js";

/** In-process Postgres for tests. */
export async function memoryDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const client = new PGlite();
  const db = drizzle(client, { schema }) as unknown as Db;
  return { db, close: () => client.close() };
}
