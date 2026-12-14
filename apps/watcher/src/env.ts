import { isAddress, type Address } from "viem";
import { z } from "zod";

const blankToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optUrl = z.preprocess(blankToUndef, z.string().url().optional());
const optAddress = z.preprocess(
  blankToUndef,
  z
    .string()
    .refine((s) => isAddress(s, { strict: false }), "must be a 0x-prefixed 20-byte hex address")
    .transform((s) => s.toLowerCase() as Address)
    .optional(),
);
const optSecret = z.preprocess(blankToUndef, z.string().min(8).optional());
const int = (def: number, min = 0) => z.preprocess(blankToUndef, z.coerce.number().int().min(min).default(def));

export const envSchema = z.object({
  PORT: int(8080, 1),
  DATABASE_URL: optUrl,
  CHAIN_ID: int(46630, 1),
  /** Robinhood Chain RPC, used for EVM scan-watch reads. */
  RPC_ARCHIVE_URL: optUrl,
  RPC_FALLBACK_URL: optUrl,
  /** Ethereum mainnet RPC for EVM scan-watch reads (the web scanner checks both chains). */
  ETH_RPC_URL: z.preprocess(blankToUndef, z.string().url().default("https://ethereum-rpc.publicnode.com")),
  CREDITS_ADDRESS: optAddress,
  TELEGRAM_BOT_TOKEN: optSecret,
  RESEND_API_KEY: optSecret,
  ALERT_FROM_EMAIL: z.preprocess(blankToUndef, z.string().min(3).max(200).optional()),
  BTC_API_BASE: z.preprocess(blankToUndef, z.string().url().default("https://mempool.space/api")),
  WATCH_POLL_MS: int(5000, 500),
  SCAN_INTERVAL_MS: int(600_000, 10_000),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const r = envSchema.safeParse(source);
  if (!r.success) {
    const lines = r.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    process.stderr.write(`invalid environment:\n${lines}\n`);
    process.exit(1);
  }
  return r.data;
}

/** Which delivery channels have what they need. Webhooks need no secret. */
export function channelAvailability(env: Env) {
  return { webhook: true, telegram: !!env.TELEGRAM_BOT_TOKEN, email: !!env.RESEND_API_KEY && !!env.ALERT_FROM_EMAIL };
}
