"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { createPublicClient, erc20Abi, formatEther, http, type Address } from "viem";
import { mainnet } from "viem/chains";
import { copy, ethereumRpc, mainnetTokens, robinhood, securityRpcs } from "@qcloak/config";
import { apiUrl } from "@/env";
import { Button } from "@/components/ui/Button";
import { inputCls, Panel, Skeleton } from "@/components/ui/Field";
import { getEngine } from "@/lib/audio";
import { cn } from "@/lib/cn";
import { classifyBtc, classifyEvm, sats, type BtcFacts, type Result } from "@/lib/scan/classify";
import { detect } from "@/lib/scan/detect";
import { fmt } from "@/components/vault/tx";

const S = copy.scan;

type Outcome = { result: Result; facts: [string, string][]; kind: string };

async function scanEvm(address: Address): Promise<Outcome> {
  const rh = createPublicClient({ chain: robinhood, transport: http(securityRpcs(robinhood.id)[0], { timeout: 15_000 }) });
  const eth = createPublicClient({ chain: mainnet, transport: http(ethereumRpc, { timeout: 15_000 }) });
  const read = async (c: typeof rh | typeof eth, name: string) => {
    const [nonce, code, balanceWei] = await Promise.all([c.getTransactionCount({ address }), c.getCode({ address }), c.getBalance({ address })]);
    return { chain: name, nonce, code: code ?? "0x", balanceWei };
  };
  const settled = await Promise.allSettled([read(rh, robinhood.name), read(eth, "Ethereum")]);
  const ok = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  if (!ok.length) throw new Error(S.error);
  const facts: [string, string][] = [];
  for (const f of ok) {
    facts.push([`${f.chain} · transactions sent`, f.nonce.toLocaleString("en-US")]);
    facts.push([`${f.chain} · account type`, f.code === "0x" ? "key-controlled (EOA)" : f.code.toLowerCase().startsWith("0xef0100") ? "EOA with EIP-7702 delegation" : "contract"]);
    facts.push([`${f.chain} · ETH`, Number(formatEther(f.balanceWei)).toLocaleString("en-US", { maximumFractionDigits: 6 })]);
  }
  settled.forEach((s, i) => s.status === "rejected" && facts.push([[robinhood.name, "Ethereum"][i], copy.proof.unavailable]));
  const tokenReads = await Promise.allSettled(
    mainnetTokens
      .filter((t) => t.kind !== "native")
      .map(async (t) => {
        const [b, d] = await Promise.all([
          rh.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
          rh.readContract({ address: t.address, abi: erc20Abi, functionName: "decimals" }),
        ]);
        return [`${robinhood.name} · ${t.symbol}`, fmt(b, Number(d))] as [string, string];
      }),
  );
  tokenReads.forEach((r) => r.status === "fulfilled" && facts.push(r.value));
  return { result: classifyEvm(ok), facts, kind: "EVM address" };
}

async function scanBtc(address: string): Promise<Outcome> {
  if (!apiUrl) throw new Error(S.btcUnavailable);
  const r = await fetch(`${apiUrl}/v1/scan/btc/${encodeURIComponent(address)}`);
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { message?: string } | null)?.message ?? S.error);
  const f = (await r.json()) as BtcFacts;
  const facts: [string, string][] = [
    ["Address type", f.type.toUpperCase()],
    ["Transactions", f.txCount.toLocaleString("en-US")],
    ["Outputs received", f.fundedTxoCount.toLocaleString("en-US")],
    ["Outputs spent", f.spentTxoCount.toLocaleString("en-US")],
    ["Balance", sats(f.balance)],
  ];
  if (f.firstSpend) facts.push(["First spend", f.firstSpend.time ? new Date(f.firstSpend.time * 1000).toISOString().slice(0, 10) : "unconfirmed"]);
  return { result: classifyBtc(f), facts, kind: `Bitcoin · ${f.type.toUpperCase()}` };
}

export function ScanApp() {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Outcome | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    setErr(null);
    setOut(null);
    const d = detect(input);
    if (d.kind === "invalid") {
      setErr(S.invalid);
      return;
    }
    setBusy(true);
    try {
      const o = d.kind === "evm" ? await scanEvm(d.address) : await scanBtc(d.address);
      setOut(o);
      getEngine().play(o.result.verdict === "exposed" ? "burn" : "verified");
    } catch (e) {
      setErr(e instanceof Error ? e.message : S.error);
    } finally {
      setBusy(false);
    }
  }

  const tone = out?.result.verdict === "exposed" ? "ember" : out?.result.verdict === "hidden" ? "moon" : "shade";
  return (
    <div className="space-y-6">
      <form
        className="card grain flex flex-col gap-3 p-4 sm:flex-row sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label className="flex-1">
          <span className="sr-only">Address</span>
          <input
            className={cn(inputCls, "h-14 font-mono text-sm sm:text-base")}
            placeholder={S.placeholder}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <Button type="submit" size="lg" disabled={busy || !input.trim()} className="h-14">
          {busy ? copy.common.loading : S.run}
        </Button>
      </form>
      <p className="text-sm text-shade">{S.privacy}</p>
      {err && <Panel tone="danger">{err}</Panel>}
      {busy && (
        <div className="card space-y-3 p-6">
          <Skeleton className="h-10 w-56" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>
      )}
      <AnimatePresence>
        {out && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <div className="card overflow-hidden">
              <div className={cn("border-b border-seam p-6", tone === "ember" ? "bg-ember/[0.07]" : tone === "moon" ? "bg-moon/[0.06]" : "")}>
                <div className="eyebrow">{out.kind}</div>
                <div className={cn("mt-2 font-display text-4xl font-light", tone === "ember" ? "text-ember" : tone === "moon" ? "text-moon" : "text-mist")}>
                  {S.verdict[out.result.verdict]}
                </div>
              </div>
              <div className="p-6">
                <h3 className="eyebrow">{S.reasons}</h3>
                <ul className="mt-3 space-y-2.5">
                  {out.result.reasons.map((r) => (
                    <li key={r} className="flex gap-2.5 leading-relaxed text-mist/85">
                      <span className={cn("mt-2 size-1.5 shrink-0 rounded-full", tone === "ember" ? "bg-ember" : "bg-moon")} aria-hidden />
                      {r}
                    </li>
                  ))}
                </ul>
                <h3 className="eyebrow mt-7">{S.fixes}</h3>
                <ol className="mt-3 space-y-2.5">
                  {out.result.fixes.map((f, i) => (
                    <li key={f} className="flex gap-3 leading-relaxed text-mist/85">
                      <span className="font-mono text-sm text-moon">{i + 1}</span>
                      {f}
                    </li>
                  ))}
                </ol>
              </div>
            </div>
            <div className="card p-6">
              <h3 className="eyebrow">{S.facts}</h3>
              <dl className="mt-3 divide-y divide-seam text-sm">
                {out.facts.map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-2.5">
                    <dt className="text-shade">{k}</dt>
                    <dd className="tnum text-right font-mono">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
