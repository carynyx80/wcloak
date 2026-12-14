import { createServer } from "node:http";
import { connectDb, runMigrations } from "@qcloak/db";
import { parseGwei, type Hex } from "viem";
import { ViemRelayChain } from "./chain.js";
import { loadEnv, rpcUrls } from "./env.js";
import { createLogger } from "./log.js";
import { RelayWorker } from "./worker.js";

const log = createLogger("relay");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errText = (e: unknown) => (e instanceof Error ? e.message.split("\n")[0]!.slice(0, 200) : String(e).slice(0, 200));

interface Health {
  state: "idle" | "starting" | "running" | "error";
  reason?: string;
  chainId: number;
  address: string | null;
  balanceWei: string | null;
  minBalanceWei: string;
  lowFloat: boolean | null;
  sent: number;
  lastError: string | null;
  configured: Record<string, boolean>;
}

async function main() {
  const env = loadEnv();
  const urls = rpcUrls(env);
  const configured = { privateKey: !!env.RELAY_PRIVATE_KEY, rpc: urls.length > 0, vault: !!env.VAULT_ADDRESS, database: !!env.DATABASE_URL };
  const health: Health = {
    state: "starting",
    chainId: env.CHAIN_ID,
    address: null,
    balanceWei: null,
    minBalanceWei: env.RELAY_MIN_BALANCE_WEI,
    lowFloat: null,
    sent: 0,
    lastError: null,
    configured,
  };
  let stopping = false;

  const server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && (path === "/healthz" || path === "/")) {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(health));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });
  server.listen(env.PORT, "0.0.0.0", () => log.info("health endpoint listening", { port: env.PORT }));
  const shutdown = () => {
    stopping = true;
    server.close();
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  const missing = Object.entries({ RELAY_PRIVATE_KEY: configured.privateKey, "RPC_ARCHIVE_URL/RPC_FALLBACK_URL": configured.rpc, VAULT_ADDRESS: configured.vault, DATABASE_URL: configured.database })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length || !env.RELAY_PRIVATE_KEY || !env.VAULT_ADDRESS || !env.DATABASE_URL) {
    health.state = "idle";
    health.reason = `not configured (${missing.join(", ")}); idle`;
    log.warn(health.reason);
    return; // health server keeps the process alive
  }

  const chain = new ViemRelayChain(urls, env.RELAY_PRIVATE_KEY as Hex, env.CHAIN_ID, env.VAULT_ADDRESS);
  health.address = chain.address;
  try {
    const remote = await chain.remoteChainId();
    if (remote !== env.CHAIN_ID) {
      health.state = "idle";
      health.reason = `RPC chain id ${remote} does not match CHAIN_ID ${env.CHAIN_ID}; idle`;
      log.error(health.reason);
      return;
    }
  } catch (err) {
    log.warn("could not verify chain id at boot; continuing", { error: errText(err) });
  }

  const { db } = connectDb(env.DATABASE_URL);
  for (let attempt = 1; ; attempt++) {
    try {
      await runMigrations(db);
      break;
    } catch (err) {
      health.state = "error";
      health.lastError = errText(err);
      log.error("migration failed; retrying", { attempt, error: health.lastError });
      await sleep(Math.min(30_000, 1000 * attempt));
    }
  }

  const worker = new RelayWorker(
    db,
    chain,
    {
      vault: env.VAULT_ADDRESS,
      maxFeeWei: parseGwei(env.RELAY_MAX_FEE_GWEI),
      minBalanceWei: BigInt(env.RELAY_MIN_BALANCE_WEI),
      limits: { perAccountPerHour: env.RELAY_PER_ACCOUNT_PER_HOUR, globalPerHour: env.RELAY_GLOBAL_PER_HOUR },
      stuckAfterMs: env.RELAY_STUCK_AFTER_MS,
    },
    log,
  );
  await worker.recover();
  health.state = "running";
  log.info("relay running", { chainId: env.CHAIN_ID, maxFeeGwei: env.RELAY_MAX_FEE_GWEI });

  while (!stopping) {
    try {
      await worker.tick();
      health.state = "running";
      health.lastError = null;
    } catch (err) {
      health.state = "error";
      health.lastError = errText(err);
      log.error("tick failed", { error: health.lastError });
    }
    health.balanceWei = worker.balance?.toString() ?? null;
    health.lowFloat = worker.balance === null ? null : worker.balance < BigInt(env.RELAY_MIN_BALANCE_WEI);
    health.sent = worker.sentCount;
    await sleep(env.RELAY_POLL_MS);
  }
}

main().catch((err) => {
  log.error("fatal", { error: errText(err) });
  process.exit(1);
});
