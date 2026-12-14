import { isAddress } from "viem";
import { z } from "zod";

export const SIG_BYTES = 2500;
export const LEAVES = 1024;
const UINT64_MAX = (1n << 64n) - 1n;

/** POST /v1/relay/cancel body. sig must be exactly 2,500 bytes of hex. */
export const relayCancelBody = z
  .object({
    account: z
      .string()
      .refine((s) => isAddress(s), "account must be an address (mixed case must be a valid checksum)")
      .transform((s) => s.toLowerCase() as `0x${string}`),
    nonce: z
      .union([z.string().regex(/^[0-9]{1,20}$/, "nonce must be a decimal integer"), z.number().int().nonnegative()])
      .transform((v) => BigInt(v))
      .refine((v) => v >= 1n && v <= UINT64_MAX, "nonce must be a uint64 >= 1"),
    leaf: z.number().int().min(0).max(LEAVES - 1),
    sig: z
      .string()
      .regex(new RegExp(`^0x[0-9a-fA-F]{${SIG_BYTES * 2}}$`), `sig must be 0x followed by exactly ${SIG_BYTES} bytes of hex`)
      .transform((s) => s.toLowerCase() as `0x${string}`),
  })
  .strict();

export type RelayCancelBody = z.infer<typeof relayCancelBody>;
