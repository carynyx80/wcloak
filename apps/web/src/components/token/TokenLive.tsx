"use client";

import { useEffect, useState } from "react";
import type { Address } from "viem";
import { copy, deployments, explorerAddress, explorerTx, PRODUCT_IDS } from "@qcloak/config";
import { CopyButton } from "@/components/ui/CopyButton";
import { Panel, Skeleton } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import { getTokenInfo, type TokenInfo } from "@/lib/token/api";
import { readTokenFigures, type TokenFigures } from "@/lib/token/chain";
import { formatAmount, formatDate } from "@/lib/token/units";

const T = copy.token;
const F = copy.token.figures;

type Load<T> = { state: "loading" } | { state: "ok"; data: T } | { state: "error" };

function useLoad<T>(fn: (() => Promise<T>) | null): Load<T> {
  const [s, setS] = useState<Load<T>>({ state: "loading" });
  useEffect(() => {
    if (!fn) return setS({ state: "error" });
    let live = true;
    fn()
      .then((data) => live && setS({ state: "ok", data }))
      .catch(() => live && setS({ state: "error" }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return s;
}

function Figure({ label, children, note, accent }: { label: string; children: React.ReactNode; note?: React.ReactNode; accent?: "moon" | "ember" }) {
  return (
    <div className="card relative overflow-hidden p-5 sm:p-6">
      {accent && <span aria-hidden className={cn("absolute inset-x-0 top-0 h-px", accent === "ember" ? "bg-ember/60" : "bg-moon/60")} />}
      <dt className="eyebrow">{label}</dt>
      <dd className="tnum mt-3 break-words font-mono text-[1.6rem] leading-tight text-mist sm:text-[1.9rem]">{children}</dd>
      {note && <dd className="mt-2 text-xs leading-relaxed text-shade">{note}</dd>}
    </div>
  );
}

/** Live figures for a launched token: supply, burned, prices, addresses, tips and buybacks. */
export function TokenLive({ token }: { token: Address }) {
  const credits = deployments.credits;
  const tipjar = deployments.tipjar;
  const chain = useLoad<TokenFigures>(() => readTokenFigures(token, credits));
  const api = useLoad<TokenInfo>(getTokenInfo);

  const fig = chain.state === "ok" ? chain.data : null;
  const info = api.state === "ok" ? api.data : null;
  const dec = fig?.decimals ?? 18;
  const sym = fig?.symbol || "";
  // All time tip jar burns from the API; the recent buyback list is only a fallback.
  const buybackBurned = info ? (info.burnedViaTipJar ?? info.buybacks.reduce((a, b) => a + b.tokenOut, 0n)) : null;
  const burned = fig?.creditsBurned != null ? fig.creditsBurned + (buybackBurned ?? 0n) : null;
  const sk = <Skeleton className="h-8 w-40 max-w-full" />;
  const err = <span className="text-base text-shade">{copy.proof.unavailable}</span>;

  return (
    <div className="space-y-6">
      <section aria-labelledby="figures">
        <h2 id="figures" className="sr-only">
          {F.title}
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Figure label={F.supply} accent="moon">
            {chain.state === "loading" ? sk : fig ? <>{formatAmount(fig.supply, dec, 2)} <span className="text-sm text-shade">{sym}</span></> : err}
          </Figure>
          <Figure
            label={F.burned}
            accent="ember"
            note={
              burned !== null && fig ? (
                <>
                  {F.fromCredits} {formatAmount(fig.creditsBurned ?? 0n, dec, 2)}
                  {buybackBurned !== null && tipjar && (
                    <>
                      {" · "}
                      {F.fromBuybacks} {formatAmount(buybackBurned, dec, 2)}
                    </>
                  )}
                </>
              ) : (
                F.burnedNote
              )
            }
          >
            {chain.state === "loading" ? sk : burned !== null ? <>{formatAmount(burned, dec, 2)} <span className="text-sm text-shade">{sym}</span></> : credits ? err : <span className="text-base text-shade">{copy.common.notSet}</span>}
          </Figure>
        </dl>
      </section>

      <section className="card overflow-hidden" aria-labelledby="prices">
        <h2 id="prices" className="px-5 pt-5 text-xl font-normal sm:px-7 sm:pt-6">
          {F.prices}
        </h2>
        {!credits ? (
          <p className="px-5 pb-5 pt-2 text-sm text-mist/70 sm:px-7">{F.creditsMissing}</p>
        ) : (
          <ul className="mt-3 divide-y divide-seam border-t border-seam">
            {PRODUCT_IDS.map((id) => {
              const p = T.products.items.find((x) => x.id === id)!;
              const price = fig?.prices?.[id];
              return (
                <li key={id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-4 sm:px-7">
                  <span className="font-semibold">{p.name}</span>
                  <span className="tnum font-mono text-sm">
                    {chain.state === "loading" ? (
                      <Skeleton className="h-5 w-28" />
                    ) : price === undefined ? (
                      copy.proof.unavailable
                    ) : price === 0n ? (
                      <span className="text-shade">{T.products.off}</span>
                    ) : (
                      <>
                        {formatAmount(price, dec, 4)} {sym} <span className="text-shade">{T.products.unit}</span>
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card overflow-hidden" aria-labelledby="addresses">
        <h2 id="addresses" className="px-5 pt-5 text-xl font-normal sm:px-7 sm:pt-6">
          {T.addresses.title}
        </h2>
        <ul className="mt-3 divide-y divide-seam border-t border-seam">
          {(
            [
              [T.addresses.token, token],
              [T.addresses.credits, credits],
              [T.addresses.tipjar, tipjar],
            ] as const
          ).map(([label, a]) => (
            <li key={label} className="grid gap-1 px-5 py-4 sm:grid-cols-[140px_1fr] sm:items-center sm:px-7">
              <span className="font-semibold">{label}</span>
              <span className="flex min-w-0 items-center gap-2">
                {a ? (
                  <>
                    <a href={explorerAddress(a)} target="_blank" rel="noreferrer noopener" className="link min-w-0 truncate font-mono text-sm">
                      {a}
                    </a>
                    <CopyButton value={a} />
                  </>
                ) : (
                  <span className="font-mono text-sm text-shade">{copy.common.notSet}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {tipjar && (
        <section className="card p-5 sm:p-7" aria-labelledby="tips">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="tips" className="text-xl font-normal">
              {F.buybacks}
            </h2>
            <span className="text-sm text-shade">
              {F.tips}: <span className="tnum font-mono text-mist">{info?.tipsWei != null ? `${formatAmount(info.tipsWei, 18, 4)} ETH` : api.state === "loading" ? "…" : copy.proof.unavailable}</span>
            </span>
          </div>
          {api.state === "error" && <Panel className="mt-4">{F.apiDown}</Panel>}
          {info && info.buybacks.length === 0 && <p className="mt-3 text-sm text-mist/70">{F.buybacksEmpty}</p>}
          {info && info.buybacks.length > 0 && (
            <ul className="mt-4 divide-y divide-seam">
              {info.buybacks.slice(0, 10).map((b, i) => (
                <li key={b.txHash ?? i} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm">
                  <span className="tnum font-mono">
                    {formatAmount(b.ethIn, 18, 4)} {F.ethIn}
                  </span>
                  <span className="tnum font-mono text-ember">
                    {formatAmount(b.tokenOut, dec, 2)} {F.burnedOut}
                  </span>
                  {b.time && <span className="text-xs text-shade">{formatDate(b.time)}</span>}
                  {b.txHash && (
                    <a className="link ml-auto font-mono text-xs" href={explorerTx(b.txHash)} target="_blank" rel="noreferrer noopener">
                      {b.txHash.slice(0, 12)}…
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
