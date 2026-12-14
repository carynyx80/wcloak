"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { erc20Abi, getAddress, isAddress, type Address } from "viem";
import { useAccount, useSwitchChain, useWalletClient } from "wagmi";
import { qcloakCreditsAbi } from "@qcloak/abi";
import { activeChain, copy, explorerTx, PRODUCT_IDS, type ProductId } from "@qcloak/config";
import { Button } from "@/components/ui/Button";
import { Field, inputCls, Panel, Skeleton } from "@/components/ui/Field";
import { Stepper, type StepState } from "@/components/ui/Stepper";
import { toast } from "@/components/ui/toast";
import { Icon } from "@/components/shell/icons";
import { getEngine } from "@/lib/audio";
import { cn } from "@/lib/cn";
import { readPaidUntil, readPrices, readWalletToken } from "@/lib/token/chain";
import { clampUnits, extendPaidUntil, formatAmount, formatDate, MAX_UNITS, MIN_UNITS, nowSeconds, totalCost, UNIT } from "@/lib/token/units";
import { securityClients } from "@/lib/vault/chain";
import { alertsErrorText } from "./hooks";

const B = copy.alerts.buy;
const items = copy.token.products.items;
const icon = { 1: "alerts", 2: "priority", 3: "watch" } as const;
const quick = [1, 3, 6, 12];

export function BuyCredits({ token, credits, initialProduct = 1 }: { token: Address; credits: Address; initialProduct?: ProductId }) {
  const { address: account, chainId } = useAccount();
  const { data: wallet } = useWalletClient();
  const { switchChain } = useSwitchChain();
  const qc = useQueryClient();
  const uid = useId();
  const [product, setProduct] = useState<ProductId>(initialProduct);
  const [units, setUnits] = useState(1);
  const [gift, setGift] = useState(false);
  const [other, setOther] = useState("");
  const [states, setStates] = useState<StepState[]>(["todo", "todo", "todo"]);
  const [busy, setBusy] = useState(false);
  const [lastTx, setLastTx] = useState<string | null>(null);

  const beneficiary: Address | null = !gift ? (account ?? null) : isAddress(other.trim()) ? getAddress(other.trim()) : null;

  const q = useQuery({
    queryKey: ["buy-reads", account, beneficiary, token, credits],
    enabled: !!account && !!beneficiary,
    queryFn: async () => {
      const [prices, w, paid] = await Promise.all([readPrices(credits), readWalletToken(token, account!, credits), readPaidUntil(beneficiary!, credits)]);
      return { prices, ...w, paid };
    },
  });
  useEffect(() => setStates(["todo", "todo", "todo"]), [product, units, beneficiary]);

  const d = q.data;
  const price = d?.prices[product] ?? null;
  const total = price !== null ? totalCost(price, units) : null;
  const short = d && total !== null && total > d.balance;
  const off = price === 0n;
  const end = d ? extendPaidUntil(d.paid[product], nowSeconds(), units).validUntil : null;
  const wrongChain = chainId !== activeChain.id;
  const needsApprove = d && total !== null ? d.allowance < total : true;

  async function go() {
    if (!wallet || !account || !beneficiary || total === null || total === 0n) return;
    if (wrongChain) return switchChain({ chainId: activeChain.id });
    setBusy(true);
    setLastTx(null);
    const [client] = securityClients();
    try {
      setStates(["active", "todo", "todo"]);
      const allowance = (await client.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [account, credits] })) as bigint;
      if (allowance < total) {
        const ah = await wallet.writeContract({ address: token, abi: erc20Abi, functionName: "approve", args: [credits, total], chain: activeChain, account });
        const r = await client.waitForTransactionReceipt({ hash: ah, timeout: 180_000 });
        if (r.status !== "success") throw new Error("The approval was included but reverted.");
      }
      setStates(["done", "active", "todo"]);
      const { request } = await client.simulateContract({
        address: credits,
        abi: qcloakCreditsAbi,
        functionName: "buy",
        args: [product, units, beneficiary],
        account,
        chain: activeChain,
      } as never);
      const h = await wallet.writeContract(request as never);
      setLastTx(h);
      setStates(["done", "done", "active"]);
      const r = await client.waitForTransactionReceipt({ hash: h, timeout: 180_000 });
      if (r.status !== "success") throw new Error("The purchase was included but reverted.");
      setStates(["done", "done", "done"]);
      getEngine().play("verified");
      const paid = await readPaidUntil(beneficiary, credits);
      toast(`${B.done} ${formatDate(paid[product])}.`, "ok");
      await Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ["alerts-status"] })]);
    } catch (e) {
      setStates((s) => s.map((x) => (x === "active" ? "error" : x)) as StepState[]);
      toast(alertsErrorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const dec = d?.decimals ?? 18;

  return (
    <section className="card p-5 sm:p-7" aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className="text-2xl font-normal">
        {B.title}
      </h2>

      <fieldset className="mt-5">
        <legend className="text-sm font-medium text-mist/85">{B.product}</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {PRODUCT_IDS.map((id) => {
            const it = items.find((x) => x.id === id)!;
            const p = d?.prices[id];
            const sel = product === id;
            return (
              <label
                key={id}
                className={cn(
                  "relative flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors sm:flex-col sm:gap-2",
                  sel ? "border-moon/70 bg-moon/[0.06] shadow-[0_0_0_1px_var(--moon)_inset]" : "border-seam-strong hover:border-moon/40",
                  "has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-moon",
                )}
              >
                <input type="radio" name={`${uid}-p`} className="sr-only" checked={sel} onChange={() => setProduct(id)} />
                <span className={cn("mt-0.5 shrink-0", sel ? "text-moon" : "text-shade")}>{Icon[icon[id]]("size-5")}</span>
                <span className="min-w-0">
                  <span className="block font-semibold">{it.name}</span>
                  <span className="tnum mt-0.5 block font-mono text-xs text-shade">
                    {!d ? "…" : p === 0n ? copy.token.products.off : p !== undefined ? `${formatAmount(p, dec, 4)}` : ""}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-5">
        <span className="text-sm font-medium text-mist/85" id={`${uid}-u`}>
          {B.length}
        </span>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <div role="group" aria-labelledby={`${uid}-u`} className="flex items-center rounded-full border border-seam-strong bg-ink/50">
            <button
              type="button"
              aria-label={B.fewer}
              disabled={units <= MIN_UNITS}
              onClick={() => setUnits((u) => clampUnits(u - 1))}
              className="flex size-11 items-center justify-center rounded-full text-xl text-mist hover:text-moon disabled:opacity-30"
            >
              −
            </button>
            <output aria-live="polite" className="tnum w-24 text-center font-mono text-sm">
              {units} {units === 1 ? B.month : B.months}
            </output>
            <button
              type="button"
              aria-label={B.more}
              disabled={units >= MAX_UNITS}
              onClick={() => setUnits((u) => clampUnits(u + 1))}
              className="flex size-11 items-center justify-center rounded-full text-xl text-mist hover:text-moon disabled:opacity-30"
            >
              +
            </button>
          </div>
          <div className="flex gap-1.5">
            {quick.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setUnits(n)}
                aria-pressed={units === n}
                className={cn(
                  "h-9 min-w-11 rounded-full border px-3 font-mono text-xs transition-colors",
                  units === n ? "border-moon/70 text-moon" : "border-seam text-shade hover:text-mist",
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-shade">
          {Number((BigInt(units) * UNIT) / 86_400n)} {B.inTotal} {B.lengthHint}
        </p>
      </div>

      <div className="mt-5">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" checked={gift} onChange={(e) => setGift(e.target.checked)} className="size-4 accent-[var(--moon)]" />
          {B.gift}
        </label>
        {gift && (
          <Field label={B.beneficiary} className="mt-2" error={other && !isAddress(other.trim()) ? copy.alerts.watchlist.invalid : null}>
            <input className={cn(inputCls, "font-mono text-sm")} placeholder="0x…" value={other} onChange={(e) => setOther(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
        )}
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-3 rounded-2xl border border-seam bg-ink/40 p-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="eyebrow">{B.total}</dt>
          <dd className="tnum mt-1 font-mono text-base text-mist">{q.isLoading ? <Skeleton className="h-5 w-20" /> : total !== null ? formatAmount(total, dec, 4) : "…"}</dd>
        </div>
        <div>
          <dt className="eyebrow">{B.wallet}</dt>
          <dd className={cn("tnum mt-1 font-mono text-base", short ? "text-ember" : "text-mist")}>{q.isLoading ? <Skeleton className="h-5 w-20" /> : d ? formatAmount(d.balance, dec, 4) : "…"}</dd>
        </div>
        <div className="col-span-2 sm:col-span-1">
          <dt className="eyebrow">{B.newEnd}</dt>
          <dd className="tnum mt-1 font-mono text-base text-moon">{end !== null && !off ? formatDate(end) : "…"}</dd>
        </div>
      </dl>

      {q.isError && <Panel tone="danger" className="mt-4">{alertsErrorText(q.error)}</Panel>}
      {off && <Panel tone="warn" className="mt-4">{B.off}</Panel>}
      {short && !off && <p className="mt-3 text-sm text-ember">{B.short}</p>}

      <Stepper className="mt-6" steps={B.steps} states={states} />
      <Button className="mt-5 w-full" size="lg" disabled={busy || !wallet || !beneficiary || !d || off || !!short || total === null} onClick={() => void go()}>
        {wrongChain ? copy.vault.switchChain.cta : needsApprove ? B.approve : B.buy}
      </Button>
      <p className="mt-3 text-xs leading-relaxed text-shade">{B.approveNote}</p>
      {lastTx && (
        <a className="link mt-2 inline-block font-mono text-xs" href={explorerTx(lastTx)} target="_blank" rel="noreferrer noopener">
          {lastTx.slice(0, 14)}…
        </a>
      )}
    </section>
  );
}
