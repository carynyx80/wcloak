import { z } from "zod";

const optionalUrl = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined))
  .pipe(z.string().url().optional());

const optionalAddress = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined))
  .pipe(
    z
      .string()
      .regex(/^0x[0-9a-fA-F]{40}$/, "must be a 0x-prefixed 20-byte address")
      .optional(),
  );

const schema = z.object({
  NEXT_PUBLIC_SITE_URL: optionalUrl,
  NEXT_PUBLIC_CHAIN_ID: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? Number(v) : 4663))
    .pipe(z.union([z.literal(4663), z.literal(46630)])),
  NEXT_PUBLIC_RPC_PRIMARY: optionalUrl,
  NEXT_PUBLIC_RPC_SECONDARY: optionalUrl,
  NEXT_PUBLIC_ETH_MAINNET_RPC: optionalUrl,
  NEXT_PUBLIC_VAULT_ADDRESS: optionalAddress,
  NEXT_PUBLIC_WOTS_VERIFIER_ADDRESS: optionalAddress,
  NEXT_PUBLIC_ROUTER_ADDRESS: optionalAddress,
  NEXT_PUBLIC_ECDSA_VERIFIER_ADDRESS: optionalAddress,
  NEXT_PUBLIC_KEYS_ADDRESS: optionalAddress,
  NEXT_PUBLIC_API_URL: optionalUrl,
  NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: z.string().trim().optional().transform((v) => (v ? v : undefined)),
  NEXT_PUBLIC_TOKEN_ADDRESS: optionalAddress,
  NEXT_PUBLIC_CREDITS_ADDRESS: optionalAddress,
  NEXT_PUBLIC_TIPJAR_ADDRESS: optionalAddress,
  NEXT_PUBLIC_TOKEN_TRADE_URL: optionalUrl,
});

// Literal property reads so Next.js can inline them into client bundles.
const raw = {
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_CHAIN_ID: process.env.NEXT_PUBLIC_CHAIN_ID,
  NEXT_PUBLIC_RPC_PRIMARY: process.env.NEXT_PUBLIC_RPC_PRIMARY,
  NEXT_PUBLIC_RPC_SECONDARY: process.env.NEXT_PUBLIC_RPC_SECONDARY,
  NEXT_PUBLIC_ETH_MAINNET_RPC: process.env.NEXT_PUBLIC_ETH_MAINNET_RPC,
  NEXT_PUBLIC_VAULT_ADDRESS: process.env.NEXT_PUBLIC_VAULT_ADDRESS,
  NEXT_PUBLIC_WOTS_VERIFIER_ADDRESS: process.env.NEXT_PUBLIC_WOTS_VERIFIER_ADDRESS,
  NEXT_PUBLIC_ROUTER_ADDRESS: process.env.NEXT_PUBLIC_ROUTER_ADDRESS,
  NEXT_PUBLIC_ECDSA_VERIFIER_ADDRESS: process.env.NEXT_PUBLIC_ECDSA_VERIFIER_ADDRESS,
  NEXT_PUBLIC_KEYS_ADDRESS: process.env.NEXT_PUBLIC_KEYS_ADDRESS,
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID,
  NEXT_PUBLIC_TOKEN_ADDRESS: process.env.NEXT_PUBLIC_TOKEN_ADDRESS,
  NEXT_PUBLIC_CREDITS_ADDRESS: process.env.NEXT_PUBLIC_CREDITS_ADDRESS,
  NEXT_PUBLIC_TIPJAR_ADDRESS: process.env.NEXT_PUBLIC_TIPJAR_ADDRESS,
  NEXT_PUBLIC_TOKEN_TRADE_URL: process.env.NEXT_PUBLIC_TOKEN_TRADE_URL,
};

const parsed = schema.safeParse(raw);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Invalid environment variables for the web app:\n${lines}\nSee apps/web/.env.example.`);
}

export const env = parsed.data;

export const siteUrl: string = (
  env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined) ??
  "http://localhost:3000"
).replace(/\/$/, "");

export const apiUrl: string | undefined = env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "");
