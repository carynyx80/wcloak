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
};

export type Deployments = typeof deployments;

/** True once the vault and its verifier have addresses. */
export const isDeployed: boolean = deployments.vault !== null && deployments.wotsVerifier !== null;

export const contractList: { key: keyof Omit<Deployments, "chainId" | "token">; name: string; file: string }[] = [
  { key: "vault", name: "QcloakVault", file: "QcloakVault.sol" },
  { key: "wotsVerifier", name: "WotsVerifier", file: "WotsVerifier.sol" },
  { key: "router", name: "QcloakVerifierRouter", file: "QcloakVerifierRouter.sol" },
  { key: "ecdsaVerifier", name: "EcdsaVerifier", file: "EcdsaVerifier.sol" },
  { key: "keys", name: "QcloakKeys", file: "QcloakKeys.sol" },
];
