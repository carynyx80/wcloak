"use client";

import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import { coinbaseWallet, injectedWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import { createConfig, fallback, http } from "wagmi";
import { brand, robinhood, robinhoodTestnet, securityRpcs } from "@qcloak/config";
import { env, siteUrl } from "@/env";

const projectId = env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;

/** WalletConnect is offered only when a project id is configured; otherwise injected + Coinbase. */
const connectors = connectorsForWallets(
  [
    {
      groupName: "Wallets",
      wallets: projectId ? [injectedWallet, coinbaseWallet, walletConnectWallet] : [injectedWallet, coinbaseWallet],
    },
  ],
  { appName: brand.name, appUrl: siteUrl, projectId: projectId ?? "unset" },
);

const [mainA, mainB] = securityRpcs(robinhood.id);

export const wagmiConfig = createConfig({
  chains: env.NEXT_PUBLIC_CHAIN_ID === robinhoodTestnet.id ? [robinhoodTestnet, robinhood] : [robinhood, robinhoodTestnet],
  connectors,
  transports: {
    [robinhood.id]: fallback(mainA === mainB ? [http(mainA)] : [http(mainA), http(mainB)]),
    [robinhoodTestnet.id]: http(robinhoodTestnet.rpcUrls.default.http[0]),
  },
  ssr: true,
});
