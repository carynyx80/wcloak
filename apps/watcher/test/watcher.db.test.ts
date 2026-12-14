import { describe, expect, it, vi } from "vitest";
import { alertDeliveries, entitlements, exits, PRODUCT, telegramLinks, watchChannels, watcherStatus, watchlist, type Db } from "@qcloak/db";
import { memoryDb } from "@qcloak/db/testing";
import { eq } from "drizzle-orm";
import { PermanentError } from "../src/errors.js";
import { createLogger } from "../src/log.js";
import { BACKOFF_MS, MAX_ATTEMPTS, Watcher, type Senders } from "../src/watcher.js";

const log = createLogger("test", true);
const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";
const NOW = 2_000_000_000_000; // ms

async function seed(db: Db, account = A, paidUntil = NOW / 1000 + 86400) {
  await db.insert(entitlements).values({ account, product: PRODUCT.EXIT_WATCH, paidUntil, updatedBlock: 1 });
  await db.insert(watchChannels).values([
    { id: `${account}-w`, account, kind: "webhook", target: "https://hooks.example.com/a", status: "active" },
    { id: `${account}-t`, account, kind: "telegram", target: "4242", status: "active" },
    { id: `${account}-e`, account, kind: "email", target: "me@example.com", status: "active" },
  ]);
  await db.insert(exits).values({
    account,
    nonce: 7,
    to: B,
    unlockAt: NOW / 1000 + 3600,
    expiresAt: NOW / 1000 + 7200,
    state: "pending",
    txRequest: "0x" + "12".repeat(32),
    requestBlock: 10,
  });
}

function fakeSenders() {
  const sent: { kind: string; target: string; body: unknown }[] = [];
  const senders: Senders = {
    webhook: vi.fn(async (url: string, json: Record<string, unknown>) => void sent.push({ kind: "webhook", target: url, body: json })),
    telegram: vi.fn(async (chat: string, text: string) => void sent.push({ kind: "telegram", target: chat, body: text })),
    email: vi.fn(async (to: string, subject: string, text: string) => void sent.push({ kind: "email", target: to, body: { subject, text } })),
  };
  return { sent, senders };
}

describe("exit watch", () => {
  it("alerts every channel once per (account, nonce, channel), with the required content", async () => {
    const { db } = await memoryDb();
    await seed(db);
    const { sent, senders } = fakeSenders();
    const w = new Watcher(db, senders, log, { now: () => NOW });
    expect(await w.enqueueExitAlerts()).toBe(3);
    expect(await w.enqueueExitAlerts()).toBe(0); // dedupe
    await w.processDeliveries();
    await w.enqueueExitAlerts();
    await w.processDeliveries();
    expect(sent.map((s) => s.kind).sort()).toEqual(["email", "telegram", "webhook"]);
    const tg = sent.find((s) => s.kind === "telegram")!.body as string;
    expect(tg).toContain(A);
    expect(tg).toContain("Exit nonce: 7");
    expect(tg).toMatch(/Unlocks: .* UTC/);
    expect(tg).toMatch(/Expires: .* UTC/);
    expect(tg).toContain("https://www.qcloak.xyz/vault");
    expect(tg).toContain("If this was not you, cancel now with your one time key.");
    const hook = sent.find((s) => s.kind === "webhook")!.body as Record<string, unknown>;
    expect(hook).toMatchObject({ type: "exit_requested", account: A, nonce: 7, cancelUrl: "https://www.qcloak.xyz/vault" });
    const rows = await db.select().from(alertDeliveries);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.status === "sent" && r.dedupeKey === "exit:7")).toBe(true);
  });

  it("re-inserted exit rows (indexer refold / reorg replay) do not alert twice", async () => {
    const { db } = await memoryDb();
    await seed(db);
    const { sent, senders } = fakeSenders();
    const w = new Watcher(db, senders, log, { now: () => NOW });
    await w.enqueueExitAlerts();
    await w.processDeliveries();
    const [x] = await db.select().from(exits);
    await db.delete(exits);
    await db.insert(exits).values(x!);
    await w.enqueueExitAlerts();
    await w.processDeliveries();
    expect(sent).toHaveLength(3);
  });

  it("no alert without an active EXIT_WATCH entitlement, or for exits that are no longer pending", async () => {
    const { db } = await memoryDb();
    await seed(db, A, NOW / 1000); // expired exactly now
    await seed(db, B);
    await db.update(exits).set({ state: "cancelled" }).where(eq(exits.account, B));
    const { senders } = fakeSenders();
    const w = new Watcher(db, senders, log, { now: () => NOW });
    expect(await w.enqueueExitAlerts()).toBe(0);
  });

  it("retries with backoff, then fails after MAX_ATTEMPTS; permanent errors fail at once", async () => {
    const { db } = await memoryDb();
    await seed(db);
    const clock = { t: NOW };
    let calls = 0;
    const senders: Senders = {
      webhook: async () => {
        calls++;
        throw new Error("webhook answered 503");
      },
      telegram: async () => {
        throw new PermanentError("telegram sendMessage answered 403");
      },
      email: async () => {},
    };
    const w = new Watcher(db, senders, log, { now: () => clock.t });
    await w.enqueueExitAlerts();
    await w.processDeliveries();
    const get = async (id: string) => (await db.select().from(alertDeliveries).where(eq(alertDeliveries.channelId, id)))[0]!;
    expect(await get(`${A}-t`)).toMatchObject({ status: "failed", attempts: 1 });
    expect(await get(`${A}-e`)).toMatchObject({ status: "sent" });
    let hook = await get(`${A}-w`);
    expect(hook).toMatchObject({ status: "queued", attempts: 1 });
    expect(hook.nextAttemptAt.getTime()).toBe(NOW + BACKOFF_MS[0]!);
    // not due yet
    await w.processDeliveries();
    expect(calls).toBe(1);
    for (let i = 0; i < MAX_ATTEMPTS + 2; i++) {
      clock.t += 3 * 3600_000;
      await w.processDeliveries();
    }
    hook = await get(`${A}-w`);
    expect(hook).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
    expect(calls).toBe(MAX_ATTEMPTS);
  });

  it("a channel without its secret is reported unavailable and fails instead of looping", async () => {
    const { db } = await memoryDb();
    await seed(db);
    const w = new Watcher(db, { webhook: async () => {} }, log, { now: () => NOW });
    await w.enqueueExitAlerts();
    await w.processDeliveries();
    const rows = await db.select().from(alertDeliveries);
    expect(rows.find((r) => r.channelId === `${A}-e`)).toMatchObject({ status: "failed", lastError: expect.stringMatching(/unavailable/) });
    expect(rows.find((r) => r.channelId === `${A}-w`)).toMatchObject({ status: "sent" });
  });

  it("recover() re-queues deliveries left in sending", async () => {
    const { db } = await memoryDb();
    await seed(db);
    const w = new Watcher(db, fakeSenders().senders, log, { now: () => NOW });
    await w.enqueueExitAlerts();
    await db.update(alertDeliveries).set({ status: "sending" });
    await w.recover();
    expect((await db.select().from(alertDeliveries)).every((r) => r.status === "queued")).toBe(true);
  });
});

describe("scan watchlist", () => {
  it("records a baseline, alerts on change only, and ignores accounts without an active slot", async () => {
    const { db } = await memoryDb();
    await db.insert(entitlements).values({ account: A, product: PRODUCT.SCAN_WATCH_SLOT, paidUntil: NOW / 1000 + 86400, updatedBlock: 1 });
    await db.insert(watchChannels).values({ id: "c1", account: A, kind: "webhook", target: "https://hooks.example.com/a", status: "active" });
    await db.insert(watchlist).values([
      { id: "w1", account: A, kind: "evm", address: "0x00000000000000000000000000000000000000ee", createdAt: new Date(1) },
      { id: "w2", account: A, kind: "evm", address: "0x00000000000000000000000000000000000000ef", createdAt: new Date(2) }, // beyond the slot count
      { id: "w3", account: B, kind: "btc", address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }, // B has no slot
    ]);
    let verdict: "hidden" | "exposed" = "hidden";
    const source = { verdictOf: vi.fn(async () => verdict) };
    const { sent, senders } = fakeSenders();
    const clock = { t: NOW };
    const w = new Watcher(db, senders, log, { now: () => clock.t });
    await w.runScanChecks(source);
    expect(source.verdictOf).toHaveBeenCalledTimes(1);
    expect((await db.select().from(watchlist).where(eq(watchlist.id, "w1")))[0]!.lastVerdict).toBe("hidden");
    expect(await db.select().from(alertDeliveries)).toHaveLength(0);

    clock.t += 600_000;
    await w.runScanChecks(source); // unchanged
    expect(await db.select().from(alertDeliveries)).toHaveLength(0);

    verdict = "exposed";
    clock.t += 600_000;
    await w.runScanChecks(source);
    await w.processDeliveries();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({ type: "scan_verdict_changed", from: "hidden", to: "exposed" });
  });

  it("check errors are recorded and do not change the verdict", async () => {
    const { db } = await memoryDb();
    await db.insert(entitlements).values({ account: A, product: PRODUCT.SCAN_WATCH_SLOT, paidUntil: NOW / 1000 + 100, updatedBlock: 1 });
    await db.insert(watchlist).values({ id: "w1", account: A, kind: "evm", address: "0x00000000000000000000000000000000000000ee", lastVerdict: "hidden" });
    const w = new Watcher(db, {}, log, { now: () => NOW });
    await w.runScanChecks({ verdictOf: async () => { throw new Error("rpc down"); } });
    expect((await db.select().from(watchlist))[0]).toMatchObject({ lastVerdict: "hidden", lastError: "rpc down" });
  });
});

describe("telegram linking", () => {
  it("binds a fresh code once, activates the pending channel, rejects unknown/expired codes; /stop opts out", async () => {
    const { db } = await memoryDb();
    await db.insert(telegramLinks).values([
      { code: "FRESHCODE", account: A, createdAt: new Date(NOW - 60_000) },
      { code: "OLDCODE12", account: A, createdAt: new Date(NOW - 31 * 60_000) },
    ]);
    await db.insert(watchChannels).values({ id: "p1", account: A, kind: "telegram", target: "pending:FRESHCODE", status: "pending", linkCode: "FRESHCODE" });
    const w = new Watcher(db, {}, log, { now: () => NOW });
    expect(await w.bindTelegram("FRESHCODE", "555")).toBe("linked");
    expect(await w.bindTelegram("FRESHCODE", "555")).toBe("linked"); // idempotent for the same chat
    expect(await w.bindTelegram("FRESHCODE", "666")).toBe("unknown"); // cannot be re-bound by another chat
    expect(await w.bindTelegram("OLDCODE12", "555")).toBe("unknown");
    expect(await w.bindTelegram("NOPE0000", "555")).toBe("unknown");
    expect((await db.select().from(watchChannels))[0]).toMatchObject({ target: "555", status: "active" });
    expect(await w.unlinkTelegramChat("555")).toBe(1);
    expect(await db.select().from(watchChannels)).toHaveLength(0);
  });
});

describe("heartbeat", () => {
  it("writes channel availability for the api", async () => {
    const { db } = await memoryDb();
    const w = new Watcher(db, {}, log, { now: () => NOW });
    await w.heartbeat({ webhook: true, telegram: false, email: true }, "QcloakBot", true);
    await w.heartbeat({ webhook: true, telegram: true, email: true }, "QcloakBot", true);
    const rows = await db.select().from(watcherStatus);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.channels).toEqual({ webhook: true, telegram: true, email: true });
  });
});
