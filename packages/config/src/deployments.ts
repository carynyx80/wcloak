import type { Address } from "viem";

function addr(v: string | undefined): Address | null {
  if (!v) return null;
  const t = v.trim();
  return /^0x[0-9a-fA-F]{40}$/.test(t) ? (t as Address) : null;
}

/** Contract addresses, injected at build time from NEXT_PUBLIC_* variables. */
export const deployments = {
  chainId: Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? "4663"),
  vault: addr(process.env.NEXT_PUBLIC_VAULT_ADDRESS),
  wotsVerifier: addr(process.env.NEXT_PUBLIC_WOTS_VERIFIER_ADDRESS),
  router: addr(process.env.NEXT_PUBLIC_ROUTER_ADDRESS),
  ecdsaVerifier: addr(process.env.NEXT_PUBLIC_ECDSA_VERIFIER_ADDRESS),
  keys: addr(process.env.NEXT_PUBLIC_KEYS_ADDRESS),
  token: addr(process.env.NEXT_PUBLIC_TOKEN_ADDRESS),
  /** QcloakCredits: buys service time with the token and burns it. Lives outside the vault. */
  credits: addr(process.env.NEXT_PUBLIC_CREDITS_ADDRESS),
  /** QcloakTipJar: optional relay tips, bounded buyback and burn. Lives outside the vault. */
  tipjar: addr(process.env.NEXT_PUBLIC_TIPJAR_ADDRESS),
};

export type Deployments = typeof deployments;

/** True once the vault and its verifier have addresses. */
export const isDeployed: boolean = deployments.vault !== null && deployments.wotsVerifier !== null;

export const contractList: { key: keyof Omit<Deployments, "chainId" | "token" | "credits" | "tipjar">; name: string; file: string }[] = [
  { key: "vault", name: "QcloakVault", file: "QcloakVault.sol" },
  { key: "wotsVerifier", name: "WotsVerifier", file: "WotsVerifier.sol" },
  { key: "router", name: "QcloakVerifierRouter", file: "QcloakVerifierRouter.sol" },
  { key: "ecdsaVerifier", name: "EcdsaVerifier", file: "EcdsaVerifier.sol" },
  { key: "keys", name: "QcloakKeys", file: "QcloakKeys.sol" },
];

function httpsUrl(v: string | undefined): string | null {
  if (!v) return null;
  const t = v.trim();
  return /^https:\/\/[^\s]+$/.test(t) ? t : null;
}

/** Where the token launches. Linked from /token only once the token address is set. */
export const launchVenue = {
  name: "Pons",
  url: "https://ponsfamily.com",
  /** Optional token specific page on the venue (NEXT_PUBLIC_TOKEN_TRADE_URL). */
  tokenUrl: httpsUrl(process.env.NEXT_PUBLIC_TOKEN_TRADE_URL),
} as const;

/** True once the token address is published (the token has launched). */
export const isTokenLaunched: boolean = deployments.token !== null;

/** Paid products sold by QcloakCredits. Ids are fixed on chain. */
export const PRODUCT = { exitWatch: 1, relayPriority: 2, scanWatchSlot: 3 } as const;
export type ProductId = (typeof PRODUCT)[keyof typeof PRODUCT];
export const PRODUCT_IDS: readonly ProductId[] = [1, 2, 3];
/** Length of one unit of any product, in seconds (QcloakCredits.UNIT = 30 days). */
export const PRODUCT_UNIT_SECONDS = 30 * 24 * 60 * 60;
