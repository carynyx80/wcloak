import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { qcloakVaultAbi } from "@qcloak/abi";
import { accounts, cursor, events, exits, isActive, keysUsed, paidUntilOf, PRODUCT, relayJobs, relayStatus, type Db } from "@qcloak/db";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
import { BaseError, ContractFunctionRevertedError, isAddress, type Address, type PublicClient } from "viem";
import { z } from "zod";
import { BtcScanner, detectBtcAddressType, UpstreamError } from "./btc.js";
import type { Env } from "./env.js";
import type { Logger } from "./log.js";
import { relayCancelBody } from "./relay-body.js";
import { registerTokenRoutes } from "./token-routes.js";
import { tokenAddress } from "./env.js";

export interface RpcEndpoint {
  name: string;
  client: PublicClient;
}

export interface AppDeps {
  env: Env;
  db: Db | null;
  /** Primary client (fallback transport over all RPC URLs). */
  client: PublicClient | null;
  /** One client per configured URL, for health reporting. */
  rpcs: RpcEndpoint[];
  btc: BtcScanner;
  log: Logger;
  now?: () => number;
}

const CURSOR_NAME = "chain";

function notConfigured(reply: FastifyReply, missing: string[]) {
  return reply.code(503).send({
    error: "not_configured",
    message: `This endpoint is not available yet: ${missing.join(", ")} not configured on the server.`,
    missing,
  });
}

/** Strips bigint for JSON. */
const jsonSafe = (v: unknown): unknown =>
  JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

export function revertName(err: unknown): string {
  if (err instanceof BaseError) {
    const r = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return r.data?.errorName ?? r.reason ?? "reverted";
    return err.shortMessage.slice(0, 200);
  }
  return "simulation_error";
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { env, db, client, rpcs, btc, log } = deps;
  const now = deps.now ?? Date.now;

  const app = Fastify({
    logger: false, // our own privacy-preserving access log below
    trustProxy: true,
    bodyLimit: 16 * 1024,
  });

  await app.register(cors, {
    origin: env.CORS_ORIGIN && env.CORS_ORIGIN.length ? env.CORS_ORIGIN : false,
    methods: ["GET", "POST", "DELETE"],
    maxAge: 600,
  });
  await app.register(rateLimit, {
    global: true,
    max: env.RATE_LIMIT_PER_MIN,
    timeWindow: "1 minute",
    allowList: (req) => (req.routeOptions.url ?? "") === "/healthz",
    errorResponseBuilder: (_req, ctx) => ({ statusCode: 429, error: "rate_limited", message: `Too many requests; retry in ${Math.ceil(ctx.ttl / 1000)}s.` }),
  });

  // Access log without URL params, IPs or bodies.
  app.addHook("onResponse", async (req, reply) => {
    log.info("request", {
      method: req.method,
      route: req.routeOptions.url ?? "unmatched",
      status: reply.statusCode,
      ms: Math.round(reply.elapsedTime),
    });
  });
  app.setErrorHandler((err: { statusCode?: number; message?: string }, _req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    // Redact parenthesised details (e.g. Postgres "Key (target)=(…)") so user data never reaches logs.
    if (status === 500) log.error("unhandled error", { error: String(err.message ?? "").replace(/\([^)]*\)/g, "(…)").slice(0, 200) });
    return reply.code(status).send({ error: status === 500 ? "internal_error" : "bad_request", message: status === 500 ? "Internal error." : err.message });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "not_found" }));

  const configured = () => ({
    database: !!db,
    rpc: rpcs.length > 0,
    vault: !!env.VAULT_ADDRESS,
    router: !!env.ROUTER_ADDRESS,
    keys: !!env.KEYS_ADDRESS,
    token: !!tokenAddress(env),
    credits: !!env.CREDITS_ADDRESS,
    tipjar: !!env.TIPJAR_ADDRESS,
  });

  await registerTokenRoutes(app, { env, db, client, log, now });

  app.get("/healthz", async () => ({ ok: true, configured: configured() }));

  // ---------- /v1/status ----------
  let statusCache: { at: number; body: unknown } | null = null;
  app.get("/v1/status", async (_req, reply) => {
    if (statusCache && now() - statusCache.at < 5000) return reply.header("cache-control", "public, max-age=5").send(statusCache.body);
    const rpc = await Promise.all(
      rpcs.map(async ({ name, client: c }) => {
        const t0 = performance.now();
        try {
          const head = Number(await withTimeout(c.getBlockNumber({ cacheTime: 0 }), 5000));
          return { name, ok: true, latencyMs: Math.round(performance.now() - t0), head };
        } catch {
          return { name, ok: false, latencyMs: Math.round(performance.now() - t0), head: null as number | null };
        }
      }),
    );
    const heads = rpc.map((r) => r.head).filter((h): h is number => h !== null);
    const chainHead = heads.length ? Math.max(...heads) : null;

    let indexedBlock: number | null = null;
    let lastEvents: unknown[] = [];
    let relay: unknown = null;
    let dbOk: boolean | null = null;
    if (db) {
      try {
        const c = await db.select().from(cursor).where(eq(cursor.name, CURSOR_NAME));
        indexedBlock = c[0]?.block ?? null;
        lastEvents = (
          await db.select().from(events).orderBy(desc(events.blockNumber), desc(events.logIndex)).limit(10)
        ).map((e) => ({ name: e.name, contract: e.address, blockNumber: e.blockNumber, txHash: e.txHash, logIndex: e.logIndex, args: e.args }));
        const rs = await db.select().from(relayStatus).limit(1);
        if (rs[0]) {
          const stale = now() - rs[0].updatedAt.getTime() > 5 * 60_000;
          relay = {
            address: rs[0].address,
            balanceWei: rs[0].balanceWei,
            minBalanceWei: rs[0].minBalanceWei,
            ok: rs[0].ok && !stale,
            lowFloat: BigInt(rs[0].balanceWei) < BigInt(rs[0].minBalanceWei),
            updatedAt: rs[0].updatedAt.toISOString(),
            stale,
          };
        }
        dbOk = true;
      } catch (err) {
        dbOk = false;
        log.error("status db read failed", { error: err instanceof Error ? err.message.slice(0, 200) : "unknown" });
      }
    }
    const body = {
      chainId: env.CHAIN_ID,
      configured: configured(),
      chainHead,
      indexedBlock,
      lagBlocks: chainHead !== null && indexedBlock !== null ? Math.max(0, chainHead - indexedBlock) : null,
      rpc: rpc.map(({ name, ok, latencyMs }) => ({ name, ok, latencyMs })),
      database: { ok: dbOk },
      relay,
      lastEvents,
      contracts: { vault: env.VAULT_ADDRESS ?? null, router: env.ROUTER_ADDRESS ?? null, keys: env.KEYS_ADDRESS ?? null },
      watcher: await app.watcherInfo().then((w) => (w.watcher ? { ...w.watcher, channels: w.channels } : null)),
      time: new Date(now()).toISOString(),
    };
    statusCache = { at: now(), body };
    return reply.header("cache-control", "public, max-age=5").send(body);
  });

  // ---------- /v1/accounts/:address ----------
  const addressParam = z.object({ address: z.string().refine((s) => isAddress(s), "invalid address") });
  app.get("/v1/accounts/:address", async (req, reply) => {
    const p = addressParam.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: "invalid_address", message: "Expected a 0x-prefixed EVM address." });
    const missing = [!db && "DATABASE_URL", !env.VAULT_ADDRESS && "VAULT_ADDRESS"].filter(Boolean) as string[];
    if (missing.length || !db) return notConfigured(reply, missing);
    const address = p.data.address.toLowerCase();
    const [acct] = await db.select().from(accounts).where(eq(accounts.address, address));
    const c = await db.select().from(cursor).where(eq(cursor.name, CURSOR_NAME));
    const nowSec = Math.floor(now() / 1000);
    const exitRows = await db.select().from(exits).where(eq(exits.account, address)).orderBy(asc(exits.nonce));
    const used = acct?.root
      ? await db.select().from(keysUsed).where(eq(keysUsed.root, acct.root)).orderBy(asc(keysUsed.leaf))
      : [];
    const activity = await db
      .select()
      .from(events)
      .where(eq(events.account, address))
      .orderBy(desc(events.blockNumber), desc(events.logIndex))
      .limit(25);
    const pending = exitRows.find((x) => x.state === "pending");
    return {
      address,
      indexedBlock: c[0]?.block ?? null,
      found: !!acct,
      root: acct?.root ?? null,
      closed: acct?.closed ?? false,
      usedCount: acct?.usedCount ?? 0,
      usedLeaves: used.map((u) => ({ leaf: u.leaf, action: u.action, tx: u.tx, block: u.block })),
      pendingExit: pending
        ? {
            nonce: pending.nonce,
            to: pending.to,
            unlockAt: pending.unlockAt,
            expiresAt: pending.expiresAt,
            state: nowSec < pending.unlockAt ? "locked" : nowSec < pending.expiresAt ? "open" : "expired",
            txRequest: pending.txRequest,
          }
        : null,
      exits: exitRows.map((x) => ({ nonce: x.nonce, to: x.to, unlockAt: x.unlockAt, expiresAt: x.expiresAt, state: x.state, txRequest: x.txRequest, txFinal: x.txFinal })),
      recentActivity: activity.map((e) => ({ name: e.name, blockNumber: e.blockNumber, txHash: e.txHash, logIndex: e.logIndex, args: e.args })),
    };
  });

  // ---------- /v1/scan/btc/:address ----------
  app.get("/v1/scan/btc/:address", async (req, reply) => {
    const raw = String((req.params as { address?: string }).address ?? "");
    const det = raw.length <= 140 ? detectBtcAddressType(raw) : null;
    if (!det) {
      return reply.code(400).send({
        error: "invalid_address",
        message: "Expected a mainnet Bitcoin address (1…, 3…, bc1q…, bc1p…) or a hex public key (P2PK).",
      });
    }
    try {
      const r = await btc.scan(det.normalized, det.type);
      return reply
        .header("cache-control", "private, max-age=60")
        .send({ ...r.facts, cached: r.cached, fetchedAt: new Date(r.fetchedAt).toISOString(), source: "esplora" });
    } catch (err) {
      if (err instanceof UpstreamError) return reply.code(err.status).send({ error: err.status === 400 ? "invalid_address" : "upstream_unavailable", message: err.message });
      throw err;
    }
  });

  // ---------- relay intake ----------
  app.post("/v1/relay/cancel", { config: { rateLimit: { max: Math.min(10, env.RATE_LIMIT_PER_MIN), timeWindow: "1 minute" } } }, async (req, reply) => {
    const parsed = relayCancelBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_body", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    }
    const missing = [!db && "DATABASE_URL", !client && "RPC_ARCHIVE_URL/RPC_FALLBACK_URL", !env.VAULT_ADDRESS && "VAULT_ADDRESS"].filter(Boolean) as string[];
    if (missing.length || !db || !client || !env.VAULT_ADDRESS) return notConfigured(reply, missing);
    const { account, nonce, leaf, sig } = parsed.data;
    const vault = env.VAULT_ADDRESS;

    const [existing] = await db
      .select()
      .from(relayJobs)
      .where(and(eq(relayJobs.account, account), eq(relayJobs.nonce, Number(nonce)), eq(relayJobs.leaf, leaf)));
    if (existing) return reply.code(200).send({ queued: existing.status !== "failed", id: existing.id, status: existing.status, duplicate: true });

    const recent = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(relayJobs)
      .where(and(eq(relayJobs.account, account), gte(relayJobs.createdAt, new Date(now() - 3600_000))));
    // RELAY_PRIORITY holders skip the per-account intake limit (the relay's global limit still applies).
    const priority = isActive(await paidUntilOf(db, account, PRODUCT.RELAY_PRIORITY), Math.floor(now() / 1000));
    if (!priority && (recent[0]?.n ?? 0) >= env.RELAY_INTAKE_PER_ACCOUNT_PER_HOUR) {
      return reply.code(429).send({ error: "rate_limited", message: "Too many relay requests for this account in the last hour." });
    }

    // Only relay a cancel that would actually stop the pending exit (don't spend the float burning stale leaves).
    let pending: readonly [Address, bigint, bigint, bigint];
    try {
      pending = (await client.readContract({ address: vault, abi: qcloakVaultAbi, functionName: "pendingExit", args: [account] })) as readonly [Address, bigint, bigint, bigint];
    } catch {
      return reply.code(502).send({ error: "rpc_unavailable", message: "Could not read the vault; try again." });
    }
    if (pending[2] === 0n || pending[1] !== nonce) {
      return reply.code(409).send({ error: "no_matching_pending_exit", message: "This account has no pending exit with that nonce." });
    }

    let from: Address | undefined = env.RELAY_ADDRESS;
    if (!from) {
      const rs = await db.select({ address: relayStatus.address }).from(relayStatus).limit(1);
      from = rs[0]?.address as Address | undefined;
    }
    try {
      await client.simulateContract({ address: vault, abi: qcloakVaultAbi, functionName: "cancelExit", args: [account, nonce, leaf, sig], account: from });
    } catch (err) {
      return reply.code(422).send({ error: "simulation_failed", reason: revertName(err), message: "cancelExit would revert; nothing was queued." });
    }

    const id = randomUUID();
    const inserted = await db
      .insert(relayJobs)
      .values({ id, account, nonce: Number(nonce), leaf, sig, status: "queued" })
      .onConflictDoNothing()
      .returning({ id: relayJobs.id });
    if (!inserted.length) {
      const [row] = await db
        .select({ id: relayJobs.id, status: relayJobs.status })
        .from(relayJobs)
        .where(and(eq(relayJobs.account, account), eq(relayJobs.nonce, Number(nonce)), eq(relayJobs.leaf, leaf)));
      return reply.code(200).send({ queued: true, id: row?.id, status: row?.status, duplicate: true });
    }
    return reply.code(202).send({ queued: true, id, priority });
  });

  const idParam = z.object({ id: z.string().uuid() });
  app.get("/v1/relay/:id", async (req, reply) => {
    const p = idParam.safeParse(req.params);
    if (!p.success) return reply.code(400).send({ error: "invalid_id" });
    if (!db) return notConfigured(reply, ["DATABASE_URL"]);
    const [j] = await db.select().from(relayJobs).where(eq(relayJobs.id, p.data.id));
    if (!j) return reply.code(404).send({ error: "not_found" });
    return jsonSafe({
      id: j.id,
      status: j.status,
      txHash: j.txHash,
      txHashes: j.txHashes,
      attempts: j.attempts,
      error: j.lastError,
      createdAt: j.createdAt.toISOString(),
      updatedAt: j.updatedAt.toISOString(),
      sentAt: j.sentAt?.toISOString() ?? null,
    });
  });

  return app;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
