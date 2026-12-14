import { sql } from "drizzle-orm";
import type { Db } from "./client.js";

/**
 * Ordered, idempotent migrations. Every statement uses IF NOT EXISTS so that a
 * partially applied version can simply be re-run. Never edit an applied entry:
 * append a new version instead.
 */
export const MIGRATIONS: { version: number; name: string; statements: string[] }[] = [
  {
    version: 1,
    name: "initial",
    statements: [
      `CREATE TABLE IF NOT EXISTS cursor (
        name text PRIMARY KEY,
        block bigint NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE TABLE IF NOT EXISTS blocks (
        number bigint PRIMARY KEY,
        hash text NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS events (
        tx_hash text NOT NULL,
        log_index integer NOT NULL,
        block_number bigint NOT NULL,
        block_hash text NOT NULL,
        address text NOT NULL,
        name text NOT NULL,
        account text,
        args jsonb NOT NULL,
        PRIMARY KEY (tx_hash, log_index)
      )`,
      `CREATE INDEX IF NOT EXISTS events_account_idx ON events (account, block_number)`,
      `CREATE INDEX IF NOT EXISTS events_block_idx ON events (block_number)`,
      `CREATE TABLE IF NOT EXISTS accounts (
        address text PRIMARY KEY,
        root text,
        closed boolean NOT NULL DEFAULT false,
        used_count integer NOT NULL DEFAULT 0,
        updated_block bigint NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS keys_used (
        root text NOT NULL,
        leaf integer NOT NULL,
        action smallint NOT NULL,
        tx text NOT NULL,
        log_index integer NOT NULL,
        block bigint NOT NULL,
        PRIMARY KEY (tx, log_index)
      )`,
      `CREATE INDEX IF NOT EXISTS keys_used_root_idx ON keys_used (root)`,
      `CREATE TABLE IF NOT EXISTS exits (
        account text NOT NULL,
        nonce bigint NOT NULL,
        "to" text NOT NULL,
        unlock_at bigint NOT NULL,
        expires_at bigint NOT NULL,
        state text NOT NULL,
        tx_request text NOT NULL,
        tx_final text,
        cancel_leaf integer,
        request_block bigint NOT NULL,
        PRIMARY KEY (account, nonce)
      )`,
      `CREATE TABLE IF NOT EXISTS transfers (
        kind text NOT NULL,
        account text,
        token text NOT NULL,
        "to" text,
        amount numeric(78,0) NOT NULL,
        ok boolean NOT NULL DEFAULT true,
        tx text NOT NULL,
        log_index integer NOT NULL,
        block bigint NOT NULL,
        PRIMARY KEY (tx, log_index)
      )`,
      `CREATE INDEX IF NOT EXISTS transfers_account_idx ON transfers (account)`,
      `CREATE TABLE IF NOT EXISTS router_events (
        name text NOT NULL,
        args jsonb NOT NULL,
        tx text NOT NULL,
        log_index integer NOT NULL,
        block bigint NOT NULL,
        PRIMARY KEY (tx, log_index)
      )`,
      `CREATE TABLE IF NOT EXISTS key_announcements (
        account text NOT NULL,
        root text NOT NULL,
        tx text NOT NULL,
        log_index integer NOT NULL,
        block bigint NOT NULL,
        PRIMARY KEY (tx, log_index)
      )`,
      `CREATE INDEX IF NOT EXISTS key_announcements_account_idx ON key_announcements (account)`,
      `CREATE TABLE IF NOT EXISTS relay_jobs (
        id text PRIMARY KEY,
        account text NOT NULL,
        nonce bigint NOT NULL,
        leaf integer NOT NULL,
        sig text NOT NULL,
        status text NOT NULL,
        tx_hash text,
        tx_hashes jsonb NOT NULL DEFAULT '[]'::jsonb,
        tx_nonce integer,
        max_fee_per_gas numeric(78,0),
        max_priority_fee_per_gas numeric(78,0),
        attempts integer NOT NULL DEFAULT 0,
        last_error text,
        next_attempt_at timestamptz NOT NULL DEFAULT now(),
        sent_at timestamptz,
        last_broadcast_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`,
      `CREATE UNIQUE INDEX IF NOT EXISTS relay_jobs_unique_sig ON relay_jobs (account, nonce, leaf)`,
      `CREATE INDEX IF NOT EXISTS relay_jobs_status_idx ON relay_jobs (status, next_attempt_at)`,
      `CREATE TABLE IF NOT EXISTS relay_status (
        id text PRIMARY KEY,
        address text NOT NULL,
        balance_wei numeric(78,0) NOT NULL,
        min_balance_wei numeric(78,0) NOT NULL,
        ok boolean NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`,
    ],
  },
];

/** Arbitrary constant key for the cross-service migration advisory lock. */
const MIGRATION_LOCK_KEY = 7_242_026;

/**
 * Applies pending migrations inside one transaction holding an advisory lock, so
 * api, indexer and relay can all call this at boot against the same database.
 * Returns the versions applied by this call.
 */
export async function runMigrations(db: Db): Promise<number[]> {
  const applied: number[] = [];
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK_KEY})`);
    await tx.execute(
      sql.raw(`CREATE TABLE IF NOT EXISTS schema_migrations (
        version integer PRIMARY KEY,
        name text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`),
    );
    const res = await tx.execute(sql`SELECT version FROM schema_migrations`);
    const done = new Set(rowsOf(res).map((r) => Number((r as { version: unknown }).version)));
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      for (const stmt of m.statements) await tx.execute(sql.raw(stmt));
      await tx.execute(sql`INSERT INTO schema_migrations (version, name) VALUES (${m.version}, ${m.name})`);
      applied.push(m.version);
    }
  });
  return applied;
}

/** postgres-js returns an array; pglite returns {rows}. */
export function rowsOf(res: unknown): Record<string, unknown>[] {
  if (Array.isArray(res)) return res as Record<string, unknown>[];
  const rows = (res as { rows?: unknown[] } | null)?.rows;
  return (rows ?? []) as Record<string, unknown>[];
}
