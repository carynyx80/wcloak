import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { qcloakVaultAbi } from "@qcloak/abi";
import { entitlements, PRODUCT, relayJobs, relayStatus, cursor, type Db } from "@qcloak/db";
import { memoryDb } from "@qcloak/db/testing";
import {
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeErrorResult,
  encodeFunctionResult,
  type PublicClient,
} from "viem";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { BtcScanner } from "../src/btc.js";
import { envSchema, type Env } from "../src/env.js";
import { createLogger } from "../src/log.js";

const VAULT = "0x00000000000000000000000000000000000000b1";
const ACCOUNT = "0x00000000000000000000000000000000000000aa";
const SIG = "0x" + "ab".repeat(2500);
const BAD_SIG = "0x" + "ee".repeat(2500);
const log = createLogger("test", true);
const f = JSON.parse(readFileSync(new URL("./fixtures/esplora-spent-reused.json", import.meta.url), "utf8"));

/** JSON-RPC test double for the vault: pendingExit(account) = nonce 1; cancelExit reverts BadSignature for BAD_SIG. */
function chainDouble(opts: { pendingNonce?: bigint } = {}): PublicClient {
  return createPublicClient({
    transport: custom({
      async request({ method, params }: { method: string; params?: unknown }) {
        if (method === "eth_blockNumber") return "0x64";
        if (method === "eth_chainId") return "0xb626";
        if (method === "eth_call") {
          const [{ data }] = params as [{ data: `0x${string}` }];
          const call = decodeFunctionData({ abi: qcloakVaultAbi, data });
          if (call.functionName === "pendingExit") {
            const n = opts.pendingNonce ?? 1n;
            return encodeFunctionResult({ abi: qcloakVaultAbi, functionName: "pendingExit", result: [ACCOUNT, n, n === 0n ? 0n : 2_000_000_000n, 2_100_000_000n] });
          }
          if (call.functionName === "cancelExit") {
            if ((call.args as readonly unknown[])[3] === BAD_SIG) {
              throw Object.assign(new Error("execution reverted"), { code: 3, data: encodeErrorResult({ abi: qcloakVaultAbi, errorName: "BadSignature" }) });
            }
            return "0x";
          }
        }
        throw new Error(`unexpected rpc ${method}`);
      },
    }),
  });
}

function env(over: Record<string, string> = {}): Env {
  return envSchema.parse({ CORS_ORIGIN: "https://app.example", RATE_LIMIT_PER_MIN: "100", ...over });
}

function btcDouble() {
  return new BtcScanner({
    baseUrl: "https://btc.example/api",
    fetchImpl: (async (url: string) => {
      const p = url.replace("https://btc.example/api", "");
      if (p === `/address/${f.address}`) return Response.json(f.info);
      if (p === `/address/${f.address}/txs`) return Response.json(f.txs);
      return new Response("bad", { status: 400 });
    }) as unknown as typeof fetch,
  });
}

let app: FastifyInstance | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});

describe("api with nothing configured", () => {
  it("healthz and scan work; db/chain endpoints answer 503 not_configured", async () => {
    app = await buildApp({ env: env(), db: null, client: null, rpcs: [], btc: btcDouble(), log });
    expect((await app.inject("/healthz")).json()).toMatchObject({ ok: true, configured: { database: false, vault: false } });
    const status = await app.inject("/v1/status");
    expect(status.statusCode).toBe(200);
    expect(status.json()).toMatchObject({ chainHead: null, indexedBlock: null, configured: { database: false, rpc: false } });
    const acct = await app.inject(`/v1/accounts/${ACCOUNT}`);
    expect(acct.statusCode).toBe(503);
    expect(acct.json()).toMatchObject({ error: "not_configured" });
    const relay = await app.inject({ method: "POST", url: "/v1/relay/cancel", payload: { account: ACCOUNT, nonce: "1", leaf: 1, sig: SIG } });
    expect(relay.statusCode).toBe(503);
    expect(relay.json().missing).toEqual(["DATABASE_URL", "RPC_ARCHIVE_URL/RPC_FALLBACK_URL", "VAULT_ADDRESS"]);
    const scan = await app.inject(`/v1/scan/btc/${f.address}`);
    expect(scan.statusCode).toBe(200);
    expect(scan.json()).toMatchObject({ type: "p2wpkh", hasSpent: true, receivedAfterFirstSpend: true, cached: false });
    expect((await app.inject(`/v1/scan/btc/${f.address}`)).json().cached).toBe(true);
    expect((await app.inject("/v1/scan/btc/notanaddress")).statusCode).toBe(400);
  });

  it("CORS only reflects configured origins", async () => {
    app = await buildApp({ env: env({ CORS_ORIGIN: "https://app.example, https://preview.example" }), db: null, client: null, rpcs: [], btc: btcDouble(), log });
    const good = await app.inject({ url: "/healthz", headers: { origin: "https://preview.example" } });
    expect(good.headers["access-control-allow-origin"]).toBe("https://preview.example");
    const bad = await app.inject({ url: "/healthz", headers: { origin: "https://evil.example" } });
    expect(bad.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("rate limits per minute (healthz exempt)", async () => {
    app = await buildApp({ env: env({ RATE_LIMIT_PER_MIN: "3" }), db: null, client: null, rpcs: [], btc: btcDouble(), log });
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await app.inject("/v1/status")).statusCode);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    for (let i = 0; i < 5; i++) expect((await app.inject("/healthz")).statusCode).toBe(200);
  });

  it("rejects malformed relay bodies with 400 before checking config", async () => {
    app = await buildApp({ env: env(), db: null, client: null, rpcs: [], btc: btcDouble(), log });
    const r = await app.inject({ method: "POST", url: "/v1/relay/cancel", payload: { account: ACCOUNT, nonce: "1", leaf: 1, sig: "0x" + "ab".repeat(2499) } });
    expect(r.statusCode).toBe(400);
    expect(r.json().issues[0].path).toBe("sig");
  });
});

describe("api with database + chain", () => {
  async function setup(chainOpts = {}, envOver: Record<string, string> = {}) {
    const { db } = await memoryDb();
    const client = chainDouble(chainOpts);
    app = await buildApp({
      env: env({ VAULT_ADDRESS: VAULT, DATABASE_URL: "postgres://x@localhost/x", ...envOver }),
      db,
      client,
      rpcs: [{ name: "archive", client }],
      btc: btcDouble(),
      log,
    });
    return db as Db;
  }
  const body = (over = {}) => ({ account: ACCOUNT, nonce: "1", leaf: 9, sig: SIG, ...over });

  it("simulates, enqueues and reports a relay job", async () => {
    const db = await setup();
    const r = await app!.inject({ method: "POST", url: "/v1/relay/cancel", payload: body() });
    expect(r.statusCode).toBe(202);
    const { id } = r.json();
    const rows = await db.select().from(relayJobs);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, account: ACCOUNT, nonce: 1, leaf: 9, status: "queued" });
    const g = await app!.inject(`/v1/relay/${id}`);
    expect(g.json()).toMatchObject({ id, status: "queued", txHash: null });
    // duplicate submission returns the same job
    const d = await app!.inject({ method: "POST", url: "/v1/relay/cancel", payload: body() });
    expect(d.json()).toMatchObject({ id, duplicate: true });
    expect((await app!.inject("/v1/relay/00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
    expect((await app!.inject("/v1/relay/nope")).statusCode).toBe(400);
  });

  it("refuses a cancel whose simulation reverts", async () => {
    const db = await setup();
    const r = await app!.inject({ method: "POST", url: "/v1/relay/cancel", payload: body({ sig: BAD_SIG }) });
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ error: "simulation_failed", reason: "BadSignature" });
    expect(await db.select().from(relayJobs)).toHaveLength(0);
  });

  it("refuses when there is no matching pending exit", async () => {
    await setup({ pendingNonce: 0n });
    const r = await app!.inject({ method: "POST", url: "/v1/relay/cancel", payload: body() });
    expect(r.statusCode).toBe(409);
  });

  it("limits relay intake per account per hour", async () => {
    await setup({}, { RELAY_INTAKE_PER_ACCOUNT_PER_HOUR: "2" });
    expect((await app!.inject({ method: "POST", url: "/v1/relay/cancel", payload: body({ leaf: 1 }) })).statusCode).toBe(202);
    expect((await app!.inject({ method: "POST", url: "/v1/relay/cancel", payload: body({ leaf: 2 }) })).statusCode).toBe(202);
    expect((await app!.inject({ method: "POST", url: "/v1/relay/cancel", payload: body({ leaf: 3 }) })).statusCode).toBe(429);
  });

  it("RELAY_PRIORITY holders skip the per-account intake limit", async () => {
    const db = await setup({}, { RELAY_INTAKE_PER_ACCOUNT_PER_HOUR: "1" });
    await db.insert(entitlements).values({ account: ACCOUNT, product: PRODUCT.RELAY_PRIORITY, paidUntil: Math.floor(Date.now() / 1000) + 3600, updatedBlock: 1 });
    const r1 = await app!.inject({ method: "POST", url: "/v1/relay/cancel", payload: body({ leaf: 1 }) });
    expect(r1.json()).toMatchObject({ queued: true, priority: true });
    expect((await app!.inject({ method: "POST", url: "/v1/relay/cancel", payload: body({ leaf: 2 }) })).statusCode).toBe(202);
  });

  it("status reports head, lag and relay float", async () => {
    const db = await setup();
    await db.insert(cursor).values({ name: "chain", block: 90 });
    await db.insert(relayStatus).values({ id: "relay", address: "0x00000000000000000000000000000000000000cc", balanceWei: "1000", minBalanceWei: "5000", ok: true });
    const s = (await app!.inject("/v1/status")).json();
    expect(s).toMatchObject({ chainHead: 100, indexedBlock: 90, lagBlocks: 10, rpc: [{ name: "archive", ok: true }], relay: { lowFloat: true, ok: true } });
  });

  it("accounts endpoint returns an empty record for an unknown account", async () => {
    await setup();
    const r = await app!.inject(`/v1/accounts/${ACCOUNT}`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ found: false, root: null, usedLeaves: [], pendingExit: null });
    expect((await app!.inject("/v1/accounts/0x123")).statusCode).toBe(400);
  });
});
