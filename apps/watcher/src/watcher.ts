/**
 * Watcher core: turns indexed exits into alerts for accounts with an active EXIT_WATCH entitlement,
 * re-checks scan watchlists, and delivers queued alerts with retries. Every channel row is an
 * explicit opt-in made with a signed message (apps/api). Targets are never logged.
 */
import { randomUUID } from "node:crypto";
import {
  alertDeliveries,
  entitlements,
  exitAlert,
  exits,
  PRODUCT,
  scanAlert,
  scanSlots,
  telegramLinks,
  watchChannels,
  watcherStatus,
  watchlist,
  type AlertPayload,
  type Db,
} from "@qcloak/db";
import type { Verdict } from "@qcloak/scan";
import { and, asc, eq, gt, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { errText, isPermanent, PermanentError } from "./errors.js";
import type { Logger } from "./log.js";

/** Same TTL the api gives unbound link codes. */
export const TELEGRAM_CODE_TTL_MS = 30 * 60_000;
/** Delay before attempt n+1 (attempt 1 is immediate). After the last, the delivery is failed. */
export const BACKOFF_MS = [30_000, 120_000, 600_000, 1_800_000, 7_200_000];
export const MAX_ATTEMPTS = BACKOFF_MS.length + 1;

export interface Senders {
  webhook?: (url: string, json: Record<string, unknown>) => Promise<void>;
  telegram?: (chatId: string, text: string) => Promise<void>;
  email?: (to: string, subject: string, text: string) => Promise<void>;
}

export interface VerdictSource {
  verdictOf(kind: "btc" | "evm", address: string): Promise<Verdict>;
}

export interface WatcherStats {
  exitsQueued: number;
  sent: number;
  failed: number;
  retried: number;
  scanChecks: number;
  scanChanges: number;
  lastExitScanAt: string | null;
  lastScanRunAt: string | null;
  lastDeliveryAt: string | null;
}

export class Watcher {
  readonly stats: WatcherStats = {
    exitsQueued: 0,
    sent: 0,
    failed: 0,
    retried: 0,
    scanChecks: 0,
    scanChanges: 0,
    lastExitScanAt: null,
    lastScanRunAt: null,
    lastDeliveryAt: null,
  };
  private readonly now: () => number;

  constructor(
    private readonly db: Db,
    private readonly senders: Senders,
    private readonly log: Logger,
    opts: { now?: () => number } = {},
  ) {
    this.now = opts.now ?? Date.now;
  }

  private nowSec() {
    return Math.floor(this.now() / 1000);
  }

  /** A delivery left in "sending" by a crash goes back to the queue (at-least-once). */
  async recover(): Promise<void> {
    await this.db.update(alertDeliveries).set({ status: "queued" }).where(eq(alertDeliveries.status, "sending"));
  }

  /**
   * Queues one alert per (account, exit nonce, channel) for every pending, unexpired exit of an
   * account with an active EXIT_WATCH entitlement. The unique index makes this idempotent, so a
   * re-run, a restart or a reorg that re-inserts the same exit never alerts twice.
   */
  async enqueueExitAlerts(): Promise<number> {
    const nowSec = this.nowSec();
    const rows = await this.db
      .select({
        account: exits.account,
        nonce: exits.nonce,
        unlockAt: exits.unlockAt,
        expiresAt: exits.expiresAt,
        txRequest: exits.txRequest,
        channelId: watchChannels.id,
      })
      .from(exits)
      .innerJoin(
        entitlements,
        and(eq(entitlements.account, exits.account), eq(entitlements.product, PRODUCT.EXIT_WATCH), gt(entitlements.paidUntil, nowSec)),
      )
      .innerJoin(watchChannels, and(eq(watchChannels.account, exits.account), eq(watchChannels.status, "active")))
      .where(and(eq(exits.state, "pending"), gt(exits.expiresAt, nowSec)));
    let queued = 0;
    for (const r of rows) {
      const ins = await this.db
        .insert(alertDeliveries)
        .values({
          id: randomUUID(),
          account: r.account,
          dedupeKey: `exit:${r.nonce}`,
          channelId: r.channelId,
          kind: "exit",
          payload: exitAlert(r),
          status: "queued",
          nextAttemptAt: new Date(this.now()),
          createdAt: new Date(this.now()),
        })
        .onConflictDoNothing()
        .returning({ id: alertDeliveries.id });
      queued += ins.length;
    }
    if (queued) this.log.info("exit alerts queued", { count: queued });
    this.stats.exitsQueued += queued;
    this.stats.lastExitScanAt = new Date(this.now()).toISOString();
    return queued;
  }

  /** Sends due deliveries. Retries with backoff; permanent errors fail at once. */
  async processDeliveries(batch = 20): Promise<void> {
    const due = await this.db
      .select()
      .from(alertDeliveries)
      .where(and(eq(alertDeliveries.status, "queued"), lte(alertDeliveries.nextAttemptAt, new Date(this.now()))))
      .orderBy(asc(alertDeliveries.nextAttemptAt))
      .limit(batch);
    for (const d of due) {
      const claimed = await this.db
        .update(alertDeliveries)
        .set({ status: "sending" })
        .where(and(eq(alertDeliveries.id, d.id), eq(alertDeliveries.status, "queued")))
        .returning({ id: alertDeliveries.id });
      if (!claimed.length) continue;
      const attempts = d.attempts + 1;
      try {
        const [ch] = await this.db.select().from(watchChannels).where(eq(watchChannels.id, d.channelId));
        if (!ch || ch.account !== d.account) throw new PermanentError("channel removed");
        if (ch.status !== "active") throw new Error("channel not active yet");
        await this.send(ch.kind, ch.target, d.payload);
        await this.db
          .update(alertDeliveries)
          .set({ status: "sent", attempts, sentAt: new Date(this.now()), lastError: null })
          .where(eq(alertDeliveries.id, d.id));
        this.stats.sent++;
        this.stats.lastDeliveryAt = new Date(this.now()).toISOString();
        this.log.info("alert delivered", { kind: d.kind, channel: ch.kind, attempts });
      } catch (err) {
        const permanent = isPermanent(err) || attempts >= MAX_ATTEMPTS;
        await this.db
          .update(alertDeliveries)
          .set({
            status: permanent ? "failed" : "queued",
            attempts,
            lastError: errText(err),
            nextAttemptAt: new Date(this.now() + (BACKOFF_MS[attempts - 1] ?? BACKOFF_MS[BACKOFF_MS.length - 1]!)),
          })
          .where(eq(alertDeliveries.id, d.id));
        if (permanent) this.stats.failed++;
        else this.stats.retried++;
        // errText never contains targets: senders only report status codes / reasons
        this.log.warn(permanent ? "alert delivery failed" : "alert delivery will retry", { kind: d.kind, attempts, error: errText(err) });
      }
    }
  }

  private async send(kind: string, target: string, p: AlertPayload): Promise<void> {
    if (kind === "webhook") {
      if (!this.senders.webhook) throw new PermanentError("webhook channel unavailable");
      return this.senders.webhook(target, p.json);
    }
    if (kind === "telegram") {
      if (!this.senders.telegram) throw new PermanentError("telegram channel unavailable (no bot token)");
      return this.senders.telegram(target, p.text);
    }
    if (kind === "email") {
      if (!this.senders.email) throw new PermanentError("email channel unavailable (no email key)");
      return this.senders.email(target, p.subject, p.text);
    }
    throw new PermanentError(`unknown channel kind ${kind}`);
  }

  /**
   * Re-checks every watched address of accounts with an active scan slot (oldest entries first,
   * up to the slot count) and queues an alert when the verdict changes. The first check only
   * records a baseline.
   */
  async runScanChecks(source: VerdictSource, concurrency = 4): Promise<void> {
    const nowSec = this.nowSec();
    const ents = await this.db
      .select()
      .from(entitlements)
      .where(and(eq(entitlements.product, PRODUCT.SCAN_WATCH_SLOT), gt(entitlements.paidUntil, nowSec)));
    const work: (typeof watchlist.$inferSelect)[] = [];
    for (const e of ents) {
      const slots = scanSlots(e.paidUntil, nowSec).count;
      const rows = await this.db.select().from(watchlist).where(eq(watchlist.account, e.account)).orderBy(asc(watchlist.createdAt)).limit(slots);
      work.push(...rows);
    }
    let i = 0;
    const worker = async () => {
      while (i < work.length) {
        const w = work[i++]!;
        await this.checkOne(source, w);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, work.length) }, worker));
    this.stats.lastScanRunAt = new Date(this.now()).toISOString();
  }

  private async checkOne(source: VerdictSource, w: typeof watchlist.$inferSelect): Promise<void> {
    const checkedAt = new Date(this.now());
    this.stats.scanChecks++;
    let verdict: Verdict;
    try {
      verdict = await source.verdictOf(w.kind as "btc" | "evm", w.address);
    } catch (err) {
      await this.db.update(watchlist).set({ lastCheckedAt: checkedAt, lastError: errText(err) }).where(eq(watchlist.id, w.id));
      return;
    }
    if (w.lastVerdict && w.lastVerdict !== verdict) {
      const chans = await this.db
        .select({ id: watchChannels.id })
        .from(watchChannels)
        .where(and(eq(watchChannels.account, w.account), eq(watchChannels.status, "active")));
      const sec = Math.floor(checkedAt.getTime() / 1000);
      const payload = scanAlert({ account: w.account, address: w.address, kind: w.kind, from: w.lastVerdict, to: verdict, checkedAt: sec });
      if (chans.length) {
        await this.db
          .insert(alertDeliveries)
          .values(
            chans.map((c) => ({
              id: randomUUID(),
              account: w.account,
              dedupeKey: `scan:${w.id}:${sec}`,
              channelId: c.id,
              kind: "scan",
              payload,
              status: "queued",
              nextAttemptAt: checkedAt,
              createdAt: checkedAt,
            })),
          )
          .onConflictDoNothing();
      }
      this.stats.scanChanges++;
      this.log.info("scan verdict changed", { to: verdict, channels: chans.length });
    }
    await this.db.update(watchlist).set({ lastVerdict: verdict, lastCheckedAt: checkedAt, lastError: null }).where(eq(watchlist.id, w.id));
  }

  /** Binds a chat to a link code seen in "/start <code>"; activates pending Telegram channels. */
  async bindTelegram(code: string, chatId: string): Promise<"linked" | "unknown"> {
    const fresh = new Date(this.now() - TELEGRAM_CODE_TTL_MS);
    const bound = await this.db
      .update(telegramLinks)
      .set({ chatId, boundAt: new Date(this.now()) })
      .where(and(eq(telegramLinks.code, code), isNull(telegramLinks.chatId), gt(telegramLinks.createdAt, fresh)))
      .returning({ account: telegramLinks.account });
    if (!bound.length) {
      // already bound to this same chat counts as linked (user pressed start twice)
      const [l] = await this.db.select().from(telegramLinks).where(eq(telegramLinks.code, code));
      return l?.chatId === chatId ? "linked" : "unknown";
    }
    const account = bound[0]!.account;
    const pending = await this.db
      .select()
      .from(watchChannels)
      .where(and(eq(watchChannels.linkCode, code), eq(watchChannels.status, "pending"), eq(watchChannels.account, account)));
    for (const p of pending) {
      const [dup] = await this.db
        .select({ id: watchChannels.id })
        .from(watchChannels)
        .where(and(eq(watchChannels.account, account), eq(watchChannels.kind, "telegram"), eq(watchChannels.target, chatId)));
      if (dup) await this.db.delete(watchChannels).where(eq(watchChannels.id, p.id));
      else await this.db.update(watchChannels).set({ target: chatId, status: "active", updatedAt: new Date(this.now()) }).where(eq(watchChannels.id, p.id));
    }
    this.log.info("telegram chat linked", { channelsActivated: pending.length });
    return "linked";
  }

  /** "/stop" from a chat: opt that chat out of every account. */
  async unlinkTelegramChat(chatId: string): Promise<number> {
    const removed = await this.db
      .delete(watchChannels)
      .where(and(eq(watchChannels.kind, "telegram"), eq(watchChannels.target, chatId)))
      .returning({ id: watchChannels.id });
    if (removed.length) {
      await this.db
        .delete(alertDeliveries)
        .where(and(inArray(alertDeliveries.channelId, removed.map((r) => r.id)), eq(alertDeliveries.status, "queued")));
    }
    return removed.length;
  }

  async heartbeat(channels: { webhook: boolean; telegram: boolean; email: boolean }, telegramBot: string | null, ok: boolean): Promise<void> {
    const row = { id: "watcher", channels, telegramBot, ok, updatedAt: new Date(this.now()) };
    await this.db.insert(watcherStatus).values(row).onConflictDoUpdate({ target: watcherStatus.id, set: row });
  }

  async queueDepth(): Promise<number> {
    const [r] = await this.db.select({ n: sql<number>`count(*)::int` }).from(alertDeliveries).where(eq(alertDeliveries.status, "queued"));
    return Number(r?.n ?? 0);
  }

  /** Housekeeping: old finished deliveries and stale unbound link codes. */
  async prune(): Promise<void> {
    await this.db
      .delete(alertDeliveries)
      .where(and(inArray(alertDeliveries.status, ["sent", "failed"]), lt(alertDeliveries.createdAt, new Date(this.now() - 30 * 86400_000))));
    await this.db.delete(telegramLinks).where(and(isNull(telegramLinks.chatId), lt(telegramLinks.createdAt, new Date(this.now() - 2 * TELEGRAM_CODE_TTL_MS))));
  }
}
