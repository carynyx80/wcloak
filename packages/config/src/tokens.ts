import type { Address } from "viem";

export type TokenEntry = {
  symbol: string;
  name: string;
  /** address(0) means native ETH (the vault's NATIVE constant). */
  address: Address;
  /** Known decimals; ERC-20 decimals are always re-read on chain before use. */
  decimals: number | null;
  kind: "native" | "erc20" | "stock";
  sourceUrl: string;
  asOf: string;
};

export const NATIVE: Address = "0x0000000000000000000000000000000000000000";

const TOKEN_DOCS = "https://docs.robinhood.com/chain";

/** Mainnet (4663) assets. Addresses from the official Robinhood Chain token contracts page. */
export const mainnetTokens: TokenEntry[] = [
  { symbol: "ETH", name: "Ether", address: NATIVE, decimals: 18, kind: "native", sourceUrl: TOKEN_DOCS, asOf: "2026-12-14" },
  {
    symbol: "WETH",
    name: "Wrapped Ether",
    address: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73",
    decimals: 18,
    kind: "erc20",
    sourceUrl: TOKEN_DOCS,
    asOf: "2026-12-14",
  },
  {
    symbol: "USDG",
    name: "Global Dollar",
    address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
    decimals: null,
    kind: "erc20",
    sourceUrl: TOKEN_DOCS,
    asOf: "2026-12-14",
  },
];

/**
 * Robinhood Stock Tokens. The only valid allowlist source is the official token
 * contracts page; the list could not be verified from this build, so none ship yet.
 */
export const stockTokens: { status: "coming soon"; items: TokenEntry[]; disclaimerUrl: string } = {
  status: "coming soon",
  items: [],
  disclaimerUrl: TOKEN_DOCS,
};

/** Testnet token addresses are not published in a form we could verify, so they are omitted. */
export const testnetTokens: TokenEntry[] = [
  { symbol: "ETH", name: "Ether", address: NATIVE, decimals: 18, kind: "native", sourceUrl: TOKEN_DOCS, asOf: "2026-12-14" },
];

export function tokensFor(chainId: number): TokenEntry[] {
  return chainId === 4663 ? [...mainnetTokens, ...stockTokens.items] : testnetTokens;
}

export const tokens = { mainnet: mainnetTokens, stock: stockTokens, testnet: testnetTokens, tokensFor } as const;
