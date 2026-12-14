"use client";

import { darkTheme, lightTheme, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { WagmiProvider } from "wagmi";
import { activeChain } from "@qcloak/config";
import { usePrefs } from "@/lib/prefs";
import { wagmiConfig } from "./config";

export function WalletProviders({ children }: { children: React.ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } }));
  const { theme } = usePrefs();
  const rk =
    theme === "linen"
      ? lightTheme({ accentColor: "#0b7a64", accentColorForeground: "#f3fffb", borderRadius: "large", fontStack: "system" })
      : darkTheme({ accentColor: "#6ff0d2", accentColorForeground: "#04241d", borderRadius: "large", fontStack: "system", overlayBlur: "small" });
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={qc}>
        <RainbowKitProvider theme={rk} initialChain={activeChain} modalSize="compact">
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
