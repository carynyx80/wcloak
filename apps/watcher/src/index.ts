import { createServer } from "node:http";
import { connectDb, runMigrations } from "@qcloak/db";
import { BtcScanner, btcVerdict, detectBtcAddressType, evmVerdict, readEvmFacts, type Verdict } from "@qcloak/scan";
import { createPublicClient, fallback, http, type Address } from "viem";
import { sendEmail } from "./email.js";
import { channelAvailability, loadEnv } from "./env.js";
import { errText } from "./errors.js";
import { createLogger } from "./log.js";
import { parseCommand, TelegramApi } from "./telegram.js";
import { Watcher, type Senders, type VerdictSource } from "./watcher.js";
import { postWebhook } from "./webhook.js";

const log = createLogger("watcher");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Health {
  state: "idle" | "starting" | "running" | "error";
  reason?: string;
  chainId: number;
  configured: Record<string, boolean>;
  channels: { webhook: boolean; telegram: boolean; email: boolean };
  telegram: { bot: string | null; polling: boolean; lastError: string | null };
  queued: number | null;
  stats: Watcher["stats"] | null;
  lastError: string | null;
}

async function main() {
  const env = loadEnv();
  const channels = channelAvailability(env);
  const rpcs = [env.RPC_ARCHIVE_URL, env.RPC_FALLBACK_URL].filter((u): u is string => !!u);
  const configured = { database: !!env.DATABASE_URL, credits: !!env.CREDITS_ADDRESS, rpc: rpcs.length > 0 };
  const health: Health = {
    state: "starting",
    chainId: env.CHAIN_ID,
    configured,
    channels,
    telegram: { bot: null, polling: false, lastError: null },
    queued: null,
    stats: null,
    lastError: null,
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

  const missing = Object.entries({ DATABASE_URL: configured.database, CREDITS_ADDRESS: configured.credits })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length || !env.DATABASE_URL) {
    health.state = "idle";
    health.reason = `not configured (${missing.join(", ")}); idle`;
    log.warn(health.reason, { telegram: channels.telegram, email: channels.email });
    return; // health server keeps the process alive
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

  const tg = env.TELEGRAM_BOT_TOKEN ? new TelegramApi(env.TELEGRAM_BOT_TOKEN) : null;
  const senders: Senders = {
    webhook: (url, json) => postWebhook(url, json),
    telegram: tg ? (chatId, text) => tg.sendMessage(chatId, text) : undefined,
    email:
      env.RESEND_API_KEY && env.ALERT_FROM_EMAIL
        ? (to, subject, text) => sendEmail({ apiKey: env.RESEND_API_KEY!, from: env.ALERT_FROM_EMAIL! }, to, subject, text)
        : undefined,
  };
  const watcher = new Watcher(db, senders, log);
  await watcher.recover();
  health.stats = watcher.stats;

  // ---- scan watch: same fact extraction as /v1/scan (api) and the web scanner ----
  const btc = new BtcScanner({ baseUrl: env.BTC_API_BASE });
  const evmChains = [
    ...(rpcs.length
      ? [{ name: "Robinhood Chain", client: createPublicClient({ transport: fallback(rpcs.map((u) => http(u, { timeout: 15_000, retryCount: 1 }))) }) }]
      : []),
    { name: "Ethereum", client: createPublicClient({ transport: http(env.ETH_RPC_URL, { timeout: 15_000, retryCount: 1 }) }) },
  ];
  const verdicts: VerdictSource = {
    async verdictOf(kind, address): Promise<Verdict> {
      if (kind === "evm") return evmVerdict(await readEvmFacts(address as Address, evmChains));
      const det = detectBtcAddressType(address);
      if (!det) throw new Error("not a bitcoin address");
      return btcVerdict((await btc.scan(det.normalized, det.type)).facts);
    },
  };

  // ---- telegram long polling ----
  if (tg) {
    try {
      health.telegram.bot = (await tg.getMe()).username ?? null;
    } catch (err) {
      health.telegram.lastError = errText(err);
      log.warn("telegram getMe failed", { error: health.telegram.lastError });
    }
    void (async () => {
      let offset = 0;
      health.telegram.polling = true;
      while (!stopping) {
        try {
          const updates = await tg.getUpdates(offset);
          for (const u of updates) {
            offset = Math.max(offset, u.update_id + 1);
            const chatId = u.message?.chat?.id;
            const cmd = parseCommand(u.message?.text);
            if (chatId === undefined || !cmd) continue;
            const chat = String(chatId);
            let reply: string;
            if (cmd.kind === "start") {
              const r = await watcher.bindTelegram(cmd.code, chat);
              reply =
                r === "linked"
                  ? "Linked. Return to Qcloak to finish turning on alerts for your vault account. Send /stop at any time to stop all alerts in this chat."
                  : "This code is unknown or expired. Request a new one on qcloak.xyz/alerts.";
            } else if (cmd.kind === "stop") {
              const n = await watcher.unlinkTelegramChat(chat);
              reply = n ? "Stopped. This chat will not receive Qcloak alerts anymore." : "This chat has no Qcloak alerts.";
            } else reply = "Open qcloak.xyz/alerts, connect your wallet and request a link code, then send /start <code> here.";
            await tg.sendMessage(chat, reply).catch((err) => log.warn("telegram reply failed", { error: errText(err) }));
          }
          health.telegram.lastError = null;
        } catch (err) {
          health.telegram.lastError = errText(err);
          log.warn("telegram polling failed", { error: health.telegram.lastError });
          await sleep(5000);
        }
      }
    })();
  }

  health.state = "running";
  log.info("watcher running", { chainId: env.CHAIN_ID, telegram: channels.telegram, email: channels.email });

  let lastScan = 0;
  let scanning = false;
  let lastBeat = 0;
  let lastPrune = 0;
  while (!stopping) {
    try {
      await watcher.enqueueExitAlerts();
      await watcher.processDeliveries();
      if (!scanning && Date.now() - lastScan >= env.SCAN_INTERVAL_MS) {
        lastScan = Date.now();
        scanning = true;
        watcher
          .runScanChecks(verdicts)
          .catch((err) => log.error("scan checks failed", { error: errText(err) }))
          .finally(() => (scanning = false));
      }
      if (Date.now() - lastPrune >= 3600_000) {
        lastPrune = Date.now();
        await watcher.prune();
      }
      health.queued = await watcher.queueDepth();
      health.state = "running";
      health.lastError = null;
    } catch (err) {
      health.state = "error";
      health.lastError = errText(err);
      log.error("tick failed", { error: health.lastError });
    }
    if (Date.now() - lastBeat >= 30_000) {
      lastBeat = Date.now();
      await watcher
        .heartbeat(channels, health.telegram.bot, health.state === "running")
        .catch((err) => log.warn("heartbeat failed", { error: errText(err) }));
    }
    await sleep(env.WATCH_POLL_MS);
  }
}

main().catch((err) => {
  log.error("fatal", { error: errText(err) });
  process.exit(1);
});
