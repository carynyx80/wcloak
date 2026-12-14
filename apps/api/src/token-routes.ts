/**
 * $QCLOAK utility endpoints (docs/token/spec.md, "API additions"). Paths and JSON shapes are a
 * contract with apps/web: only add fields, never rename.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { qcloakCreditsAbi } from "@qcloak/abi";
import {
  alertDeliveries,
  buybacks,
  creditsPurchases,
  entitlements,
  isActive,
  PRODUCT,
  PRODUCT_IDS,
  scanSlots,
  telegramLinks,
  testAlert,
  tips,
  watchChannels,
  watcherStatus,
  watchlist,
  type Db,
} from "@qcloak/db";
import { checkWebhookUrl, detectBtcAddressType } from "@qcloak/scan";
import { and, asc, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply } from "fastify";
import { erc20Abi, isAddress, type Address, type PublicClient } from "viem";
import { z } from "zod";
import { tokenAddress, type Env } from "./env.js";
import type { Logger } from "./log.js";
import { maskAddress, maskTarget } from "./mask.js";
import { pruneNonces, verifySignedRequest, type Action, type AlertMessage } from "./signed.js";

export interface TokenDeps {
  env: Env;
  db: Db | null;
  client: PublicClient | null;
  log: Logger;
  now: () => number;
}

/** Unbound Telegram link codes expire after this long. */
export const TELEGRAM_CODE_TTL_MS = 30 * 60_000;
/** The watcher heartbeat is considered stale after this long. */
const WATCHER_STALE_MS = 3 * 60_000;
const TOKEN_CACHE_MS = 30_000;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CHANNEL_KINDS = ["webhook", "telegram", "email"] as const;
const EMAIL_RE = /^[^\s@"<>(),;:\\[\]]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

function notConfigured(reply: FastifyReply, missing: string[]) {
  return reply.code(503).send({
    error: "not_configured",
    message: `This endpoint is not available yet: ${missing.join(", ")} not configured on the server.`,
    missing,
  });
}

export function linkCode(): string {
  const b = randomBytes(10);
  let s = "";
  for (const x of b) s += CODE_ALPHABET[x % CODE_ALPHABET.length];
  return s;
}

const addressParam = z.object({ address: z.string().refine((s) => isAddress(s, { strict: false }), "invalid address") });
const linkQuery = z.object({ account: z.string().refine((s) => isAddress(s, { strict: false }), "invalid address") });

export async function registerTokenRoutes(app: FastifyInstance, deps: TokenDeps): Promise<void> {
  const { env, db, client, log, now } = deps;
  const token = tokenAddress(env);
  const signedLimit = { config: { rateLimit: { max: Math.min(10, env.RATE_LIMIT_PER_MIN), timeWindow: "1 minute" } } };

  /** DATABASE_URL + CREDITS_ADDRESS are needed for everything that depends on entitlements. */
  const watchMissing = () => [!db && "DATABASE_URL", !env.CREDITS_ADDRESS && "CREDITS_ADDRESS"].filter(Boolean) as string[];

  async function watcherInfo(d: Db | null) {
    if (!d) return { channels: { webhook: false, telegram: false, email: false }, telegramBot: env.TELEGRAM_BOT_USERNAME ?? null, watcher: null };
    try {
      const [w] = await d.select().from(watcherStatus).where(eq(watcherStatus.id, "watcher"));
      if (!w) return { channels: { webhook: false, telegram: false, email: false }, telegramBot: env.TELEGRAM_BOT_USERNAME ?? null, watcher: null };
      const stale = now() - w.updatedAt.getTime() > WATCHER_STALE_MS;
      const up = w.ok && !stale;
      return {
        channels: { webhook: up && w.channels.webhook, telegram: up && w.channels.telegram, email: up && w.channels.email },
        telegramBot: w.telegramBot ?? env.TELEGRAM_BOT_USERNAME ?? null,
        watcher: { ok: up, stale, updatedAt: w.updatedAt.toISOString() },
      };
    } catch {
      return { channels: { webhook: false, telegram: false, email: false }, telegramBot: env.TELEGRAM_BOT_USERNAME ?? null, watcher: null };
    }
  }

  // Exposed for /v1/status.
  app.decorate("watcherInfo", () => watcherInfo(db));

  // ---------- GET /v1/token ----------
  let tokenCache: { at: number; body: unknown } | null = null;
  app.get("/v1/token", async (_req, reply) => {
    if (tokenCache && now() - tokenCache.at < TOKEN_CACHE_MS) return reply.header("cache-control", "public, max-age=30").send(tokenCache.body);
    const configured = !!token && !!env.CREDITS_ADDRESS;
    const prices: Record<"1" | "2" | "3", string | null> = { 1: null, 2: null, 3: null };
    let supply: string | null = null;
    if (configured && client) {
      const reads = await Promise.allSettled([
        ...PRODUCT_IDS.map((p) => client.readContract({ address: env.CREDITS_ADDRESS!, abi: qcloakCreditsAbi, functionName: "priceOf", args: [p] })),
        client.readContract({ address: token!, abi: erc20Abi, functionName: "totalSupply" }),
      ]);
      PRODUCT_IDS.forEach((p, i) => {
        const r = reads[i]!;
        if (r.status === "fulfilled") prices[String(p) as "1"] = (r.value as bigint).toString();
      });
      const s = reads[PRODUCT_IDS.length]!;
      if (s.status === "fulfilled") supply = (s.value as bigint).toString();
    }
    let burnedViaCredits: string | null = null;
    let burnedViaTipJar: string | null = null;
    let tipsWei: string | null = null;
    let recent: { txHash: string; block: number; ethIn: string; tokenOut: string; minOut: string }[] = [];
    if (configured && db) {
      try {
        const [c] = await db.select({ s: sql<string>`coalesce(sum(${creditsPurchases.amount}), 0)::text` }).from(creditsPurchases);
        burnedViaCredits = c?.s ?? "0";
        if (env.TIPJAR_ADDRESS) {
          const [b] = await db.select({ s: sql<string>`coalesce(sum(${buybacks.tokenOut}), 0)::text` }).from(buybacks);
          const [t] = await db.select({ s: sql<string>`coalesce(sum(${tips.amount}), 0)::text` }).from(tips);
          burnedViaTipJar = b?.s ?? "0";
          tipsWei = t?.s ?? "0";
          recent = (await db.select().from(buybacks).orderBy(desc(buybacks.block), desc(buybacks.logIndex)).limit(20)).map((r) => ({
            txHash: r.txHash,
            block: r.block,
            ethIn: r.ethIn,
            tokenOut: r.tokenOut,
            minOut: r.minOut,
          }));
        }
      } catch (err) {
        log.error("token db read failed", { error: err instanceof Error ? err.name : "unknown" });
      }
    }
    const totalBurned = burnedViaCredits === null ? null : (BigInt(burnedViaCredits) + BigInt(burnedViaTipJar ?? "0")).toString();
    const w = await watcherInfo(db);
    const body = {
      configured,
      chainId: env.CHAIN_ID,
      token: token ?? null,
      credits: env.CREDITS_ADDRESS ?? null,
      tipjar: env.TIPJAR_ADDRESS ?? null,
      tradeUrl: env.TOKEN_TRADE_URL ?? null,
      prices,
      supply,
      totalBurned,
      burnedViaCredits,
      burnedViaTipJar,
      tipsWei,
      buybacks: recent,
      channels: w.channels,
      telegramBot: w.telegramBot,
      watcher: w.watcher,
      updatedAt: new Date(now()).toISOString(),
    };
    tokenCache = { at: now(), body };
    return reply.header("cache-control", "public, max-age=30").send(body);
  });

  // ---------- GET /v1/entitlements/:address ----------
  app.get("/v1/entitlements/:address", async (req, reply) => {
    const p = addressParam.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: "invalid_address", message: "Expected a 0x-prefixed EVM address." });
    const missing = watchMissing();
    if (missing.length || !db) return notConfigured(reply, missing);
    const account = p.data.address.toLowerCase();
    const rows = await db.select().from(entitlements).where(eq(entitlements.account, account));
    const pu = (id: number) => rows.find((r) => r.product === id)?.paidUntil ?? null;
    const nowSec = Math.floor(now() / 1000);
    const e = (id: number) => ({ active: isActive(pu(id), nowSec), paidUntil: pu(id) });
    return reply.header("cache-control", "no-store").send({
      account,
      exitWatch: e(PRODUCT.EXIT_WATCH),
      relayPriority: e(PRODUCT.RELAY_PRIORITY),
      scanSlots: scanSlots(pu(PRODUCT.SCAN_WATCH_SLOT), nowSec),
      now: nowSec,
    });
  });

  // ---------- helpers for signed routes ----------
  let lastPrune = 0;
  async function signed(req: { body: unknown }, reply: FastifyReply, actions: readonly Action[]): Promise<{ db: Db; msg: AlertMessage } | null> {
    const missing = watchMissing();
    if (missing.length || !db) {
      notConfigured(reply, missing);
      return null;
    }
    const r = await verifySignedRequest(db, req.body, actions, now());
    if (!r.ok) {
      reply.code(r.status).send({ error: r.error, message: r.message });
      return null;
    }
    if (now() - lastPrune > 10 * 60_000) {
      lastPrune = now();
      pruneNonces(db, now()).catch(() => {});
    }
    return { db, msg: r.msg };
  }

  async function hasAlertEntitlement(d: Db, account: string): Promise<boolean> {
    const nowSec = Math.floor(now() / 1000);
    const rows = await d.select().from(entitlements).where(eq(entitlements.account, account));
    return rows.some((r) => (r.product === PRODUCT.EXIT_WATCH || r.product === PRODUCT.SCAN_WATCH_SLOT) && isActive(r.paidUntil, nowSec));
  }

  const channelView = (c: typeof watchChannels.$inferSelect) => ({
    id: c.id,
    kind: c.kind,
    target: maskTarget(c.kind, c.target, c.status),
    status: c.status,
    createdAt: c.createdAt.toISOString(),
  });

  // ---------- POST /v1/watch/subscribe ----------
  app.post("/v1/watch/subscribe", signedLimit, async (req, reply) => {
    const s = await signed(req, reply, ["subscribe-exit-watch"]);
    if (!s) return reply;
    const { db: d, msg } = s;
    const { kind, target } = msg.channel;
    if (!(CHANNEL_KINDS as readonly string[]).includes(kind)) {
      return reply.code(400).send({ error: "invalid_channel", message: "channel must be webhook:<https url>, telegram:<link code> or email:<address>." });
    }
    if (!(await hasAlertEntitlement(d, msg.account))) {
      return reply.code(403).send({ error: "not_entitled", message: "Alerts need an active Exit Watch or scan watch slot for this account." });
    }
    const existing = await d.select({ id: watchChannels.id }).from(watchChannels).where(eq(watchChannels.account, msg.account));
    if (existing.length >= env.WATCH_MAX_CHANNELS) {
      return reply.code(409).send({ error: "too_many_channels", message: `At most ${env.WATCH_MAX_CHANNELS} channels per account. Remove one first.` });
    }

    let row: typeof watchChannels.$inferInsert;
    const id = randomUUID();
    if (kind === "webhook") {
      const c = checkWebhookUrl(target);
      if (!c.ok) return reply.code(400).send({ error: "invalid_channel", message: `Webhook refused: ${c.reason}.` });
      row = { id, account: msg.account, kind, target: c.url.toString(), status: "active" };
    } else if (kind === "email") {
      if (target.length > 254 || !EMAIL_RE.test(target)) return reply.code(400).send({ error: "invalid_channel", message: "That is not a valid email address." });
      row = { id, account: msg.account, kind, target: target.toLowerCase(), status: "active" };
    } else {
      const code = target.toUpperCase();
      const [link] = await d.select().from(telegramLinks).where(eq(telegramLinks.code, code));
      const fresh = link && (link.chatId || now() - link.createdAt.getTime() < TELEGRAM_CODE_TTL_MS);
      if (!link || link.account !== msg.account || !fresh) {
        return reply.code(400).send({ error: "invalid_link_code", message: "Unknown or expired Telegram link code for this account. Request a new one." });
      }
      row = link.chatId
        ? { id, account: msg.account, kind, target: link.chatId, status: "active", linkCode: code }
        : { id, account: msg.account, kind, target: `pending:${code}`, status: "pending", linkCode: code };
    }
    const inserted = await d.insert(watchChannels).values(row).onConflictDoNothing().returning();
    const [ch] = inserted.length
      ? inserted
      : await d
          .select()
          .from(watchChannels)
          .where(and(eq(watchChannels.account, msg.account), eq(watchChannels.kind, kind), eq(watchChannels.target, row.target)));
    return reply.code(inserted.length ? 201 : 200).send({ ok: true, duplicate: !inserted.length, channel: ch ? channelView(ch) : null });
  });

  // ---------- POST /v1/watch/unsubscribe ----------
  app.post("/v1/watch/unsubscribe", signedLimit, async (req, reply) => {
    const s = await signed(req, reply, ["unsubscribe-exit-watch"]);
    if (!s) return reply;
    const { db: d, msg } = s;
    const { kind, target } = msg.channel;
    if (!(CHANNEL_KINDS as readonly string[]).includes(kind)) return reply.code(400).send({ error: "invalid_channel", message: "Unknown channel kind." });
    // target may be the original target, the channel id from GET /v1/watch/:address, or (telegram) the link code
    const norm = kind === "email" ? target.toLowerCase() : kind === "webhook" ? (checkWebhookUrl(target).ok ? new URL(target).toString() : target) : target;
    const conds = [eq(watchChannels.target, norm), eq(watchChannels.id, target)];
    if (kind === "telegram") conds.push(eq(watchChannels.linkCode, target.toUpperCase()));
    const removed = await d
      .delete(watchChannels)
      .where(and(eq(watchChannels.account, msg.account), eq(watchChannels.kind, kind), or(...conds)))
      .returning({ id: watchChannels.id });
    for (const r of removed) {
      await d.delete(alertDeliveries).where(and(eq(alertDeliveries.channelId, r.id), eq(alertDeliveries.status, "queued")));
    }
    return reply.send({ ok: true, removed: removed.length });
  });

  // ---------- GET /v1/watch/:address ----------
  app.get("/v1/watch/:address", async (req, reply) => {
    const p = addressParam.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: "invalid_address", message: "Expected a 0x-prefixed EVM address." });
    const missing = watchMissing();
    if (missing.length || !db) return notConfigured(reply, missing);
    const account = p.data.address.toLowerCase();
    const chans = await db.select().from(watchChannels).where(eq(watchChannels.account, account)).orderBy(asc(watchChannels.createdAt));
    const wl = await db.select().from(watchlist).where(eq(watchlist.account, account)).orderBy(asc(watchlist.createdAt));
    return reply.header("cache-control", "no-store").send({
      account,
      channels: chans.map(channelView),
      watchlist: wl.map((w) => ({
        id: w.id,
        kind: w.kind,
        address: maskAddress(w.address),
        verdict: w.lastVerdict,
        lastCheckedAt: w.lastCheckedAt?.toISOString() ?? null,
        createdAt: w.createdAt.toISOString(),
      })),
    });
  });

  // ---------- POST /v1/watchlist ----------
  app.post("/v1/watchlist", signedLimit, async (req, reply) => {
    const s = await signed(req, reply, ["add-watch-address"]);
    if (!s) return reply;
    const { db: d, msg } = s;
    if (msg.channel.kind !== "address") return reply.code(400).send({ error: "invalid_channel", message: "channel must be address:<bitcoin or evm address>." });
    const raw = msg.channel.target;
    let entry: { kind: "btc" | "evm"; address: string };
    if (isAddress(raw, { strict: false })) entry = { kind: "evm", address: raw.toLowerCase() };
    else {
      const det = raw.length <= 140 ? detectBtcAddressType(raw) : null;
      if (!det) return reply.code(400).send({ error: "invalid_address", message: "Expected a Bitcoin mainnet address, a hex public key or an EVM address." });
      entry = { kind: "btc", address: det.normalized };
    }
    const [ent] = await d
      .select({ paidUntil: entitlements.paidUntil })
      .from(entitlements)
      .where(and(eq(entitlements.account, msg.account), eq(entitlements.product, PRODUCT.SCAN_WATCH_SLOT)));
    const slots = scanSlots(ent?.paidUntil ?? null, Math.floor(now() / 1000)).count;
    const have = await d.select({ id: watchlist.id, address: watchlist.address }).from(watchlist).where(eq(watchlist.account, msg.account));
    const dup = have.find((h) => h.address === entry.address);
    if (dup) return reply.code(200).send({ ok: true, duplicate: true, id: dup.id });
    if (have.length >= slots) {
      return reply.code(403).send({ error: "no_free_slot", message: slots ? "Every active scan slot is in use. Remove an address or buy another slot." : "Watching an address needs an active scan watch slot." });
    }
    const id = randomUUID();
    await d.insert(watchlist).values({ id, account: msg.account, ...entry }).onConflictDoNothing();
    return reply.code(201).send({ ok: true, id, kind: entry.kind, address: maskAddress(entry.address), slots, used: have.length + 1 });
  });

  // ---------- DELETE /v1/watchlist ----------
  app.delete("/v1/watchlist", signedLimit, async (req, reply) => {
    const s = await signed(req, reply, ["remove-watch-address"]);
    if (!s) return reply;
    const { db: d, msg } = s;
    if (msg.channel.kind !== "address") return reply.code(400).send({ error: "invalid_channel", message: "channel must be address:<address or watchlist id>." });
    const raw = msg.channel.target;
    const norm = isAddress(raw, { strict: false }) ? raw.toLowerCase() : (detectBtcAddressType(raw)?.normalized ?? raw);
    const removed = await d
      .delete(watchlist)
      .where(and(eq(watchlist.account, msg.account), or(eq(watchlist.address, norm), eq(watchlist.id, raw))))
      .returning({ id: watchlist.id });
    return reply.send({ ok: true, removed: removed.length });
  });

  // ---------- POST /v1/watch/test ----------
  app.post("/v1/watch/test", signedLimit, async (req, reply) => {
    const s = await signed(req, reply, ["send-test-alert"]);
    if (!s) return reply;
    const { db: d, msg } = s;
    if (!(await hasAlertEntitlement(d, msg.account))) {
      return reply.code(403).send({ error: "not_entitled", message: "Alerts need an active Exit Watch or scan watch slot for this account." });
    }
    const [recent] = await d
      .select({ n: sql<number>`count(DISTINCT ${alertDeliveries.dedupeKey})::int` })
      .from(alertDeliveries)
      .where(and(eq(alertDeliveries.account, msg.account), eq(alertDeliveries.kind, "test"), gte(alertDeliveries.createdAt, new Date(now() - 3600_000))));
    if ((recent?.n ?? 0) >= env.WATCH_TEST_PER_ACCOUNT_PER_HOUR) {
      return reply.code(429).send({ error: "rate_limited", message: "Too many test alerts for this account in the last hour." });
    }
    const chans = await d
      .select()
      .from(watchChannels)
      .where(and(eq(watchChannels.account, msg.account), eq(watchChannels.status, "active")));
    if (!chans.length) return reply.code(409).send({ error: "no_channels", message: "Add a channel first." });
    const payload = testAlert({ account: msg.account, sentAt: Math.floor(now() / 1000) });
    const rows = chans.map((c) => ({
      id: randomUUID(),
      account: msg.account,
      dedupeKey: `test:${msg.nonce}`,
      channelId: c.id,
      kind: "test",
      payload,
      status: "queued",
      nextAttemptAt: new Date(now()),
      createdAt: new Date(now()),
    }));
    await d.insert(alertDeliveries).values(rows).onConflictDoNothing();
    return reply.code(202).send({ ok: true, queued: rows.length, channels: chans.map(channelView) });
  });

  // ---------- GET /v1/watch/telegram/link?account=0x… ----------
  app.get("/v1/watch/telegram/link", { config: { rateLimit: { max: Math.min(5, env.RATE_LIMIT_PER_MIN), timeWindow: "1 minute" } } }, async (req, reply) => {
    const q = linkQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: "invalid_address", message: "Expected ?account=<0x address>." });
    const missing = watchMissing();
    if (missing.length || !db) return notConfigured(reply, missing);
    const account = q.data.account.toLowerCase() as Address;
    // drop this account's expired, never-used codes, and keep at most 5 outstanding
    await db
      .delete(telegramLinks)
      .where(and(eq(telegramLinks.account, account), isNull(telegramLinks.chatId), lt(telegramLinks.createdAt, new Date(now() - TELEGRAM_CODE_TTL_MS))));
    const open = await db
      .select({ code: telegramLinks.code })
      .from(telegramLinks)
      .where(and(eq(telegramLinks.account, account), isNull(telegramLinks.chatId)))
      .orderBy(asc(telegramLinks.createdAt));
    for (const o of open.slice(0, Math.max(0, open.length - 4))) await db.delete(telegramLinks).where(eq(telegramLinks.code, o.code));
    const code = linkCode();
    await db.insert(telegramLinks).values({ code, account, createdAt: new Date(now()) });
    const w = await watcherInfo(db);
    return reply.header("cache-control", "no-store").send({
      code,
      account,
      expiresAt: new Date(now() + TELEGRAM_CODE_TTL_MS).toISOString(),
      bot: w.telegramBot,
      link: w.telegramBot ? `https://t.me/${w.telegramBot}?start=${code}` : null,
      instruction: `Send /start ${code} to the Qcloak bot in Telegram.`,
      available: w.channels.telegram,
    });
  });
}

declare module "fastify" {
  interface FastifyInstance {
    watcherInfo: () => Promise<{ channels: { webhook: boolean; telegram: boolean; email: boolean }; telegramBot: string | null; watcher: { ok: boolean; stale: boolean; updatedAt: string } | null }>;
  }
}
