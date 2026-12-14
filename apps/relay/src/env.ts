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
  RELAY_PRIVATE_KEY: z.preprocess(blankToUndef, z.string().regex(/^0x[0-9a-fA-F]{64}$/, "must be a 0x-prefixed 32-byte hex private key").optional()),
  RELAY_MAX_FEE_GWEI: z.preprocess(blankToUndef, z.string().regex(/^[0-9]+(\.[0-9]{1,9})?$/, "decimal gwei, e.g. 0.5").default("1")),
  RELAY_MIN_BALANCE_WEI: z.preprocess(blankToUndef, z.string().regex(/^[0-9]+$/, "integer wei").default("2000000000000000")),
  RELAY_PER_ACCOUNT_PER_HOUR: int(3, 1),
  RELAY_GLOBAL_PER_HOUR: int(60, 1),
  RELAY_STUCK_AFTER_MS: int(60000, 1000),
  RELAY_POLL_MS: int(3000, 250),
  DATABASE_URL: optUrl,
  CHAIN_ID: int(46630, 1),
  RPC_ARCHIVE_URL: optUrl,
  RPC_FALLBACK_URL: optUrl,
  VAULT_ADDRESS: optAddress,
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
