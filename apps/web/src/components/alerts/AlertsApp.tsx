"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAccount } from "wagmi";
import { copy, deployments, PRODUCT_IDS, type ProductId } from "@qcloak/config";
import { apiUrl } from "@/env";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Panel, Skeleton } from "@/components/ui/Field";
import { Icon } from "@/components/shell/icons";
import { cn } from "@/lib/cn";
import { messageHeader } from "@/lib/token/message";
import { daysLeft, formatDate, nowSeconds } from "@/lib/token/units";
import { BuyCredits } from "./BuyCredits";
import { Channels } from "./Channels";
import { Watchlist } from "./Watchlist";
import { alertsErrorText, useAccountStatus, useTokenInfo, type AccountStatus } from "./hooks";

const A = copy.alerts;
const items = copy.token.products.items;
const icon = { 1: "alerts", 2: "priority", 3: "watch" } as const;

function Steps({ at }: { at: number }) {
  return (
    <ol className="no-scrollbar -mx-1 mb-6 flex gap-2 overflow-x-auto px-1 text-xs" aria-label="Steps">
      {A.steps.map((s, i) => (
        <li
          key={s}
          aria-current={i === at ? "step" : undefined}
          className={cn(
            "flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5",
            i < at ? "border-moon/40 text-moon" : i === at ? "border-moon/70 bg-moon/[0.08] text-mist" : "border-seam text-shade",
          )}
        >
          <span className="tnum font-mono">{i < at ? "✓" : i + 1}</span>
          {s}
        </li>
      ))}
    </ol>
  );
}

export function AlertsApp() {
  const token = deployments.token;
  const credits = deployments.credits;
  if (!token || !credits) return <NotLaunched />;
  return <Connected token={token} credits={credits} />;
}

function NotLaunched() {
  return (
    <div className="space-y-6">
      <Steps at={-1} />
      <div className="rounded-[22px] border border-dashed border-lamp/40 bg-lamp/[0.04] p-6 sm:p-8">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-lamp/40 px-2.5 py-1 text-xs font-semibold text-lamp">
          <span aria-hidden className="size-1.5 rounded-full bg-lamp" />
          {copy.token.notLaunched.badge}
        </span>
        <h2 className="mt-4 text-2xl font-normal">{A.notLaunched.title}</h2>
        <p className="mt-2 max-w-2xl leading-relaxed text-mist/75">{A.notLaunched.body}</p>
        <ButtonLink href="/token" variant="ghost" className="mt-5">
          {A.notLaunched.link}
          {Icon.arrow("size-4")}
        </ButtonLink>
      </div>
      <Products />
      <SignNote />
    </div>
  );
}

function Products({ status }: { status?: AccountStatus | null }) {
  const now = nowSeconds();
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-3 [&>*]:min-w-0">
      {items.map((p) => {
        const until = status?.paidUntil[p.id as ProductId] ?? null;
        const active = until !== null && now < until;
        return (
          <li key={p.id} className={cn("card relative overflow-hidden p-5", active && "border-moon/40")}>
            {active && <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-moon/70" />}
            <div className="flex items-center justify-between">
              <span className={cn("flex size-10 items-center justify-center rounded-xl border", active ? "border-moon/50 text-moon" : "border-seam-strong text-shade")}>
                {Icon[icon[p.id]]("size-5")}
              </span>
              {status !== undefined && (
                <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", active ? "bg-moon/10 text-moon" : "bg-weave-2 text-shade")}>
                  {active ? A.status.active : A.status.inactive}
                </span>
              )}
            </div>
            <h3 className="mt-4 text-lg font-semibold">{p.name}</h3>
            {status === undefined ? (
              <p className="mt-1 text-sm leading-relaxed text-mist/70">{p.short}</p>
            ) : status === null ? (
              <Skeleton className="mt-2 h-4 w-32" />
            ) : (
              <p className="tnum mt-1 text-sm text-mist/75">
                {until === null ? (
                  <span className="text-shade">{p.short}</span>
                ) : active ? (
                  <>
                    {A.status.until} {formatDate(until)} <span className="text-shade">· {daysLeft(until, now)} {copy.alerts.buy.days}</span>
                  </>
                ) : (
                  <span className="text-shade">
                    {A.status.ended} {formatDate(until)}
                  </span>
                )}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SignNote({ account }: { account?: string }) {
  const sample = [messageHeader, "action: subscribe-exit-watch", `account: ${account ?? "0x…"}`, "channel: webhook:https://…", "nonce: 3f9c…", "issued: 2026-01-01T00:00:00.000Z"].join("\n");
  return (
    <section className="card p-5 sm:p-7" aria-labelledby="sign-note">
      <h2 id="sign-note" className="text-xl font-normal">
        {A.sign.title}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-mist/70">{A.sign.body}</p>
      <pre className="mt-4 overflow-x-auto whitespace-pre-wrap break-all rounded-xl border border-seam bg-ink/60 p-4 font-mono text-[0.78rem] leading-relaxed text-mist/80">{sample}</pre>
    </section>
  );
}

function Connected({ token, credits }: { token: `0x${string}`; credits: `0x${string}` }) {
  const { address, isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const params = useSearchParams();
  const status = useAccountStatus(address);
  const info = useTokenInfo();
  const want = Number(params?.get("product"));
  const initialProduct = (PRODUCT_IDS as readonly number[]).includes(want) ? (want as ProductId) : 1;

  if (!isConnected || !address)
    return (
      <div className="space-y-6">
        <Steps at={0} />
        <div className="card flex flex-col items-start gap-4 p-6 sm:p-8">
          <span className="flex size-12 items-center justify-center rounded-2xl border border-moon/40 bg-moon/[0.08] text-moon">{Icon.alerts("size-6")}</span>
          <h2 className="text-2xl font-normal">{A.connect.title}</h2>
          <p className="max-w-xl leading-relaxed text-mist/75">{A.connect.body}</p>
          <Button size="lg" onClick={openConnectModal}>
            {copy.shell.connect}
          </Button>
        </div>
        <Products />
        <SignNote />
      </div>
    );

  const s = status.data ?? null;
  const now = nowSeconds();
  const active = (p: ProductId) => !!s && s.paidUntil[p] !== null && now < s.paidUntil[p]!;
  const anyActive = active(1) || active(2) || active(3);
  const channelsAvail = info.data?.channels ?? null;
  const at = !anyActive ? 1 : 2;

  return (
    <div className="space-y-6">
      <Steps at={at} />
      <div>
        <h2 className="sr-only">{A.status.title}</h2>
        <Products status={status.isLoading ? null : s} />
        {status.isError && <Panel tone="danger" className="mt-4">{alertsErrorText(status.error)}</Panel>}
        {s?.apiError && !s.apiError.notConfigured && <p className="mt-3 text-xs text-shade">{A.status.chainNote}</p>}
      </div>

      {!apiUrl && <Panel tone="warn">{A.noApi}</Panel>}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <BuyCredits token={token} credits={credits} initialProduct={initialProduct} />
        <div className="space-y-6">
          {apiUrl && <Channels account={address} available={channelsAvail} exitWatchActive={active(1)} canAdd={active(1) || active(3)} />}
          {apiUrl && <Watchlist account={address} slots={s?.scanSlots ?? 0} />}
          {!apiUrl && <SignNote account={address} />}
        </div>
      </div>
      {apiUrl && <SignNote account={address} />}
      <p className="text-sm text-shade">
        {copy.token.vault.title}.{" "}
        <Link href="/token" className="link">
          {copy.nav.token}
        </Link>
      </p>
    </div>
  );
}
