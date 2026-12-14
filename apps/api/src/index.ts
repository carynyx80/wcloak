import { connectDb, runMigrations, type Db } from "@qcloak/db";
import { createPublicClient, fallback, http, type PublicClient } from "viem";
import { buildApp, type RpcEndpoint } from "./app.js";
import { BtcScanner } from "./btc.js";
import { loadEnv } from "./env.js";
import { createLogger } from "./log.js";

const log = createLogger("api");

async function main() {
  const env = loadEnv();
  const named = [
    { name: "archive", url: env.RPC_ARCHIVE_URL },
    { name: "fallback", url: env.RPC_FALLBACK_URL },
  ].filter((r): r is { name: string; url: string } => !!r.url);

  const rpcs: RpcEndpoint[] = named.map((r) => ({
    name: r.name,
    client: createPublicClient({ transport: http(r.url, { retryCount: 0, timeout: 8000 }) }),
  }));
  const client: PublicClient | null = named.length
    ? createPublicClient({ transport: fallback(named.map((r) => http(r.url, { retryCount: 1, timeout: 15_000 }))) })
    : null;

  let db: Db | null = null;
  if (env.DATABASE_URL) {
    db = connectDb(env.DATABASE_URL, { max: 10 }).db;
    try {
      const applied = await runMigrations(db);
      log.info("migrations up to date", { applied: applied.join(",") || "none" });
    } catch (err) {
      log.error("migrations failed at boot; database endpoints may error until the database is reachable", {
        error: err instanceof Error ? err.message.slice(0, 200) : "unknown",
      });
    }
  }

  const missing = Object.entries({
    DATABASE_URL: env.DATABASE_URL,
    RPC: named.length ? "y" : undefined,
    VAULT_ADDRESS: env.VAULT_ADDRESS,
    CORS_ORIGIN: env.CORS_ORIGIN?.length ? "y" : undefined,
  })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) log.warn("running with partial configuration; dependent endpoints answer 503 not_configured", { missing: missing.join(",") });

  const app = await buildApp({ env, db, client, rpcs, btc: new BtcScanner({ baseUrl: env.BTC_API_BASE }), log });
  await app.listen({ port: env.PORT, host: env.HOST });
  log.info("api listening", { port: env.PORT, chainId: env.CHAIN_ID });

  const shutdown = async () => {
    await app.close().catch(() => {});
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  log.error("fatal", { error: err instanceof Error ? err.message.slice(0, 300) : String(err) });
  process.exit(1);
});
