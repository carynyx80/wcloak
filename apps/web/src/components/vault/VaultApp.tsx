"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useAccount, useSwitchChain } from "wagmi";
import { activeChain, copy, isDeployed } from "@qcloak/config";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Panel, Skeleton } from "@/components/ui/Field";
import { Mark } from "@/components/Logo";
import { cn } from "@/lib/cn";
import { hasRoot } from "@/lib/vault/chain";
import { VaultProvider, useVault } from "./context";
import { CreateKey, RestoreKey, UnlockCard } from "./onboarding";
import { AssetsTab, SignedTray } from "./assets";
import { ActivityTab, ExitAlarm, ExitsTab, KeysTab } from "./keys";
import { errorText } from "./tx";

const V = copy.vault;

function Centered({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  return (
    <div className="card grain relative mx-auto flex max-w-2xl flex-col items-center overflow-hidden px-6 py-14 text-center sm:px-12">
      <div aria-hidden className="weave-bg absolute inset-0 -z-10 opacity-60" />
      <Mark className="size-12 opacity-90" />
      <h2 className="mt-6 text-3xl font-light leading-tight sm:text-4xl">{title}</h2>
      <p className="mt-3 max-w-lg leading-relaxed text-mist/70">{body}</p>
      {children && <div className="mt-8 flex flex-wrap justify-center gap-3">{children}</div>}
    </div>
  );
}

export function NotDeployed() {
  return (
    <Centered title={V.notDeployed.title} body={V.notDeployed.body}>
      <ButtonLink href="/contracts">{V.notDeployed.contracts}</ButtonLink>
      <ButtonLink href="/proof" variant="ghost">
        {V.notDeployed.proof}
      </ButtonLink>
    </Centered>
  );
}

export function VaultApp() {
  if (!isDeployed) return <NotDeployed />;
  return <Gate />;
}

function Gate() {
  const { isConnected, chainId } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChain, isPending } = useSwitchChain();
  if (!isConnected)
    return (
      <Centered title={V.connect.title} body={V.connect.body}>
        <Button size="lg" onClick={openConnectModal}>
          {copy.shell.connect}
        </Button>
      </Centered>
    );
  if (chainId !== activeChain.id)
    return (
      <Centered title={V.switchChain.title} body={V.switchChain.body}>
        <Button size="lg" disabled={isPending} onClick={() => switchChain({ chainId: activeChain.id })}>
          {V.switchChain.cta}
        </Button>
      </Centered>
    );
  return (
    <VaultProvider>
      <Main />
    </VaultProvider>
  );
}

type Tab = "assets" | "keys" | "exits" | "activity";

function Main() {
  const { sec, secError, secLoading, record, unlocked } = useVault();
  const [tab, setTab] = useState<Tab>("assets");
  const [flow, setFlow] = useState<"create" | "restore" | null>(null);

  if (secLoading)
    return (
      <div className="space-y-4" aria-label={V.rpcChecking}>
        <Skeleton className="h-28 w-full rounded-[20px]" />
        <Skeleton className="h-64 w-full rounded-[20px]" />
      </div>
    );
  if (secError || !sec) return <Panel tone="danger">{errorText(secError)}</Panel>;

  const rooted = hasRoot(sec.state);
  const mismatch = !sec.agree;

  return (
    <div className="space-y-5">
      <RpcBadge agree={sec.agree} block={sec.state.block} />
      {mismatch && <Panel tone="danger">{V.rpcMismatch}</Panel>}
      <ExitAlarm />
      <SignedTray />

      {!rooted && !sec.state.closed && (
        <>
          {flow === "create" && <CreateKey onCancel={() => setFlow(null)} />}
          {flow === "restore" && <RestoreKey onCancel={() => setFlow(null)} />}
          {!flow && (
            <Centered title={V.noRoot.title} body={V.noRoot.body}>
              <Button size="lg" onClick={() => setFlow("create")} disabled={mismatch}>
                {V.noRoot.create}
              </Button>
              <Button size="lg" variant="ghost" onClick={() => setFlow("restore")} disabled={mismatch}>
                {V.noRoot.restore}
              </Button>
            </Centered>
          )}
        </>
      )}

      {(rooted || sec.state.closed) && (
        <>
          {!unlocked && rooted && (record ? <UnlockCard /> : flow === "restore" ? <RestoreKey onCancel={() => setFlow(null)} /> : (
            <Panel>
              This device has no key for this account. Restore it from your 24 words or backup file to withdraw, rotate or cancel exits. Your wallet alone can still request an exit.
              <div className="mt-3">
                <Button size="sm" onClick={() => setFlow("restore")}>
                  {V.noRoot.restore}
                </Button>
              </div>
            </Panel>
          ))}
          <div role="tablist" aria-label={V.title} className="no-scrollbar flex gap-1 overflow-x-auto border-b border-seam">
            {(Object.keys(V.tabs) as Tab[]).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn("relative h-12 shrink-0 px-4 text-sm font-semibold transition-colors", tab === t ? "text-mist" : "text-shade hover:text-mist")}
              >
                {V.tabs[t]}
                {tab === t && <motion.span layoutId="vault-tab" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-moon" />}
              </button>
            ))}
          </div>
          <AnimatePresence mode="wait">
            <motion.div key={tab} role="tabpanel" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
              {tab === "assets" && <AssetsTab />}
              {tab === "keys" && <KeysTab />}
              {tab === "exits" && <ExitsTab />}
              {tab === "activity" && <ActivityTab />}
            </motion.div>
          </AnimatePresence>
        </>
      )}
    </div>
  );
}

function RpcBadge({ agree, block }: { agree: boolean; block: bigint }) {
  return (
    <div className="flex items-center gap-2 text-xs text-shade">
      <span className={cn("size-2 rounded-full", agree ? "bg-moon" : "bg-ember")} aria-hidden />
      {agree ? V.rpcAgree : V.rpcMismatch.split(".")[0]} · block <span className="tnum font-mono">{block.toString()}</span>
    </div>
  );
}
