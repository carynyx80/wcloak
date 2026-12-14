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
const int = (def: number, min = 0) => z.preprocess(blankToUndef, z.coerce.number().int().min(min).default(def));

export const envSchema = z.object({
  PORT: int(8080, 1),
  HOST: z.preprocess(blankToUndef, z.string().default("0.0.0.0")),
  CORS_ORIGIN: z.preprocess(
    blankToUndef,
    z
      .string()
      .transform((s) => s.split(",").map((o) => o.trim().replace(/\/+$/, "")).filter(Boolean))
      .refine((l) => l.every((o) => /^https?:\/\/[^\s/]+$/.test(o)), "comma-separated list of origins like https://app.example.com")
      .optional(),
  ),
  BTC_API_BASE: z.preprocess(blankToUndef, z.string().url().default("https://mempool.space/api")),
  RATE_LIMIT_PER_MIN: int(60, 1),
  RELAY_INTAKE_PER_ACCOUNT_PER_HOUR: int(5, 1),
  RELAY_ADDRESS: optAddress,
  DATABASE_URL: optUrl,
  CHAIN_ID: int(46630, 1),
  RPC_ARCHIVE_URL: optUrl,
  RPC_FALLBACK_URL: optUrl,
  VAULT_ADDRESS: optAddress,
  ROUTER_ADDRESS: optAddress,
  KEYS_ADDRESS: optAddress,
  // $QCLOAK utility (docs/token/spec.md). All optional: /v1/token answers {configured:false} until set.
  QCLOAK_TOKEN_ADDRESS: optAddress,
  /** Alias of QCLOAK_TOKEN_ADDRESS. */
  TOKEN_ADDRESS: optAddress,
  CREDITS_ADDRESS: optAddress,
  TIPJAR_ADDRESS: optAddress,
  TOKEN_TRADE_URL: z.preprocess(blankToUndef, z.string().url().refine((u) => u.startsWith("https://"), "must be https").optional()),
  /** Shown before the watcher has reported its bot name. */
  TELEGRAM_BOT_USERNAME: z.preprocess(blankToUndef, z.string().regex(/^[A-Za-z0-9_]{3,64}$/).optional()),
  WATCH_TEST_PER_ACCOUNT_PER_HOUR: int(3, 1),
  WATCH_MAX_CHANNELS: int(5, 1),
});

export type Env = z.infer<typeof envSchema>;

/** Parses env or exits the process with a readable list of problems. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const r = envSchema.safeParse(source);
  if (!r.success) {
    const lines = r.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    process.stderr.write(`invalid environment:\n${lines}\n`);
    process.exit(1);
  }
  return r.data;
}

export function tokenAddress(env: Env): `0x${string}` | undefined {
  return env.QCLOAK_TOKEN_ADDRESS ?? env.TOKEN_ADDRESS;
}

export function rpcUrls(env: Env): string[] {
  return [env.RPC_ARCHIVE_URL, env.RPC_FALLBACK_URL].filter((u): u is string => !!u);
}
