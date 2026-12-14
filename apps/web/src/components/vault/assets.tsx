"use client";

import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { erc20Abi, getAddress, isAddress, type Address, type Hex } from "viem";
import { qcloakVaultAbi } from "@qcloak/abi";
import { activeChain, copy, stockTokens } from "@qcloak/config";
import { toHex, withdrawDigest } from "@qcloak/wots";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputCls, Panel, Skeleton } from "@/components/ui/Field";
import { Stepper, type StepState } from "@/components/ui/Stepper";
import { toast } from "@/components/ui/toast";
import { getEngine } from "@/lib/audio";
import { securityClients } from "@/lib/vault/chain";
import { jsonArgs, outbox, parseArgs } from "@/lib/vault/keystore";
import { cn } from "@/lib/cn";
import { useVault, useWallet, type Holding } from "./context";
import { errorText, fmt, groups, parseAmount, sendVault, waitIncluded } from "./tx";

const A = copy.vault.assets;

function Flash({ value, children }: { value: bigint; children: React.ReactNode }) {
  const prev = useRef(value);
  const [cls, setCls] = useState("");
  useEffect(() => {
    if (value > prev.current) setCls("flash-up");
    else if (value < prev.current) setCls("flash-down");
    prev.current = value;
    const t = setTimeout(() => setCls(""), 1300);
    return () => clearTimeout(t);
  }, [value]);
  return <span className={cls}>{children}</span>;
}

export function AssetsTab() {
  const { holdings, sec } = useVault();
  const [dep, setDep] = useState<Holding | null>(null);
  const [wd, setWd] = useState<Holding | null>(null);
  const closed = sec?.state.closed;
  return (
    <div className="space-y-4">
      <div className="card divide-y divide-seam overflow-hidden">
        {!holdings &&
          [0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-4 p-5">
              <Skeleton className="size-10 rounded-full" />
              <Skeleton className="h-5 w-40" />
              <Skeleton className="ml-auto h-5 w-24" />
            </div>
          ))}
        {holdings?.map((h) => (
          <div key={h.address} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-seam-strong bg-ink font-mono text-xs text-moon">
                {h.symbol.slice(0, 4)}
              </span>
              <div className="min-w-0">
                <div className="font-semibold">{h.symbol}</div>
                <div className="truncate text-xs text-shade">{h.name}</div>
              </div>
            </div>
            <div className="ml-auto text-right">
              <div className="tnum font-mono text-lg">
                <Flash value={h.vault}>{fmt(h.vault, h.decimalsLive)}</Flash>
              </div>
              <div className="tnum text-xs text-shade">
                {A.wallet}: {fmt(h.wallet, h.decimalsLive, 4)}
              </div>
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <Button size="sm" variant="ghost" className="flex-1 sm:flex-none" onClick={() => setDep(h)} disabled={closed}>
                {A.deposit}
              </Button>
              <Button size="sm" className="flex-1 sm:flex-none" onClick={() => setWd(h)} disabled={h.vault === 0n || closed}>
                {A.withdraw}
              </Button>
            </div>
          </div>
        ))}
      </div>
      <Panel>
        <strong className="text-mist">{A.stockSoon}</strong>
        <span className="mt-1 block text-shade">
          {A.stockSoonNote}{" "}
          <a className="link" href={stockTokens.disclaimerUrl} target="_blank" rel="noreferrer noopener">
            docs.robinhood.com/chain
          </a>
        </span>
      </Panel>
      <DepositDialog holding={dep} onClose={() => setDep(null)} />
      <WithdrawDialog holding={wd} onClose={() => setWd(null)} />
    </div>
  );
}

function DepositDialog({ holding, onClose }: { holding: Holding | null; onClose: () => void }) {
  const { vault, account, refresh } = useVault();
  const wallet = useWallet();
  const [amount, setAmount] = useState("");
  const [states, setStates] = useState<StepState[]>(["todo", "todo", "todo"]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setAmount("");
    setStates(["todo", "todo", "todo"]);
  }, [holding]);
  if (!holding) return <Dialog open={false} onClose={onClose} title="" children={null} />;
  const dec = holding.decimalsLive;
  const amt = parseAmount(amount, dec);
  const native = holding.kind === "native";
  const tooMuch = amt !== null && amt > holding.wallet;

  async function go() {
    if (!wallet || amt === null || amt === 0n || !holding) return;
    setBusy(true);
    try {
      if (native) {
        setStates(["done", "active", "todo"]);
        const h = await sendVault(wallet, vault, "depositNative", [], amt);
        setStates(["done", "done", "active"]);
        await waitIncluded(h);
      } else {
        const [client] = securityClients();
        const allowance = (await client.readContract({ address: holding.address, abi: erc20Abi, functionName: "allowance", args: [account, vault] })) as bigint;
        setStates(["active", "todo", "todo"]);
        if (allowance < amt) {
          const ah = await wallet.writeContract({
            address: holding.address,
            abi: erc20Abi,
            functionName: "approve",
            args: [vault, amt],
            chain: activeChain,
            account: wallet.account!,
          });
          await waitIncluded(ah);
        }
        setStates(["done", "active", "todo"]);
        const h = await sendVault(wallet, vault, "deposit", [holding.address, amt]);
        setStates(["done", "done", "active"]);
        await waitIncluded(h);
      }
      setStates(["done", "done", "done"]);
      getEngine().play("verified");
      toast(`${fmt(amt, dec)} ${holding.symbol} deposited.`, "ok");
      await refresh();
    } catch (e) {
      setStates((s) => s.map((x) => (x === "active" ? "error" : x)) as StepState[]);
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!holding} onClose={onClose} title={`${copy.vault.deposit.title} ${holding.symbol}`}>
      <div className="space-y-5">
        <Field
          label={copy.vault.deposit.amount}
          error={tooMuch ? "More than your wallet holds." : amount && amt === null ? `Use up to ${dec} decimals.` : null}
          hint={!native ? copy.vault.deposit.approveNote : undefined}
        >
          <div className="relative">
            <input inputMode="decimal" autoComplete="off" className={cn(inputCls, "pr-20 font-mono tnum")} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.0" />
            <button
              type="button"
              className="absolute right-2 top-1/2 h-8 -translate-y-1/2 rounded-lg px-3 text-xs font-semibold text-moon hover:bg-moon/10"
              onClick={() => setAmount(fmt(holding.wallet, dec, dec).replace(/,/g, ""))}
            >
              {copy.vault.deposit.max}
            </button>
          </div>
        </Field>
        <Stepper steps={copy.vault.deposit.steps} states={states} />
        <Button className="w-full" size="lg" disabled={busy || amt === null || amt === 0n || tooMuch} onClick={() => void go()}>
          {native ? copy.vault.deposit.send : copy.vault.deposit.approve}
        </Button>
      </div>
    </Dialog>
  );
}

function WithdrawDialog({ holding, onClose }: { holding: Holding | null; onClose: () => void }) {
  const { vault, account, sec, signer, used, signingBlocked, refresh, reloadLedger, reloadOutbox } = useVault();
  const wallet = useWallet();
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState("");
  const [fresh, setFresh] = useState<boolean | null>(null);
  const [review, setReview] = useState<{ leaf: number; digest: Hex; amt: bigint; to: Address } | null>(null);
  const [states, setStates] = useState<StepState[]>(["todo", "todo", "todo", "todo"]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setAmount("");
    setTo("");
    setReview(null);
    setStates(["todo", "todo", "todo", "todo"]);
  }, [holding]);
  const valid = isAddress(to.trim(), { strict: false });
  useEffect(() => {
    setFresh(null);
    if (!valid) return;
    let live = true;
    securityClients()[0]
      .getTransactionCount({ address: getAddress(to.trim()) })
      .then((n) => live && setFresh(n === 0))
      .catch(() => live && setFresh(null));
    return () => {
      live = false;
    };
  }, [to, valid]);
  if (!holding) return <Dialog open={false} onClose={onClose} title="" children={null} />;
  const dec = holding.decimalsLive;
  const amt = parseAmount(amount, dec);
  const tooMuch = amt !== null && amt > holding.vault;

  async function prepare() {
    if (!signer || !sec || amt === null || !holding) return;
    try {
      const leaf = await signer.nextLeaf(used);
      const toAddr = getAddress(to.trim());
      const digest = withdrawDigest({ chainId: activeChain.id, vault, account, root: sec.state.root, token: holding.address, to: toAddr, amount: amt, leaf });
      const onChain = (await securityClients()[0].readContract({
        address: vault,
        abi: qcloakVaultAbi,
        functionName: "withdrawDigest",
        args: [account, holding.address, toAddr, amt, leaf],
      })) as Hex;
      if (onChain.toLowerCase() !== digest.toLowerCase()) throw new Error("The vault computes a different digest than this device. Nothing was signed.");
      setReview({ leaf, digest, amt, to: toAddr });
    } catch (e) {
      toast(errorText(e), "error");
    }
  }

  async function signAndSend() {
    if (!review || !signer || !wallet || !holding || !sec) return;
    setBusy(true);
    const root = sec.state.root;
    try {
      const sig = await signer.signLeaf(review.leaf, review.digest);
      setStates(["done", "active", "todo", "todo"]);
      const args = [holding.address, review.to, review.amt, review.leaf, toHex(sig) as Hex] as const;
      await outbox.put({ id: `${root}:${review.leaf}`, root, leaf: review.leaf, fn: "withdraw", args: jsonArgs(args), createdAt: Date.now() });
      await reloadLedger();
      const hash = await sendVault(wallet, vault, "withdraw", args);
      await signer.markBroadcast(review.leaf, hash);
      await outbox.put({ id: `${root}:${review.leaf}`, root, leaf: review.leaf, fn: "withdraw", args: jsonArgs(args), txHash: hash, createdAt: Date.now() });
      await reloadOutbox();
      setStates(["done", "done", "active", "todo"]);
      await waitIncluded(hash);
      setStates(["done", "done", "done", "active"]);
      const burned = (await securityClients()[0].readContract({ address: vault, abi: qcloakVaultAbi, functionName: "isUsed", args: [root, review.leaf] })) as boolean;
      setStates(["done", "done", "done", burned ? "done" : "error"]);
      getEngine().play("burn");
      toast(`Key #${review.leaf} burned. ${fmt(review.amt, dec)} ${holding.symbol} sent.`, "ok");
      await refresh();
    } catch (e) {
      setStates((s) => s.map((x) => (x === "active" ? "error" : x)) as StepState[]);
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!holding} onClose={onClose} title={`${copy.vault.withdraw.title} ${holding.symbol}`}>
      {!review ? (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void prepare();
          }}
        >
          <Field label={copy.vault.deposit.amount} error={tooMuch ? "More than your vault balance." : null}>
            <div className="relative">
              <input inputMode="decimal" autoComplete="off" className={cn(inputCls, "pr-20 font-mono tnum")} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.0" />
              <button
                type="button"
                className="absolute right-2 top-1/2 h-8 -translate-y-1/2 rounded-lg px-3 text-xs font-semibold text-moon hover:bg-moon/10"
                onClick={() => setAmount(fmt(holding.vault, dec, dec).replace(/,/g, ""))}
              >
                {copy.vault.deposit.max}
              </button>
            </div>
          </Field>
          <Field
            label={copy.vault.withdraw.to}
            error={to && !valid ? "Not a valid address." : null}
            hint={valid ? (fresh === null ? undefined : fresh ? copy.vault.withdraw.fresh : copy.vault.withdraw.used) : undefined}
          >
            <input className={cn(inputCls, "font-mono text-sm")} autoComplete="off" spellCheck={false} value={to} onChange={(e) => setTo(e.target.value)} placeholder="0x…" />
          </Field>
          {valid && (
            <div>
              <div className="flex flex-wrap gap-1.5 font-mono text-sm">
                {groups(to.trim()).map((g, i) => (
                  <span key={i} className={cn("rounded-md border border-seam px-1.5 py-0.5", i % 2 ? "text-mist" : "text-moon")}>
                    {g}
                  </span>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-shade">{copy.vault.withdraw.checksum}</p>
            </div>
          )}
          {signingBlocked && <Panel tone="danger">{copy.vault.rpcMismatch}</Panel>}
          <Button type="submit" className="w-full" size="lg" disabled={!valid || amt === null || amt === 0n || tooMuch || signingBlocked || !signer}>
            {copy.vault.withdraw.review}
          </Button>
        </form>
      ) : (
        <div className="space-y-5">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-shade">{copy.vault.deposit.amount}</dt>
            <dd className="tnum font-mono">
              {fmt(review.amt, dec)} {holding.symbol}
            </dd>
            <dt className="text-shade">{copy.vault.withdraw.to}</dt>
            <dd className="break-all font-mono">{review.to}</dd>
            <dt className="text-shade">{copy.vault.withdraw.leaf}</dt>
            <dd className="tnum font-mono text-ember">#{review.leaf}</dd>
          </dl>
          <div>
            <div className="eyebrow">{copy.vault.withdraw.digest}</div>
            <div className="mt-2 break-all rounded-xl border border-seam bg-ink/50 p-3 font-mono text-xs text-moon">{review.digest}</div>
          </div>
          <Stepper steps={copy.vault.withdraw.steps} states={states} />
          <div className="flex gap-2">
            <Button className="flex-1" size="lg" onClick={() => void signAndSend()} disabled={busy || states[0] === "done" || signingBlocked}>
              {copy.vault.withdraw.sign}
            </Button>
            {states[0] === "todo" && (
              <Button variant="quiet" onClick={() => setReview(null)}>
                {copy.common.back}
              </Button>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function SignedTray() {
  const { sec, outboxEntries, used, ledgerSigned, vault, refresh, reloadOutbox } = useVault();
  const wallet = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  if (!sec) return null;
  const pending = outboxEntries.filter((e) => e.root.toLowerCase() === sec.state.root.toLowerCase() && !used(e.leaf) && ledgerSigned.has(e.leaf));
  if (pending.length === 0) return null;
  return (
    <motion.section initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-lamp/40 bg-lamp/[0.06] p-4 sm:p-5" aria-labelledby="tray-title">
      <h2 id="tray-title" className="text-lg font-normal text-lamp">
        {copy.vault.tray.title}
      </h2>
      <p className="mt-1 text-sm text-mist/75">{copy.vault.tray.body}</p>
      <ul className="mt-3 space-y-2">
        {pending.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-seam bg-ink/40 px-3 py-2 text-sm">
            <span className="font-mono">
              {e.fn} · key #{e.leaf}
            </span>
            {e.txHash && <span className="truncate font-mono text-xs text-shade">{e.txHash.slice(0, 14)}…</span>}
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              disabled={!wallet || busy === e.id}
              onClick={async () => {
                if (!wallet) return;
                setBusy(e.id);
                try {
                  const hash = await sendVault(wallet, vault, e.fn, parseArgs(e.args));
                  await outbox.put({ ...e, txHash: hash });
                  await reloadOutbox();
                  await waitIncluded(hash);
                  getEngine().play("burn");
                  await refresh();
                } catch (err) {
                  toast(errorText(err), "error");
                } finally {
                  setBusy(null);
                }
              }}
            >
              {copy.vault.tray.resend}
            </Button>
          </li>
        ))}
      </ul>
    </motion.section>
  );
}
