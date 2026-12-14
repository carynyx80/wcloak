import { createServer, type Server } from "node:http";
import { connectDb, runMigrations } from "@qcloak/db";
import { makeClient, ViemChainSource } from "./chain.js";
import { loadEnv, rpcUrls, type Env } from "./env.js";
import { errMsg, Indexer } from "./indexer.js";
import { createLogger } from "./log.js";
import { lateCursorName, Store } from "./store.js";
import type { IndexerOptions } from "./indexer.js";

const log = createLogger("indexer");

type State = "idle" | "starting" | "syncing" | "live" | "error";

interface Health {
  state: State;
  reason?: string;
  chainId: number;
  chainHead: number | null;
  indexedBlock: number | null;
  lagBlocks: number | null;
  rangeSize?: number;
  reorgs?: number;
  lastError?: string | null;
  configured: Record<string, boolean>;
}

function configured(env: Env) {
  return {
    rpc: rpcUrls(env).length > 0,
    database: !!env.DATABASE_URL,
    vault: !!env.VAULT_ADDRESS,
    router: !!env.ROUTER_ADDRESS,
    keys: !!env.KEYS_ADDRESS,
    credits: !!env.CREDITS_ADDRESS,
    tipjar: !!env.TIPJAR_ADDRESS,
  };
}

function contracts(env: Env) {
  return { vault: env.VAULT_ADDRESS, router: env.ROUTER_ADDRESS, keys: env.KEYS_ADDRESS, credits: env.CREDITS_ADDRESS, tipjar: env.TIPJAR_ADDRESS };
}

function lateSources(env: Env): NonNullable<IndexerOptions["late"]> {
  const out: NonNullable<IndexerOptions["late"]> = [];
  if (env.CREDITS_ADDRESS) out.push({ source: "credits", cursorName: lateCursorName("credits", env.CREDITS_ADDRESS), startBlock: env.CREDITS_START_BLOCK ?? env.START_BLOCK });
  if (env.TIPJAR_ADDRESS) out.push({ source: "tipjar", cursorName: lateCursorName("tipjar", env.TIPJAR_ADDRESS), startBlock: env.TIPJAR_START_BLOCK ?? env.START_BLOCK });
  return out;
}

function serveHealth(port: number, get: () => Health): Server {
  const server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && (path === "/healthz" || path === "/")) {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(get()));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });
  server.listen(port, "0.0.0.0", () => log.info("health endpoint listening", { port }));
  return server;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const env = loadEnv();
  const conf = configured(env);
  const urls = rpcUrls(env);
  const hasContracts = conf.vault || conf.router || conf.keys || conf.credits || conf.tipjar;
  const reindex = process.argv.includes("reindex");

  const health: Health = { state: "starting", chainId: env.CHAIN_ID, chainHead: null, indexedBlock: null, lagBlocks: null, configured: conf };
  let stopping = false;

  if (reindex) {
    if (!urls.length || !hasContracts || !env.DATABASE_URL) {
      log.error("reindex needs DATABASE_URL, an RPC URL and at least one contract address");
      process.exit(1);
    }
    const { db, close } = connectDb(env.DATABASE_URL);
    await runMigrations(db);
    const store = new Store(db);
    const chain = new ViemChainSource(makeClient(urls), contracts(env));
    const indexer = new Indexer(chain, store, { startBlock: env.START_BLOCK, maxRange: env.LOG_RANGE, reorgWindow: env.REORG_WINDOW, maxRangesPerTick: 1_000_000, late: lateSources(env) }, log);
    log.info("reindex: dropping indexed data", { startBlock: env.START_BLOCK });
    await store.reset(env.START_BLOCK);
    const r = await indexer.syncToHead();
    log.info("reindex complete", { head: r.head, cursor: r.cursor });
    await close();
    return;
  }

  const server = serveHealth(env.PORT, () => health);
  const shutdown = () => {
    stopping = true;
    server.close();
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  const client = urls.length ? makeClient(urls) : null;

  if (!hasContracts || !env.DATABASE_URL || !client) {
    health.state = "idle";
    health.reason = !hasContracts
      ? "no contract addresses configured; idle"
      : !env.DATABASE_URL
        ? "DATABASE_URL not set; idle"
        : "no RPC URL configured; idle";
    log.warn(health.reason, { trackingHead: !!client });
    while (!stopping && client) {
      try {
        health.chainHead = Number(await client.getBlockNumber({ cacheTime: 0 }));
        health.lastError = null;
      } catch (err) {
        health.lastError = errMsg(err);
      }
      await sleep(env.POLL_INTERVAL_MS * 4);
    }
    return; // health server keeps the process alive
  }

  const { db } = connectDb(env.DATABASE_URL);
  for (let attempt = 1; ; attempt++) {
    try {
      const applied = await runMigrations(db);
      log.info("migrations up to date", { applied: applied.join(",") || "none" });
      break;
    } catch (err) {
      health.state = "error";
      health.lastError = errMsg(err);
      log.error("migration failed; retrying", { attempt, error: health.lastError });
      await sleep(Math.min(30_000, 1000 * attempt));
    }
  }

  const store = new Store(db);
  const chain = new ViemChainSource(client, contracts(env));
  const indexer = new Indexer(chain, store, { startBlock: env.START_BLOCK, maxRange: env.LOG_RANGE, reorgWindow: env.REORG_WINDOW, late: lateSources(env) }, log);
  health.state = "syncing";
  log.info("indexer started", { chainId: env.CHAIN_ID, startBlock: env.START_BLOCK });

  while (!stopping) {
    try {
      const r = await indexer.tick();
      health.chainHead = r.head;
      health.indexedBlock = r.cursor;
      health.lagBlocks = Math.max(0, r.head - r.cursor);
      health.state = health.lagBlocks <= 5 ? "live" : "syncing";
      health.lastError = null;
      if (r.cursor < r.head) continue; // keep backfilling without waiting
    } catch (err) {
      health.state = "error";
      health.lastError = errMsg(err);
      log.error("tick failed", { error: health.lastError });
    }
    health.rangeSize = indexer.rangeSize;
    health.reorgs = indexer.reorgs;
    await sleep(env.POLL_INTERVAL_MS);
  }
}

main().catch((err) => {
  log.error("fatal", { error: errMsg(err) });
  process.exit(1);
});
