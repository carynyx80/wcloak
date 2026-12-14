import { afterEach, describe, expect, it } from "vitest";
import { qcloakCreditsAbi } from "@qcloak/abi";
import {
  alertDeliveries,
  buybacks,
  creditsPurchases,
  entitlements,
  PRODUCT,
  telegramLinks,
  tips,
  watchChannels,
  watcherStatus,
  watchlist,
  watchNonces,
  type Db,
} from "@qcloak/db";
import { memoryDb } from "@qcloak/db/testing";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { createPublicClient, custom, decodeFunctionData, encodeFunctionResult, erc20Abi, type PublicClient } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildApp } from "../src/app.js";
import { BtcScanner } from "../src/btc.js";
import { envSchema } from "../src/env.js";
import { createLogger } from "../src/log.js";
import { parseAlertMessage } from "../src/signed.js";

const log = createLogger("test", true);
const TOKEN = "0x00000000000000000000000000000000000000d1";
const CREDITS = "0x00000000000000000000000000000000000000d2";
const TIPJAR = "0x00000000000000000000000000000000000000d3";
const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
const NOW_SEC = NOW / 1000;

const alice = privateKeyToAccount(generatePrivateKey());
const mallory = privateKeyToAccount(generatePrivateKey());
const ALICE = alice.address.toLowerCase();

let n = 0;
function message(o: { action: string; account?: string; channel: string; nonce?: string; issued?: number }) {
  return [
    "Qcloak alerts",
    `action: ${o.action}`,
    `account: ${o.account ?? alice.address}`,
    `channel: ${o.channel}`,
    `nonce: ${o.nonce ?? `nonce${(++n).toString().padStart(8, "0")}`}`,
    `issued: ${new Date(o.issued ?? NOW - 30_000).toISOString()}`,
  ].join("\n");
}
async function signed(o: Parameters<typeof message>[0], signer = alice) {
  const msg = message(o);
  return { message: msg, signature: await signer.signMessage({ message: msg }) };
}

function chain(): { client: PublicClient; calls: string[] } {
  const calls: string[] = [];
  const client = createPublicClient({
    transport: custom({
      async request({ method, params }: { method: string; params?: unknown }) {
        if (method === "eth_chainId") return "0x1237";
        if (method !== "eth_call") throw new Error(method);
        const [{ to, data }] = params as [{ to: string; data: `0x${string}` }];
        if (to.toLowerCase() === CREDITS) {
          const c = decodeFunctionData({ abi: qcloakCreditsAbi, data });
          calls.push(c.functionName);
          if (c.functionName === "priceOf") {
            const p = Number((c.args as readonly unknown[])[0]);
            return encodeFunctionResult({ abi: qcloakCreditsAbi, functionName: "priceOf", result: BigInt(p) * 10n ** 18n });
          }
        }
        if (to.toLowerCase() === TOKEN) {
          calls.push("totalSupply");
          return encodeFunctionResult({ abi: erc20Abi, functionName: "totalSupply", result: 10n ** 27n });
        }
        throw new Error("unexpected call");
      },
    }),
  });
  return { client, calls };
}

const btc = new BtcScanner({ baseUrl: "https://btc.example/api", fetchImpl: (async () => new Response("x", { status: 500 })) as unknown as typeof fetch });

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

async function setup(envOver: Record<string, string> = {}, withDb = true) {
  const db = withDb ? (await memoryDb()).db : null;
  const { client, calls } = chain();
  app = await buildApp({
    env: envSchema.parse({
      CORS_ORIGIN: "https://app.example",
      RATE_LIMIT_PER_MIN: "1000",
      DATABASE_URL: withDb ? "postgres://x@localhost/x" : "",
      QCLOAK_TOKEN_ADDRESS: TOKEN,
      CREDITS_ADDRESS: CREDITS,
      TIPJAR_ADDRESS: TIPJAR,
      ...envOver,
    }),
    db,
    client,
    rpcs: [],
    btc,
    log,
    now: () => NOW,
  });
  return { db: db as Db, calls };
}

const entitle = (db: Db, product: number, paidUntil = NOW_SEC + 86400, account = ALICE) =>
  db.insert(entitlements).values({ account, product, paidUntil, updatedBlock: 1 });

describe("GET /v1/token", () => {
  it("answers configured:false (200) when token/credits are unset", async () => {
    await setup({ QCLOAK_TOKEN_ADDRESS: "", CREDITS_ADDRESS: "", TIPJAR_ADDRESS: "" }, false);
    const r = await app!.inject("/v1/token");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      configured: false,
      token: null,
      credits: null,
      tipjar: null,
      tradeUrl: null,
      prices: { 1: null, 2: null, 3: null },
      totalBurned: null,
      tipsWei: null,
      buybacks: [],
      channels: { webhook: false, telegram: false, email: false },
    });
  });

  it("reads prices + supply from chain, burned/tips from the index; caches 30 s", async () => {
    const { db, calls } = await setup({ TOKEN_TRADE_URL: "https://ponsfamily.com/t/x" });
    await db.insert(creditsPurchases).values([
      { txHash: "0x1", logIndex: 0, buyer: ALICE, beneficiary: ALICE, product: 1, units: 1, amount: "100", validFrom: 1, validUntil: 2, block: 1 },
      { txHash: "0x2", logIndex: 0, buyer: ALICE, beneficiary: ALICE, product: 2, units: 1, amount: "250", validFrom: 1, validUntil: 2, block: 2 },
    ]);
    await db.insert(buybacks).values({ txHash: "0x3", logIndex: 0, ethIn: "7", tokenOut: "1000", minOut: "900", block: 3 });
    await db.insert(tips).values({ txHash: "0x4", logIndex: 0, sender: ALICE, forAccount: ALICE, amount: "7", block: 3 });
    await db.insert(watcherStatus).values({ id: "watcher", channels: { webhook: true, telegram: true, email: false }, telegramBot: "QcloakBot", ok: true, updatedAt: new Date(NOW - 10_000) });
    const r = (await app!.inject("/v1/token")).json();
    expect(r).toMatchObject({
      configured: true,
      token: TOKEN,
      credits: CREDITS,
      tipjar: TIPJAR,
      tradeUrl: "https://ponsfamily.com/t/x",
      prices: { 1: "1000000000000000000", 2: "2000000000000000000", 3: "3000000000000000000" },
      supply: "1000000000000000000000000000",
      totalBurned: "1350",
      burnedViaCredits: "350",
      burnedViaTipJar: "1000",
      tipsWei: "7",
      buybacks: [{ txHash: "0x3", block: 3, ethIn: "7", tokenOut: "1000", minOut: "900" }],
      channels: { webhook: true, telegram: true, email: false },
      telegramBot: "QcloakBot",
    });
    const before = calls.length;
    await app!.inject("/v1/token");
    expect(calls.length).toBe(before);
  });

  it("works without a tip jar (optional)", async () => {
    await setup({ TIPJAR_ADDRESS: "" });
    const r = (await app!.inject("/v1/token")).json();
    expect(r).toMatchObject({ configured: true, tipjar: null, burnedViaTipJar: null, tipsWei: null, totalBurned: "0", buybacks: [] });
  });

  it("accepts TOKEN_ADDRESS as an alias", async () => {
    await setup({ QCLOAK_TOKEN_ADDRESS: "", TOKEN_ADDRESS: TOKEN });
    expect((await app!.inject("/v1/token")).json()).toMatchObject({ configured: true, token: TOKEN });
  });
});

describe("GET /v1/entitlements/:address", () => {
  it("503 until configured", async () => {
    await setup({ CREDITS_ADDRESS: "" });
    expect((await app!.inject(`/v1/entitlements/${ALICE}`)).statusCode).toBe(503);
  });
  it("reports active / expired and scan slots", async () => {
    const { db } = await setup();
    await entitle(db, PRODUCT.EXIT_WATCH, NOW_SEC + 10);
    await entitle(db, PRODUCT.RELAY_PRIORITY, NOW_SEC); // expires exactly now: inactive
    await entitle(db, PRODUCT.SCAN_WATCH_SLOT, NOW_SEC + 99);
    const r = await app!.inject(`/v1/entitlements/${alice.address}`);
    expect(r.json()).toMatchObject({
      exitWatch: { active: true, paidUntil: NOW_SEC + 10 },
      relayPriority: { active: false, paidUntil: NOW_SEC },
      scanSlots: { count: 1, paidUntil: [NOW_SEC + 99] },
    });
    const none = (await app!.inject("/v1/entitlements/0x00000000000000000000000000000000000000ff")).json();
    expect(none).toMatchObject({ exitWatch: { active: false, paidUntil: null }, scanSlots: { count: 0, paidUntil: [] } });
    expect((await app!.inject("/v1/entitlements/nope")).statusCode).toBe(400);
  });
});

describe("signed messages", () => {
  const sub = (body: unknown) => app!.inject({ method: "POST", url: "/v1/watch/subscribe", payload: body as object });

  it("parses the spec format strictly", () => {
    const m = parseAlertMessage(message({ action: "subscribe-exit-watch", channel: "webhook:https://h.example.com/a:b" }));
    expect(m).toMatchObject({ action: "subscribe-exit-watch", account: ALICE, channel: { kind: "webhook", target: "https://h.example.com/a:b" } });
    expect(parseAlertMessage("Qcloak alerts\naction: x")).toBeNull();
    expect(parseAlertMessage(message({ action: "drain-vault", channel: "a:b" }))).toBeNull();
    expect(parseAlertMessage(message({ action: "send-test-alert", channel: "a:b", nonce: "short" }))).toBeNull();
  });

  it("valid signature subscribes; the same nonce cannot be replayed", async () => {
    const { db } = await setup();
    await entitle(db, PRODUCT.EXIT_WATCH);
    const body = await signed({ action: "subscribe-exit-watch", channel: "webhook:https://hooks.example.com/secret-path" });
    const r = await sub(body);
    expect(r.statusCode).toBe(201);
    expect(r.json().channel).toMatchObject({ kind: "webhook", target: "https://*.example.com/***", status: "active" });
    const again = await sub(body);
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe("nonce_used");
    expect(await db.select().from(watchChannels)).toHaveLength(1);
  });

  it("rejects a signature from another key (wrong account) without consuming the nonce", async () => {
    const { db } = await setup();
    await entitle(db, PRODUCT.EXIT_WATCH);
    const r = await sub(await signed({ action: "subscribe-exit-watch", channel: "email:a@example.com", nonce: "noncewrong1" }, mallory));
    expect(r.statusCode).toBe(401);
    expect(r.json().error).toBe("bad_signature");
    expect(await db.select().from(watchNonces)).toHaveLength(0);
    // a tampered message (signature over different text) fails too
    const good = await signed({ action: "subscribe-exit-watch", channel: "email:a@example.com" });
    const tampered = { ...good, message: good.message.replace("a@example.com", "b@example.com") };
    expect((await sub(tampered)).json().error).toBe("bad_signature");
  });

  it("rejects expired (> 10 min) and future-dated messages", async () => {
    const { db } = await setup();
    await entitle(db, PRODUCT.EXIT_WATCH);
    const old = await sub(await signed({ action: "subscribe-exit-watch", channel: "email:a@example.com", issued: NOW - 10 * 60_000 - 1 }));
    expect(old.statusCode).toBe(401);
    expect(old.json().error).toBe("expired");
    const edge = await sub(await signed({ action: "subscribe-exit-watch", channel: "email:a@example.com", issued: NOW - 10 * 60_000 }));
    expect(edge.statusCode).toBe(201);
    const future = await sub(await signed({ action: "subscribe-exit-watch", channel: "email:a@example.com", issued: NOW + 5 * 60_000 }));
    expect(future.json().error).toBe("invalid_issued");
  });

  it("rejects the wrong action for an endpoint and malformed bodies", async () => {
    const { db } = await setup();
    await entitle(db, PRODUCT.EXIT_WATCH);
    const r = await sub(await signed({ action: "send-test-alert", channel: "email:a@example.com" }));
    expect(r.json().error).toBe("wrong_action");
    expect((await sub({ message: "hi" })).json().error).toBe("invalid_body");
    expect((await sub({ message: "hi", signature: "0x12" })).json().error).toBe("invalid_message");
  });

  it("503 not_configured when CREDITS_ADDRESS is unset", async () => {
    await setup({ CREDITS_ADDRESS: "" });
    const r = await sub(await signed({ action: "subscribe-exit-watch", channel: "email:a@example.com" }));
    expect(r.statusCode).toBe(503);
    expect(r.json()).toMatchObject({ error: "not_configured", missing: ["CREDITS_ADDRESS"] });
  });
});

describe("watch channels", () => {
  const post = (url: string, body: unknown, method: "POST" | "DELETE" = "POST") => app!.inject({ method, url, payload: body as object });

  it("needs an active entitlement", async () => {
    await setup();
    const r = await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: "email:a@example.com" }));
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toBe("not_entitled");
  });

  it.each(["http://hooks.example.com/x", "https://localhost/x", "https://127.0.0.1/x", "https://169.254.169.254/latest", "https://10.0.0.1/x", "https://[::1]/"])(
    "refuses SSRF-prone webhook %s",
    async (url) => {
      const { db } = await setup();
      await entitle(db, PRODUCT.EXIT_WATCH);
      const r = await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: `webhook:${url}` }));
      expect(r.statusCode).toBe(400);
      expect(r.json().error).toBe("invalid_channel");
      expect(await db.select().from(watchChannels)).toHaveLength(0);
    },
  );

  it("lists channels with masked targets; unsubscribe by target or id", async () => {
    const { db } = await setup();
    await entitle(db, PRODUCT.EXIT_WATCH);
    await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: "email:Alice.Person@Example.com" }));
    await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: "webhook:https://hooks.example.com/very-secret" }));
    const list = await app!.inject(`/v1/watch/${alice.address}`);
    const raw = list.body;
    expect(raw).not.toContain("alice.person");
    expect(raw).not.toContain("very-secret");
    const chans = list.json().channels as { id: string; kind: string; target: string }[];
    expect(chans.map((c) => c.target).sort()).toEqual(["a***@e***.com", "https://*.example.com/***"]);
    const r1 = await post("/v1/watch/unsubscribe", await signed({ action: "unsubscribe-exit-watch", channel: "email:alice.person@example.com" }));
    expect(r1.json()).toEqual({ ok: true, removed: 1 });
    const hook = chans.find((c) => c.kind === "webhook")!;
    const r2 = await post("/v1/watch/unsubscribe", await signed({ action: "unsubscribe-exit-watch", channel: `webhook:${hook.id}` }));
    expect(r2.json()).toEqual({ ok: true, removed: 1 });
    expect(await db.select().from(watchChannels)).toHaveLength(0);
  });

  it("caps channels per account", async () => {
    const { db } = await setup({ WATCH_MAX_CHANNELS: "1" });
    await entitle(db, PRODUCT.EXIT_WATCH);
    await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: "email:a@example.com" }));
    const r = await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: "email:b@example.com" }));
    expect(r.json().error).toBe("too_many_channels");
  });

  it("telegram: link code, pending channel, active after the bot binds the chat", async () => {
    const { db } = await setup();
    await entitle(db, PRODUCT.EXIT_WATCH);
    await db.insert(watcherStatus).values({ id: "watcher", channels: { webhook: true, telegram: true, email: true }, telegramBot: "QcloakBot", ok: true, updatedAt: new Date(NOW) });
    const link = (await app!.inject(`/v1/watch/telegram/link?account=${alice.address}`)).json();
    expect(link).toMatchObject({ bot: "QcloakBot", available: true });
    expect(link.code).toMatch(/^[A-Z2-9]{10}$/);
    expect(link.link).toBe(`https://t.me/QcloakBot?start=${link.code}`);
    // another account cannot use alice's code
    const stolen = await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", account: mallory.address, channel: `telegram:${link.code}` }, mallory));
    expect(stolen.statusCode).toBe(403); // mallory has no entitlement
    await entitle(db, PRODUCT.EXIT_WATCH, NOW_SEC + 100, mallory.address.toLowerCase());
    const stolen2 = await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", account: mallory.address, channel: `telegram:${link.code}` }, mallory));
    expect(stolen2.json().error).toBe("invalid_link_code");

    const r = await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: `telegram:${link.code}` }));
    expect(r.statusCode).toBe(201);
    expect(r.json().channel).toMatchObject({ kind: "telegram", status: "pending" });
    // the watcher binds the chat (simulated) and a second subscribe resolves to the chat id
    await db.update(telegramLinks).set({ chatId: "987654321", boundAt: new Date(NOW) }).where(eq(telegramLinks.code, link.code));
    await db.update(watchChannels).set({ target: "987654321", status: "active" }).where(eq(watchChannels.linkCode, link.code));
    const list = (await app!.inject(`/v1/watch/${alice.address}`)).json();
    expect(list.channels[0]).toMatchObject({ kind: "telegram", status: "active", target: "chat ***321" });
    const off = await post("/v1/watch/unsubscribe", await signed({ action: "unsubscribe-exit-watch", channel: `telegram:${link.code}` }));
    expect(off.json().removed).toBe(1);
  });

  it("expired telegram link codes are refused", async () => {
    const { db } = await setup();
    await entitle(db, PRODUCT.EXIT_WATCH);
    await db.insert(telegramLinks).values({ code: "OLDCODE234", account: ALICE, createdAt: new Date(NOW - 31 * 60_000) });
    const r = await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: "telegram:OLDCODE234" }));
    expect(r.json().error).toBe("invalid_link_code");
  });

  it("test alert: one per active channel, deduped by nonce, rate limited per account", async () => {
    const { db } = await setup({ WATCH_TEST_PER_ACCOUNT_PER_HOUR: "2" });
    await entitle(db, PRODUCT.EXIT_WATCH);
    expect((await post("/v1/watch/test", await signed({ action: "send-test-alert", channel: "all:*" }))).json().error).toBe("no_channels");
    await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: "email:a@example.com" }));
    await post("/v1/watch/subscribe", await signed({ action: "subscribe-exit-watch", channel: "webhook:https://hooks.example.com/x" }));
    const r = await post("/v1/watch/test", await signed({ action: "send-test-alert", channel: "all:*" }));
    expect(r.statusCode).toBe(202);
    expect(r.json().queued).toBe(2);
    const rows = await db.select().from(alertDeliveries);
    expect(rows.every((d) => d.kind === "test" && d.status === "queued" && d.dedupeKey.startsWith("test:"))).toBe(true);
    expect(rows[0]!.payload.text).toContain(ALICE);
    expect((await post("/v1/watch/test", await signed({ action: "send-test-alert", channel: "all:*" }))).statusCode).toBe(202);
    expect((await post("/v1/watch/test", await signed({ action: "send-test-alert", channel: "all:*" }))).statusCode).toBe(429);
  });
});

describe("watchlist", () => {
  const call = (method: "POST" | "DELETE", body: unknown) => app!.inject({ method, url: "/v1/watchlist", payload: body as object });

  it("limited by active scan slots; validates addresses; removes by address or id", async () => {
    const { db } = await setup();
    const noSlot = await call("POST", await signed({ action: "add-watch-address", channel: "address:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }));
    expect(noSlot.statusCode).toBe(403);
    expect(noSlot.json().error).toBe("no_free_slot");
    await entitle(db, PRODUCT.SCAN_WATCH_SLOT);
    const ok = await call("POST", await signed({ action: "add-watch-address", channel: "address:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }));
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ kind: "btc", slots: 1, used: 1 });
    const dup = await call("POST", await signed({ action: "add-watch-address", channel: "address:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }));
    expect(dup.json()).toMatchObject({ duplicate: true });
    const full = await call("POST", await signed({ action: "add-watch-address", channel: "address:0x00000000000000000000000000000000000000ee" }));
    expect(full.json().error).toBe("no_free_slot");
    const bad = await call("POST", await signed({ action: "add-watch-address", channel: "address:hello" }));
    expect(bad.statusCode).toBe(400);
    const list = (await app!.inject(`/v1/watch/${alice.address}`)).json();
    expect(list.watchlist).toHaveLength(1);
    expect(list.watchlist[0].address).toBe("bc1qar…5mdq");
    const del = await call("DELETE", await signed({ action: "remove-watch-address", channel: "address:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }));
    expect(del.json()).toEqual({ ok: true, removed: 1 });
    expect(await db.select().from(watchlist)).toHaveLength(0);
  });

  it("CORS allows DELETE", async () => {
    await setup();
    const r = await app!.inject({ method: "OPTIONS", url: "/v1/watchlist", headers: { origin: "https://app.example", "access-control-request-method": "DELETE" } });
    expect(r.headers["access-control-allow-methods"]).toContain("DELETE");
  });
});
