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
  DATABASE_URL: optUrl,
  CHAIN_ID: int(46630, 1),
  RPC_ARCHIVE_URL: optUrl,
  RPC_FALLBACK_URL: optUrl,
  VAULT_ADDRESS: optAddress,
  ROUTER_ADDRESS: optAddress,
  KEYS_ADDRESS: optAddress,
  START_BLOCK: int(0),
  CREDITS_ADDRESS: optAddress,
  TIPJAR_ADDRESS: optAddress,
  /** Deployment blocks of the late contracts (default START_BLOCK). Backfilled independently of the vault cursor. */
  CREDITS_START_BLOCK: z.preprocess(blankToUndef, z.coerce.number().int().min(0).optional()),
  TIPJAR_START_BLOCK: z.preprocess(blankToUndef, z.coerce.number().int().min(0).optional()),
  POLL_INTERVAL_MS: int(4000, 250),
  LOG_RANGE: int(2000, 1),
  REORG_WINDOW: int(64, 1),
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

export function rpcUrls(env: Env): string[] {
  return [env.RPC_ARCHIVE_URL, env.RPC_FALLBACK_URL].filter((u): u is string => !!u);
}
