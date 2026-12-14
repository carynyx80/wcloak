"use client";

import { useAccount } from "wagmi";
import { activeChain } from "@qcloak/config";
import { AppShell } from "@/components/shell/AppShell";
import { WalletProviders } from "@/lib/wallet/Providers";
import { WalletButton } from "@/lib/wallet/WalletButton";

function Shell({ children }: { children: React.ReactNode }) {
  const { chainId, isConnected } = useAccount();
  return (
    <AppShell wallet={<WalletButton />} wrongChain={isConnected && chainId !== activeChain.id}>
      {children}
    </AppShell>
  );
}

export function AppFrame({ children }: { children: React.ReactNode }) {
  return (
    <WalletProviders>
      <Shell>{children}</Shell>
    </WalletProviders>
  );
}
