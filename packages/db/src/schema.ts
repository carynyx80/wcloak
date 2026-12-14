import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Shared Postgres schema for indexer, api and relay.
 * The DDL that creates these tables lives in ./migrations.ts and must be kept in sync.
 * Addresses, roots and hashes are stored lower-case 0x-hex.
 */

/** Named progress markers (e.g. "vault" = last fully indexed block). */
export const cursor = pgTable("cursor", {
  name: text("name").primaryKey(),
  block: bigint("block", { mode: "number" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Block hashes inside the provisional (reorg) window. */
export const blocks = pgTable("blocks", {
  number: bigint("number", { mode: "number" }).primaryKey(),
  hash: text("hash").notNull(),
});

/** Every decoded log, append-only; the source the derived tables are folded from. */
export const events = pgTable(
  "events",
  {
    txHash: text("tx_hash").notNull(),
    logIndex: integer("log_index").notNull(),
    blockNumber: bigint("block_number", { mode: "number" }).notNull(),
    blockHash: text("block_hash").notNull(),
    address: text("address").notNull(),
    name: text("name").notNull(),
    account: text("account"),
    args: jsonb("args").notNull().$type<Record<string, string | number | boolean>>(),
  },
  (t) => [
    primaryKey({ columns: [t.txHash, t.logIndex] }),
    index("events_account_idx").on(t.account, t.blockNumber),
    index("events_block_idx").on(t.blockNumber),
  ],
);

export const accounts = pgTable("accounts", {
  address: text("address").primaryKey(),
  root: text("root"),
  closed: boolean("closed").notNull().default(false),
  usedCount: integer("used_count").notNull().default(0),
  updatedBlock: bigint("updated_block", { mode: "number" }).notNull(),
});

export const keysUsed = pgTable(
  "keys_used",
  {
    root: text("root").notNull(),
    leaf: integer("leaf").notNull(),
    action: smallint("action").notNull(),
    tx: text("tx").notNull(),
    logIndex: integer("log_index").notNull(),
    block: bigint("block", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tx, t.logIndex] }), index("keys_used_root_idx").on(t.root)],
);

export const exits = pgTable(
  "exits",
  {
    account: text("account").notNull(),
    nonce: bigint("nonce", { mode: "number" }).notNull(),
    to: text("to").notNull(),
    unlockAt: bigint("unlock_at", { mode: "number" }).notNull(),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
    /** pending | cancelled | superseded | executed | cleared (rotation/close) */
    state: text("state").notNull(),
    txRequest: text("tx_request").notNull(),
    txFinal: text("tx_final"),
    cancelLeaf: integer("cancel_leaf"),
    requestBlock: bigint("request_block", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.account, t.nonce] })],
);

export const transfers = pgTable(
  "transfers",
  {
    /** deposit | withdraw | exit_transfer | closed_claim | surplus_swept */
    kind: text("kind").notNull(),
    account: text("account"),
    token: text("token").notNull(),
    to: text("to"),
    amount: numeric("amount", { precision: 78, scale: 0 }).notNull(),
    ok: boolean("ok").notNull().default(true),
    tx: text("tx").notNull(),
    logIndex: integer("log_index").notNull(),
    block: bigint("block", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tx, t.logIndex] }), index("transfers_account_idx").on(t.account)],
);

export const routerEvents = pgTable(
  "router_events",
  {
    name: text("name").notNull(),
    args: jsonb("args").notNull().$type<Record<string, string | number | boolean>>(),
    tx: text("tx").notNull(),
    logIndex: integer("log_index").notNull(),
    block: bigint("block", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tx, t.logIndex] })],
);

export const keyAnnouncements = pgTable(
  "key_announcements",
  {
    account: text("account").notNull(),
    root: text("root").notNull(),
    tx: text("tx").notNull(),
    logIndex: integer("log_index").notNull(),
    block: bigint("block", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.tx, t.logIndex] }), index("key_announcements_account_idx").on(t.account)],
);

/** cancelExit jobs submitted through the api and sent by the relay. */
export const relayJobs = pgTable(
  "relay_jobs",
  {
    id: text("id").primaryKey(),
    account: text("account").notNull(),
    nonce: bigint("nonce", { mode: "number" }).notNull(),
    leaf: integer("leaf").notNull(),
    sig: text("sig").notNull(),
    /** queued | sending | sent | confirmed | failed */
    status: text("status").notNull(),
    txHash: text("tx_hash"),
    txHashes: jsonb("tx_hashes").notNull().$type<string[]>().default([]),
    txNonce: integer("tx_nonce"),
    maxFeePerGas: numeric("max_fee_per_gas", { precision: 78, scale: 0 }),
    maxPriorityFeePerGas: numeric("max_priority_fee_per_gas", { precision: 78, scale: 0 }),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    /** First broadcast (rate limits count this). */
    sentAt: timestamp("sent_at", { withTimezone: true }),
    /** Latest broadcast, including fee bumps (stuck detection uses this). */
    lastBroadcastAt: timestamp("last_broadcast_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("relay_jobs_unique_sig").on(t.account, t.nonce, t.leaf),
    index("relay_jobs_status_idx").on(t.status, t.nextAttemptAt),
  ],
);

/** Single-row heartbeat written by the relay, read by the api's /v1/status. */
export const relayStatus = pgTable("relay_status", {
  id: text("id").primaryKey(),
  address: text("address").notNull(),
  balanceWei: numeric("balance_wei", { precision: 78, scale: 0 }).notNull(),
  minBalanceWei: numeric("min_balance_wei", { precision: 78, scale: 0 }).notNull(),
  ok: boolean("ok").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ---------------- $QCLOAK utility (migration 2) ----------------

/** QcloakCredits.CreditsPurchased, append-only (rolled back on reorg). */
export const creditsPurchases = pgTable(
  "credits_purchases",
  {
    txHash: text("tx_hash").notNull(),
    logIndex: integer("log_index").notNull(),
    buyer: text("buyer").notNull(),
    beneficiary: text("beneficiary").notNull(),
    product: smallint("product").notNull(),
    units: integer("units").notNull(),
    amount: numeric("amount", { precision: 78, scale: 0 }).notNull(),
    validFrom: bigint("valid_from", { mode: "number" }).notNull(),
    validUntil: bigint("valid_until", { mode: "number" }).notNull(),
    block: bigint("block", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.txHash, t.logIndex] }),
    index("credits_purchases_beneficiary_idx").on(t.beneficiary, t.product),
    index("credits_purchases_block_idx").on(t.block),
  ],
);

/** Derived from credits_purchases: paid_until = latest validUntil per (account, product). Recomputed on reorg. */
export const entitlements = pgTable(
  "entitlements",
  {
    account: text("account").notNull(),
    product: smallint("product").notNull(),
    /** Unix seconds; active iff now < paid_until (same rule as QcloakCredits.paidUntil). */
    paidUntil: bigint("paid_until", { mode: "number" }).notNull(),
    updatedBlock: bigint("updated_block", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.account, t.product] }), index("entitlements_product_idx").on(t.product, t.paidUntil)],
);

/** QcloakTipJar.Tipped. */
export const tips = pgTable(
  "tips",
  {
    txHash: text("tx_hash").notNull(),
    logIndex: integer("log_index").notNull(),
    sender: text("sender").notNull(),
    forAccount: text("for_account").notNull(),
    amount: numeric("amount", { precision: 78, scale: 0 }).notNull(),
    block: bigint("block", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.txHash, t.logIndex] }), index("tips_block_idx").on(t.block)],
);

/** QcloakTipJar.BuybackBurned. */
export const buybacks = pgTable(
  "buybacks",
  {
    txHash: text("tx_hash").notNull(),
    logIndex: integer("log_index").notNull(),
    ethIn: numeric("eth_in", { precision: 78, scale: 0 }).notNull(),
    tokenOut: numeric("token_out", { precision: 78, scale: 0 }).notNull(),
    minOut: numeric("min_out", { precision: 78, scale: 0 }).notNull(),
    block: bigint("block", { mode: "number" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.txHash, t.logIndex] }), index("buybacks_block_idx").on(t.block)],
);

/** Single-use nonces of signed alert messages (replay protection). */
export const watchNonces = pgTable(
  "watch_nonces",
  {
    nonce: text("nonce").primaryKey(),
    account: text("account").notNull(),
    action: text("action").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("watch_nonces_used_idx").on(t.usedAt)],
);

/** Alert channels an account opted into. target is never logged and is masked on read. */
export const watchChannels = pgTable(
  "watch_channels",
  {
    id: text("id").primaryKey(),
    account: text("account").notNull(),
    /** webhook | telegram | email */
    kind: text("kind").notNull(),
    /** https url | telegram chat id (or "pending:<code>" until the bot sees /start) | email address */
    target: text("target").notNull(),
    /** active | pending */
    status: text("status").notNull(),
    linkCode: text("link_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("watch_channels_unique").on(t.account, t.kind, t.target)],
);

/** One-time Telegram link codes; the watcher binds chat_id when it sees /start <code>. */
export const telegramLinks = pgTable(
  "telegram_links",
  {
    code: text("code").primaryKey(),
    account: text("account").notNull(),
    chatId: text("chat_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    boundAt: timestamp("bound_at", { withTimezone: true }),
  },
  (t) => [index("telegram_links_account_idx").on(t.account)],
);

/** Addresses (Bitcoin or EVM) re-checked by the watcher for accounts with active scan slots. */
export const watchlist = pgTable(
  "watchlist",
  {
    id: text("id").primaryKey(),
    account: text("account").notNull(),
    /** btc | evm */
    kind: text("kind").notNull(),
    address: text("address").notNull(),
    /** exposed | hidden | na (null until the first check) */
    lastVerdict: text("last_verdict"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("watchlist_unique").on(t.account, t.address)],
);

/** Outgoing alerts. Unique per (account, dedupe_key, channel): an exit alert's key is "exit:<nonce>". */
export const alertDeliveries = pgTable(
  "alert_deliveries",
  {
    id: text("id").primaryKey(),
    account: text("account").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    channelId: text("channel_id").notNull(),
    /** exit | scan | test */
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull().$type<AlertPayload>(),
    /** queued | sending | sent | failed */
    status: text("status").notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("alert_deliveries_dedupe").on(t.account, t.dedupeKey, t.channelId),
    index("alert_deliveries_status_idx").on(t.status, t.nextAttemptAt),
  ],
);

export interface AlertPayload {
  subject: string;
  text: string;
  /** Body POSTed to webhooks. */
  json: Record<string, unknown>;
}

/** Single-row heartbeat written by the watcher, read by the api (/v1/token channels, /v1/status). */
export const watcherStatus = pgTable("watcher_status", {
  id: text("id").primaryKey(),
  channels: jsonb("channels").notNull().$type<{ webhook: boolean; telegram: boolean; email: boolean }>(),
  telegramBot: text("telegram_bot"),
  ok: boolean("ok").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Tables the indexer owns (truncated by reindex). */
export const INDEXER_TABLES = [
  "cursor",
  "blocks",
  "events",
  "accounts",
  "keys_used",
  "exits",
  "transfers",
  "router_events",
  "key_announcements",
  "credits_purchases",
  "entitlements",
  "tips",
  "buybacks",
] as const;
