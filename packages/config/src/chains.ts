import { defineChain } from "viem";

const env = {
  primary: process.env.NEXT_PUBLIC_RPC_PRIMARY,
  secondary: process.env.NEXT_PUBLIC_RPC_SECONDARY,
  ethMainnet: process.env.NEXT_PUBLIC_ETH_MAINNET_RPC,
};

/** Public endpoints from the official Robinhood Chain docs (rate-limited, not for production). */
export const PUBLIC_RPC = {
  mainnet: "https://rpc.mainnet.chain.robinhood.com",
  testnet: "https://rpc.testnet.chain.robinhood.com",
  ethereum: "https://ethereum-rpc.publicnode.com",
} as const;

function nonEmpty(v: string | undefined): string | undefined {
  return v && v.trim().length > 0 ? v.trim() : undefined;
}

export const robinhood = defineChain({
  id: 4663,
  name: "Robinhood Chain",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [nonEmpty(env.primary) ?? PUBLIC_RPC.mainnet] },
    public: { http: [PUBLIC_RPC.mainnet] },
  },
  blockExplorers: {
    default: { name: "Blockscout", url: "https://robinhoodchain.blockscout.com" },
  },
});

export const robinhoodTestnet = defineChain({
  id: 46630,
  name: "Robinhood Chain Testnet",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [PUBLIC_RPC.testnet] },
    public: { http: [PUBLIC_RPC.testnet] },
  },
  blockExplorers: {
    default: { name: "Explorer", url: "https://explorer.testnet.chain.robinhood.com" },
  },
  testnet: true,
});

export const chains = { robinhood, robinhoodTestnet } as const;

/** The chain the app targets (NEXT_PUBLIC_CHAIN_ID, default mainnet 4663). */
export const activeChain =
  Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? "4663") === robinhoodTestnet.id ? robinhoodTestnet : robinhood;

/**
 * Two independent RPC endpoints for security reads. If only one is configured,
 * the public endpoint is used as the second opinion.
 */
export function securityRpcs(chainId: number = activeChain.id): [string, string] {
  if (chainId === robinhoodTestnet.id) return [PUBLIC_RPC.testnet, nonEmpty(env.secondary) ?? PUBLIC_RPC.testnet];
  const a = nonEmpty(env.primary) ?? PUBLIC_RPC.mainnet;
  const b = nonEmpty(env.secondary) ?? PUBLIC_RPC.mainnet;
  return [a, b];
}

export const ethereumRpc: string = nonEmpty(env.ethMainnet) ?? PUBLIC_RPC.ethereum;

export function explorerAddress(address: string, chainId: number = activeChain.id): string {
  const c = chainId === robinhoodTestnet.id ? robinhoodTestnet : robinhood;
  return `${c.blockExplorers.default.url}/address/${address}`;
}

export function explorerTx(hash: string, chainId: number = activeChain.id): string {
  const c = chainId === robinhoodTestnet.id ? robinhoodTestnet : robinhood;
  return `${c.blockExplorers.default.url}/tx/${hash}`;
}
