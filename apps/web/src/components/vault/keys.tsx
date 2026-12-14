"use client";

import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { encodeFunctionData, getAddress, isAddress, parseAbiItem, type Address, type Hex } from "viem";
import { qcloakVaultAbi } from "@qcloak/abi";
import { activeChain, copy, explorerTx } from "@qcloak/config";
import { cancelDigest, createSigner, deriveSeeds, IndexedDBLedger, rotateDigest, toBytes, toHex } from "@qcloak/wots";
import { apiUrl } from "@/env";
import { KeyMeter } from "@/components/KeyMeter";
import { ExitAlertsCard, RelayPriorityPill } from "@/components/alerts/VaultBits";
import { Button } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";
import { Dialog } from "@/components/ui/Dialog";
import { Field, inputCls, Panel, Skeleton } from "@/components/ui/Field";
import { Stepper, type StepState } from "@/components/ui/Stepper";
import { toast } from "@/components/ui/toast";
import { getEngine } from "@/lib/audio";
import { buildInWorker } from "@/lib/treeWorker";
import { securityClients } from "@/lib/vault/chain";
import { jsonArgs, keystore, outbox, sealKey, unlockKey } from "@/lib/vault/keystore";
import { useVault, useWallet } from "./context";
import { errorText, fmt, sendVault, waitIncluded } from "./tx";

const K = copy.vault.keys;
const E = copy.vault.exits;

/* ------------------------------------------------------------------ activity (shared) */

type Activity = { name: string; tx: Hex; block: bigint; leaf?: number; detail: string };

const EVENTS = [
  "event RootSet(address indexed account, bytes32 indexed root)",
  "event Deposited(address indexed account, address indexed token, uint256 amount)",
  "event Withdrawn(address indexed account, address indexed token, address to, uint256 amount, uint32 leaf)",
  "event ExitRequested(address indexed account, uint64 indexed nonce, address to, uint64 unlockAt, uint64 expiresAt)",
  "event ExitCancelled(address indexed account, uint64 indexed nonce, uint32 leaf, bool wasPending)",
  "event ExitExecuted(address indexed account, uint64 indexed nonce, address to)",
  "event RootRotated(address indexed account, bytes32 indexed oldRoot, bytes32 indexed newRoot)",
  "event ClosedClaim(address indexed account, address indexed token, address to, uint256 amount)",
] as const;

export function useActivity() {
  const { vault, account } = useVault();
  return useQuery({
    queryKey: ["activity", vault, account],
    queryFn: async (): Promise<Activity[]> => {
      const client = securityClients()[0];
      const head = await client.getBlockNumber();
      const from = head > 200_000n ? head - 200_000n : 0n;
      const all = await Promise.all(
        EVENTS.map((ev) =>
          client.getLogs({ address: vault, event: parseAbiItem(ev) as never, args: { account } as never, fromBlock: from, toBlock: head }),
        ),
      );
      const rows: Activity[] = [];
      (all.flat() as unknown as { transactionHash: Hex; blockNumber: bigint }[]).forEach((l) => {
        const a = (l as unknown as { args: Record<string, unknown>; eventName: string }).args;
        const name = (l as unknown as { eventName: string }).eventName;
        const leaf = typeof a.leaf === "number" ? a.leaf : undefined;
        let detail = "";
        if (name === "Deposited" || name === "Withdrawn" || name === "ClosedClaim") detail = `${String(a.amount)} of ${String(a.token).slice(0, 10)}…`;
        if (name === "ExitRequested") detail = `nonce ${String(a.nonce)} → ${String(a.to).slice(0, 10)}…`;
        if (name === "ExitCancelled") detail = `nonce ${String(a.nonce)}${a.wasPending ? "" : " (stale)"}`;
        rows.push({ name, tx: l.transactionHash as Hex, block: l.blockNumber as bigint, leaf, detail });
      });
      return rows.sort((x, y) => Number(y.block - x.block)).slice(0, 50);
    },
    staleTime: 30_000,
  });
}

export function ActivityTab() {
  const q = useActivity();
  if (q.isLoading)
    return (
      <div className="card space-y-3 p-5">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  if (q.error) return <Panel tone="warn">{errorText(q.error)}</Panel>;
  if (!q.data?.length) return <Panel>{copy.vault.activity.empty}</Panel>;
  return (
    <ul className="card divide-y divide-seam">
      {q.data.map((r) => (
        <li key={r.tx + r.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm sm:px-5">
          <span className="font-semibold">{r.name}</span>
          <span className="text-shade">{r.detail}</span>
          {r.leaf !== undefined && <span className="font-mono text-xs text-ember">key #{r.leaf}</span>}
          <a href={explorerTx(r.tx)} target="_blank" rel="noreferrer noopener" className="link ml-auto font-mono text-xs">
            {r.tx.slice(0, 12)}…
          </a>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ keys + rotate */

export function KeysTab() {
  const { used, usedCount, ledgerRetired, ledgerSigned, signer, sec } = useVault();
  const activity = useActivity();
  const [next, setNext] = useState<number | null>(null);
  const [rotating, setRotating] = useState(false);
  useEffect(() => {
    if (!signer) return;
    signer
      .nextLeaf(used)
      .then(setNext)
      .catch(() => setNext(null));
  }, [signer, used, ledgerSigned, ledgerRetired]);
  const unavailable = new Set([...ledgerRetired, ...ledgerSigned]);
  let left = 0;
  for (let l = 0; l < 1024; l++) if (!used(l) && !unavailable.has(l)) left++;
  const txByLeaf = new Map<number, string>();
  activity.data?.forEach((a) => a.leaf !== undefined && txByLeaf.set(a.leaf, a.tx));
  return (
    <div className="space-y-4">
      {left <= 16 ? <Panel tone="danger">{K.urgent}</Panel> : left <= 64 ? <Panel tone="warn">{K.nudge}</Panel> : null}
      <div className="card p-5 sm:p-7">
        <h2 className="mb-4 text-2xl font-normal">{K.meter}</h2>
        <KeyMeter isUsed={used} isRetired={(l) => ledgerRetired.has(l)} next={next} usedCount={usedCount} txOf={(l) => txByLeaf.get(l)} />
      </div>
      <div className="card flex flex-wrap items-center gap-4 p-5 sm:p-7">
        <div className="max-w-xl">
          <h3 className="text-xl font-normal">{K.rotate}</h3>
          <p className="mt-1 text-sm leading-relaxed text-mist/70">{K.rotateBody}</p>
        </div>
        <Button className="ml-auto" variant="ghost" onClick={() => setRotating(true)} disabled={!signer || !sec?.agree}>
          {K.rotate}
        </Button>
      </div>
      <RotateDialog open={rotating} onClose={() => setRotating(false)} />
    </div>
  );
}

function RotateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { vault, account, sec, signer, unlocked, used, setUnlocked, setRecord, refresh } = useVault();
  const wallet = useWallet();
  const [pw, setPw] = useState("");
  const [done, setDone] = useState(0);
  const [states, setStates] = useState<StepState[]>(["todo", "todo", "todo", "todo"]);
  const [busy, setBusy] = useState(false);
  const steps = ["Build new tree", "Sign old + new", "Sent", "Included"];

  async function go() {
    if (!unlocked || !signer || !wallet || !sec) return;
    setBusy(true);
    try {
      await unlockKey(unlocked.record, pw); // proves the password before any work
      const epoch = unlocked.epoch + 1;
      setStates(["active", "todo", "todo", "todo"]);
      const tree = await buildInWorker({ M: unlocked.M, chainId: activeChain.id, vault, epoch }, (d) => setDone(d));
      setStates(["done", "active", "todo", "todo"]);
      const oldRoot = sec.state.root;
      const newRoot = toHex(tree.root) as Hex;
      const d = rotateDigest({ chainId: activeChain.id, vault, account, oldRoot, newRoot });
      const oldLeaf = await signer.nextLeaf(used);
      const oldSig = await signer.signLeaf(oldLeaf, d);
      const seeds = deriveSeeds(unlocked.M, activeChain.id, toBytes(vault, 20), epoch);
      const newSigner = createSigner({ tree, skSeed: seeds.skSeed, ledger: new IndexedDBLedger() });
      const newLeaf = 0;
      const newSig = await newSigner.signLeaf(newLeaf, d);
      const args = [newRoot, oldLeaf, toHex(oldSig), newLeaf, toHex(newSig)] as const;
      await outbox.put({ id: `${oldRoot}:${oldLeaf}`, root: oldRoot, leaf: oldLeaf, fn: "rotateRoot", args: jsonArgs(args), createdAt: Date.now() });
      setStates(["done", "done", "active", "todo"]);
      const hash = await sendVault(wallet, vault, "rotateRoot", args);
      await signer.markBroadcast(oldLeaf, hash);
      setStates(["done", "done", "done", "active"]);
      await waitIncluded(hash);
      setStates(["done", "done", "done", "done"]);
      const rec = await sealKey({ password: pw, M: unlocked.M, tree, account, chainId: activeChain.id, vault, epoch });
      await keystore.put(rec);
      setRecord(rec);
      setUnlocked({ M: unlocked.M, seeds, tree, epoch, record: rec });
      getEngine().play("draw");
      toast(`Rotated to epoch ${epoch}. Your words stay the same.`, "ok");
      await refresh();
    } catch (e) {
      setStates((s) => s.map((x) => (x === "active" ? "error" : x)) as StepState[]);
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onClose={onClose} title={K.rotate}>
      <div className="space-y-5">
        <p className="text-sm leading-relaxed text-mist/75">{K.rotateBody}</p>
        <Field label={copy.vault.create.password} hint="Needed to re-encrypt the new tree on this device.">
          <input type="password" className={inputCls} value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        {states[0] === "active" && (
          <div className="tnum font-mono text-xs text-shade">
            {done} / 1,024 · {(done * 1005).toLocaleString("en-US")} / 1,029,120 hashes
          </div>
        )}
        <Stepper steps={steps} states={states} />
        <Button className="w-full" size="lg" onClick={() => void go()} disabled={busy || !pw || states[3] === "done"}>
          {K.rotate}
        </Button>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ exits */

function when(ts: bigint) {
  return new Date(Number(ts) * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function Countdown({ to }: { to: bigint }) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  let s = Math.max(0, Number(to) - now);
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  return (
    <span className="tnum font-mono text-lamp">
      {d}d {String(h).padStart(2, "0")}h {String(m).padStart(2, "0")}m {String(s).padStart(2, "0")}s
    </span>
  );
}

export function ExitsTab() {
  const { sec, vault, account, holdings, refresh } = useVault();
  const wallet = useWallet();
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  if (!sec) return null;
  const st = sec.state;

  const act = async (fn: "requestExit" | "executeExit", args: readonly unknown[]) => {
    if (!wallet) return;
    setBusy(true);
    try {
      const h = await sendVault(wallet, vault, fn, args);
      await waitIncluded(h);
      getEngine().play(fn === "executeExit" ? "draw" : "alarm");
      await refresh();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  if (st.closed)
    return (
      <div className="space-y-4">
        <Panel tone="warn">{E.closed}</Panel>
        <div className="card divide-y divide-seam">
          {holdings
            ?.filter((h) => h.vault > 0n)
            .map((h) => (
              <div key={h.address} className="flex items-center gap-4 p-4">
                <span className="font-semibold">{h.symbol}</span>
                <span className="tnum ml-auto font-mono">{fmt(h.vault, h.decimalsLive)}</span>
                <Button
                  size="sm"
                  disabled={busy || !wallet}
                  onClick={async () => {
                    if (!wallet) return;
                    setBusy(true);
                    try {
                      const hash = await sendVault(wallet, vault, "claimClosed", [h.address, account]);
                      await waitIncluded(hash);
                      await refresh();
                    } catch (e) {
                      toast(errorText(e), "error");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {E.claim}
                </Button>
              </div>
            ))}
        </div>
      </div>
    );

  return (
    <div className="space-y-4">
      <div className="card p-5 sm:p-7">
        <h2 className="text-2xl font-normal">{E.title}</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-mist/70">{E.body}</p>
        {(st.exitState === 1 || st.exitState === 2) && (
          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-seam p-4">
              <dt className="eyebrow">{E.unlocksAt}</dt>
              <dd className="mt-1">{when(st.exit.unlockAt)}</dd>
              {st.exitState === 1 && (
                <dd className="mt-1">
                  <Countdown to={st.exit.unlockAt} />
                </dd>
              )}
            </div>
            <div className="rounded-xl border border-seam p-4">
              <dt className="eyebrow">{E.expiresAt}</dt>
              <dd className="mt-1">{when(st.exit.expiresAt)}</dd>
              <dd className="mt-1">
                <Countdown to={st.exit.expiresAt} />
              </dd>
            </div>
          </dl>
        )}
        {st.exitState === 2 && (
          <Button className="mt-5" variant="danger" disabled={busy} onClick={() => void act("executeExit", [])}>
            {E.execute}
          </Button>
        )}
        {(st.exitState === 0 || st.exitState === 3) && (
          <form
            className="mt-5 flex max-w-xl flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (isAddress(to.trim())) void act("requestExit", [getAddress(to.trim())]);
            }}
          >
            <Field label={E.to} className="flex-1">
              <input className={inputCls + " font-mono text-sm"} placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Button type="submit" variant="ghost" disabled={busy || !isAddress(to.trim())}>
              {E.request}
            </Button>
          </form>
        )}
        {st.exitState === 0 && <p className="mt-4 text-sm text-shade">{E.none}</p>}
      </div>
      <ExitAlertsCard account={account} />
    </div>
  );
}

/* ------------------------------------------------------------------ pending-exit alarm */

export function ExitAlarm() {
  const { sec, vault, account, signer, used, refresh, unlocked } = useVault();
  const wallet = useWallet();
  const [busy, setBusy] = useState(false);
  const [calldata, setCalldata] = useState<Hex | null>(null);
  useEffect(() => {
    if (sec && (sec.state.exitState === 1 || sec.state.exitState === 2)) getEngine().play("alarm");
  }, [sec?.state.exitState, sec]);
  if (!sec || !(sec.state.exitState === 1 || sec.state.exitState === 2)) return null;
  const st = sec.state;

  async function signCancel() {
    if (!signer) throw new Error("Unlock your key first.");
    if (!sec?.agree) throw new Error(copy.vault.rpcMismatch);
    const leaf = await signer.nextLeaf(used);
    const d = cancelDigest({ chainId: activeChain.id, vault, account, root: st.root, exitNonce: st.exit.nonce });
    const sig = toHex(await signer.signLeaf(leaf, d)) as Hex;
    const args = [account, st.exit.nonce, leaf, sig] as const;
    await outbox.put({ id: `${st.root}:${leaf}`, root: st.root, leaf, fn: "cancelExit", args: jsonArgs(args), createdAt: Date.now() });
    return { leaf, sig, args };
  }

  const viaWallet = async () => {
    if (!wallet) return;
    setBusy(true);
    try {
      const { args, leaf } = await signCancel();
      const h = await sendVault(wallet, vault, "cancelExit", args);
      await signer!.markBroadcast(leaf, h);
      await waitIncluded(h);
      getEngine().play("verified");
      toast("Exit cancelled. One key was burned.", "ok");
      await refresh();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const viaRelay = async () => {
    if (!apiUrl) return;
    setBusy(true);
    try {
      const { leaf, sig } = await signCancel();
      const r = await fetch(`${apiUrl}/v1/relay/cancel`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ account, nonce: st.exit.nonce.toString(), leaf, sig }),
      });
      const j = (await r.json().catch(() => ({}))) as { queued?: boolean; id?: string; error?: string };
      if (!r.ok || !j.queued) throw new Error(j.error ?? `Relay answered ${r.status}`);
      toast(`Queued with the relay (${j.id}). Watch this page for the cancellation.`, "ok");
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const viaCopy = async () => {
    setBusy(true);
    try {
      const { args } = await signCancel();
      setCalldata(encodeFunctionData({ abi: qcloakVaultAbi, functionName: "cancelExit", args }));
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      role="alert"
      className="relative overflow-hidden rounded-[22px] border border-ember/60 bg-ember/[0.09] p-5 shadow-[0_0_60px_-20px_var(--ember)] sm:p-7"
    >
      <div className="flex flex-wrap items-start gap-4">
        <span className="mt-1 size-3 shrink-0 animate-pulse rounded-full bg-ember shadow-[0_0_14px_var(--ember)]" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-normal text-mist">{copy.vault.alarm.title}</h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-mist/80">{copy.vault.alarm.body}</p>
          <p className="mt-2 text-sm text-mist/70">
            → <span className="font-mono">{st.exit.to}</span> · nonce {st.exit.nonce.toString()} · {st.exitState === 1 ? <>unlocks in <Countdown to={st.exit.unlockAt} /></> : <>open now, expires in <Countdown to={st.exit.expiresAt} /></>}
          </p>
          {!unlocked && <p className="mt-3 text-sm text-lamp">Unlock your key on this device to cancel.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="danger" disabled={busy || !signer || !wallet} onClick={() => void viaWallet()}>
              {copy.vault.alarm.cancelWallet}
            </Button>
            <Button variant="ghost" disabled={busy || !signer || !apiUrl} onClick={() => void viaRelay()} title={apiUrl ? undefined : "Relay not configured for this deployment"}>
              {copy.vault.alarm.cancelRelay}
              <RelayPriorityPill account={account} />
            </Button>
            <Button variant="ghost" disabled={busy || !signer} onClick={() => void viaCopy()}>
              {copy.vault.alarm.cancelCopy}
            </Button>
          </div>
          {calldata && (
            <div className="mt-4">
              <p className="text-xs text-shade">{copy.vault.alarm.copyNote}</p>
              <div className="mt-2 flex items-start gap-2 rounded-xl border border-seam bg-ink/60 p-3">
                <code className="max-h-28 flex-1 overflow-y-auto break-all font-mono text-[11px] text-mist/80">
                  to: {vault}
                  {"\n"}data: {calldata}
                </code>
                <CopyButton value={calldata} />
              </div>
            </div>
          )}
          <a href="/guides/withdraw-fresh" className="link mt-4 inline-block text-sm">
            {copy.vault.alarm.moveAll}
          </a>
        </div>
      </div>
    </motion.section>
  );
}

export type { Address };
