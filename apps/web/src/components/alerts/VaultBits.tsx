"use client";

import type { Address } from "viem";
import { copy, PRODUCT } from "@qcloak/config";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/shell/icons";
import { formatDate, nowSeconds } from "@/lib/token/units";
import { useAccountStatus } from "./hooks";

const X = copy.vault.exitAlerts;

function useActiveUntil(account: Address | undefined, product: 1 | 2 | 3): bigint | null {
  const s = useAccountStatus(account);
  const until = s.data?.paidUntil[product] ?? null;
  return until !== null && nowSeconds() < until ? until : null;
}

/** Small card on the vault Exits tab that points to /alerts (or shows Exit Watch is on). */
export function ExitAlertsCard({ account }: { account: Address }) {
  const until = useActiveUntil(account, PRODUCT.exitWatch);
  return (
    <aside className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:p-6" aria-label={X.title}>
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-moon/40 bg-moon/[0.07] text-moon">{Icon.alerts("size-5")}</span>
      <div className="min-w-0 flex-1">
        <div className="eyebrow">{X.eyebrow}</div>
        {until ? (
          <p className="mt-1 text-sm text-mist/80">
            {X.active} <span className="tnum font-mono text-moon">{formatDate(until)}</span>
          </p>
        ) : (
          <>
            <h3 className="mt-1 text-lg font-semibold">{X.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-mist/70">{X.body}</p>
          </>
        )}
        <p className="mt-1 text-xs text-shade">{X.outside}</p>
      </div>
      <ButtonLink href={until ? "/alerts" : "/alerts?product=1"} variant={until ? "ghost" : "primary"} size="sm" className="self-start sm:self-center">
        {until ? X.manage : X.cta}
      </ButtonLink>
    </aside>
  );
}

/** "Priority" pill next to the relay option when the account holds active Relay priority. */
export function RelayPriorityPill({ account }: { account: Address }) {
  const until = useActiveUntil(account, PRODUCT.relayPriority);
  if (!until) return null;
  return (
    <span
      title={copy.vault.alarm.priorityTitle}
      className="ml-1 inline-flex items-center gap-1 rounded-full bg-moon/15 px-2 py-0.5 text-[0.68rem] font-semibold uppercase tracking-wider text-moon"
    >
      {Icon.priority("size-3")}
      {copy.vault.alarm.priority}
      <span className="sr-only">. {copy.vault.alarm.priorityTitle}</span>
    </span>
  );
}
