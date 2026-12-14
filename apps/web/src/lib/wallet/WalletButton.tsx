"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { copy } from "@qcloak/config";
import { Button } from "@/components/ui/Button";

function short(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function WalletButton() {
  return (
    <ConnectButton.Custom>
      {({ account, chain, openAccountModal, openChainModal, openConnectModal, mounted }) => {
        const ready = mounted;
        if (!ready) return <span className="skeleton inline-block h-9 w-28" aria-hidden />;
        if (!account || !chain)
          return (
            <Button size="sm" onClick={openConnectModal}>
              {copy.shell.connect}
            </Button>
          );
        if (chain.unsupported)
          return (
            <Button size="sm" variant="danger" onClick={openChainModal}>
              {copy.shell.wrongChain}
            </Button>
          );
        return (
          <Button size="sm" variant="ghost" onClick={openAccountModal} className="font-mono text-[0.8rem] tnum">
            <span aria-hidden className="size-2 rounded-full bg-moon shadow-[0_0_8px_var(--moon)]" />
            {short(account.address)}
          </Button>
        );
      }}
    </ConnectButton.Custom>
  );
}
