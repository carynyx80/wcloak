"use client";

import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import type { Hex } from "viem";
import { activeChain, copy } from "@qcloak/config";
import {
  createSigner,
  decrypt,
  deriveSeeds,
  IndexedDBLedger,
  discoverEpoch,
  encrypt,
  highestUsed,
  mnemonic,
  toBytes,
  toHex,
  type BackupFile,
  type Tree,
} from "@qcloak/wots";
import { Button } from "@/components/ui/Button";
import { Field, inputCls, Panel } from "@/components/ui/Field";
import { Stepper } from "@/components/ui/Stepper";
import { toast } from "@/components/ui/toast";
import { getEngine } from "@/lib/audio";
import { buildInWorker } from "@/lib/treeWorker";
import { usedLeaves } from "@/lib/vault/chain";
import { keyId, keystore, sealKey, unlockKey } from "@/lib/vault/keystore";
import { cn } from "@/lib/cn";
import { useVault, useWallet } from "./context";
import { downloadJson, errorText, sendVault, waitIncluded } from "./tx";

const V = copy.vault;

function BuildProgress({ done, label }: { done: number; label: string }) {
  return (
    <div aria-live="polite">
      <div className="flex justify-between text-sm">
        <span className="text-mist/80">{label}</span>
        <span className="tnum font-mono">{done.toLocaleString("en-US")} / 1,024</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-weave-2">
        <motion.div className="h-full rounded-full bg-moon" animate={{ width: `${(done / 1024) * 100}%` }} transition={{ duration: 0.2 }} />
      </div>
      <div className="tnum mt-2 font-mono text-xs text-shade">{(done * 67 * 15).toLocaleString("en-US")} / 1,029,120 chain hashes</div>
    </div>
  );
}

function PasswordFields({ onSubmit, cta, busy }: { onSubmit: (pw: string) => void; cta: string; busy?: boolean }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const err = a.length > 0 && a.length < 10 ? V.create.passwordShort : b.length > 0 && a !== b ? V.create.passwordMismatch : null;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!err && a.length >= 10 && a === b) onSubmit(a);
      }}
    >
      <Field label={V.create.password} hint={V.create.passwordHint}>
        <input type="password" autoComplete="new-password" className={inputCls} value={a} onChange={(e) => setA(e.target.value)} />
      </Field>
      <Field label={V.create.passwordConfirm} error={err}>
        <input type="password" autoComplete="new-password" className={inputCls} value={b} onChange={(e) => setB(e.target.value)} />
      </Field>
      <Button type="submit" disabled={busy || a.length < 10 || a !== b}>
        {cta}
      </Button>
    </form>
  );
}

type CreateStep = "explain" | "password" | "build" | "words" | "confirm" | "backup" | "setroot" | "done";

export function CreateKey({ onCancel }: { onCancel: () => void }) {
  const { vault, account, setRecord, setUnlocked, refresh, sec } = useVault();
  const wallet = useWallet();
  const [step, setStep] = useState<CreateStep>("explain");
  const [done, setDone] = useState(0);
  const [words, setWords] = useState<string>("");
  const [pw, setPw] = useState("");
  const [tree, setTree] = useState<Tree | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const [txState, setTxState] = useState<("todo" | "active" | "done" | "error")[]>(["todo", "todo"]);
  const picks = useMemo(() => {
    const idx = Array.from({ length: 24 }, (_, i) => i);
    const r = new Uint32Array(24);
    crypto.getRandomValues(r);
    for (let i = 23; i > 0; i--) {
      const j = r[i] % (i + 1);
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return idx.slice(0, 3).sort((a, b) => a - b);
  }, []);

  const steps: CreateStep[] = ["password", "build", "words", "confirm", "backup", "setroot"];
  const idx = steps.indexOf(step);

  async function build(password: string) {
    setPw(password);
    setStep("build");
    const w = mnemonic.generate();
    setWords(w);
    const M = mnemonic.toEntropy(w);
    try {
      const t = await buildInWorker({ M, chainId: activeChain.id, vault, epoch: 0 }, (d) => setDone(d));
      setTree(t);
      setStep("words");
      getEngine().play("verified");
    } catch (e) {
      toast(errorText(e), "error");
      setStep("password");
    }
  }

  async function backupAndStore() {
    if (!tree) return;
    setBusy(true);
    try {
      const M = mnemonic.toEntropy(words);
      const file = await encrypt(M, pw, { account, chainId: activeChain.id, vault });
      downloadJson(`vault-backup-${account.slice(2, 8).toLowerCase()}-${activeChain.id}.json`, file);
      const rec = await sealKey({ password: pw, M, tree, account, chainId: activeChain.id, vault, epoch: 0 });
      await keystore.put(rec);
      setRecord(rec);
      setStep("setroot");
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  async function setRoot() {
    if (!tree || !wallet) return;
    setBusy(true);
    setTxState(["active", "todo"]);
    try {
      const hash = await sendVault(wallet, vault, "setRoot", [toHex(tree.root)]);
      setTxState(["done", "active"]);
      await waitIncluded(hash);
      setTxState(["done", "done"]);
      const M = mnemonic.toEntropy(words);
      setUnlocked({ M, seeds: deriveSeeds(M, activeChain.id, toBytes(vault, 20), 0), tree, epoch: 0, record: (await keystore.get(keyId(activeChain.id, vault, account)))! });
      setWords("");
      getEngine().play("draw");
      await refresh();
      setStep("done");
    } catch (e) {
      setTxState((s) => s.map((x) => (x === "active" ? "error" : x)) as typeof s);
      toast(errorText(e), "error");
    } finally {
      setBusy(false);
    }
  }

  const wordList = words ? words.split(" ") : [];

  return (
    <div className="card p-5 sm:p-8">
      {step !== "explain" && step !== "done" && (
        <div className="mb-7 flex gap-1.5" aria-hidden>
          {steps.map((s, i) => (
            <span key={s} className={cn("h-1 flex-1 rounded-full", i <= idx ? "bg-moon" : "bg-weave-2")} />
          ))}
        </div>
      )}
      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.2 }}>
          {step === "explain" && (
            <div className="max-w-xl">
              <h2 className="text-3xl font-light">{V.create.explainTitle}</h2>
              <ul className="mt-5 space-y-3">
                {V.create.explain.map((t, i) => (
                  <li key={i} className="flex gap-3 text-[0.98rem] leading-relaxed text-mist/80">
                    <span className="mt-0.5 font-mono text-sm text-moon">0{i + 1}</span>
                    {t}
                  </li>
                ))}
              </ul>
              <div className="mt-7 flex gap-2">
                <Button onClick={() => setStep("password")}>{V.create.begin}</Button>
                <Button variant="quiet" onClick={onCancel}>
                  {copy.common.cancel}
                </Button>
              </div>
            </div>
          )}
          {step === "password" && (
            <div className="max-w-md">
              <h2 className="mb-5 text-3xl font-light">{V.create.passwordTitle}</h2>
              <PasswordFields onSubmit={(p) => void build(p)} cta={V.create.build} />
            </div>
          )}
          {step === "build" && (
            <div className="max-w-xl">
              <h2 className="text-3xl font-light">{V.create.buildingTitle}</h2>
              <p className="mb-6 mt-2 text-mist/70">{V.create.buildingNote}</p>
              <BuildProgress done={done} label={V.create.buildingTitle} />
            </div>
          )}
          {step === "words" && (
            <div>
              <h2 className="text-3xl font-light">{V.create.wordsTitle}</h2>
              <p className="mt-2 max-w-xl text-mist/70">{V.create.wordsBody}</p>
              <ol className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {wordList.map((w, i) => (
                  <li key={i} className="flex items-center gap-3 rounded-xl border border-seam bg-ink/50 px-3 py-2.5 font-mono text-sm">
                    <span className="w-5 text-right text-xs text-shade">{i + 1}</span>
                    <span className="select-all">{w}</span>
                  </li>
                ))}
              </ol>
              <Button className="mt-6" onClick={() => setStep("confirm")}>
                {V.create.wordsDone}
              </Button>
            </div>
          )}
          {step === "confirm" && (
            <form
              className="max-w-md space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                const ok = picks.every((p) => (answers[p] ?? "").trim().toLowerCase() === wordList[p]);
                setWrong(!ok);
                if (ok) setStep("backup");
              }}
            >
              <h2 className="text-3xl font-light">{V.create.confirmTitle}</h2>
              {picks.map((p) => (
                <Field key={p} label={`${V.create.confirmWord} ${p + 1}`}>
                  <input
                    className={inputCls}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={answers[p] ?? ""}
                    onChange={(e) => setAnswers((a) => ({ ...a, [p]: e.target.value }))}
                  />
                </Field>
              ))}
              {wrong && <p className="text-sm text-ember">{V.create.confirmWrong}</p>}
              <div className="flex gap-2">
                <Button type="submit">{V.create.confirm}</Button>
                <Button type="button" variant="quiet" onClick={() => setStep("words")}>
                  {copy.common.back}
                </Button>
              </div>
            </form>
          )}
          {step === "backup" && (
            <div className="max-w-xl">
              <h2 className="text-3xl font-light">{V.create.backupTitle}</h2>
              <p className="mt-2 text-mist/70">{V.create.backupBody}</p>
              <Button className="mt-6" onClick={() => void backupAndStore()} disabled={busy}>
                {busy ? copy.common.loading : V.create.backupDownload}
              </Button>
            </div>
          )}
          {step === "setroot" && tree && (
            <div className="max-w-xl">
              <h2 className="text-3xl font-light">{V.create.setRootTitle}</h2>
              <p className="mt-2 text-mist/70">{V.create.setRootBody}</p>
              <div className="mt-4 break-all rounded-xl border border-seam bg-ink/50 p-3 font-mono text-xs text-moon">{toHex(tree.root)}</div>
              <Stepper className="mt-6" steps={["Sent", "Included"]} states={txState} />
              <Button className="mt-6" onClick={() => void setRoot()} disabled={busy || !sec?.agree}>
                {V.create.setRoot}
              </Button>
            </div>
          )}
          {step === "done" && (
            <div className="max-w-xl">
              <h2 className="text-3xl font-light text-moon">{V.create.doneTitle}</h2>
              <p className="mt-2 text-mist/70">{V.create.doneBody}</p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export function RestoreKey({ onCancel }: { onCancel: () => void }) {
  const { vault, account, sec, setRecord, setUnlocked } = useVault();
  const [mode, setMode] = useState<"words" | "file">("words");
  const [words, setWords] = useState("");
  const [file, setFile] = useState<BackupFile | null>(null);
  const [filePw, setFilePw] = useState("");
  const [phase, setPhase] = useState<"input" | "password" | "working" | "notfound" | "done">("input");
  const [M, setM] = useState<Uint8Array | null>(null);
  const [epochNow, setEpochNow] = useState(0);
  const [done, setDone] = useState(0);
  const [found, setFound] = useState<{ epoch: number; retired: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function readSecret() {
    setErr(null);
    try {
      if (mode === "words") setM(mnemonic.toEntropy(words));
      else {
        if (!file) return;
        const r = await decrypt(file, filePw);
        setM(r.M);
      }
      setPhase("password");
    } catch (e) {
      setErr(errorText(e));
    }
  }

  async function run(devicePw: string) {
    if (!M || !sec) return;
    setPhase("working");
    try {
      const target = sec.state.root;
      let lastTree: (Tree & { ms: number }) | null = null;
      let epoch: number | null = 0;
      if (BigInt(target) !== 0n) {
        epoch = await discoverEpoch(
          M,
          activeChain.id,
          toBytes(vault, 20),
          target,
          255,
          async (seeds) => {
            lastTree = await buildInWorker(seeds, (d) => setDone(d));
            return lastTree.root;
          },
          (e) => setEpochNow(e),
        );
        if (epoch === null) {
          setPhase("notfound");
          return;
        }
      } else {
        lastTree = await buildInWorker({ M, chainId: activeChain.id, vault, epoch: 0 }, (d) => setDone(d));
      }
      const tree = lastTree!;
      const rec = await sealKey({ password: devicePw, M, tree, account, chainId: activeChain.id, vault, epoch });
      await keystore.put(rec);
      setRecord(rec);
      const u = await unlockKey(rec, devicePw);
      const s = createSigner({ tree: u.tree, skSeed: u.seeds.skSeed, ledger: new IndexedDBLedger() });
      const retired = await s.retireAfterRestore(BigInt(target) !== 0n ? highestUsed(usedLeaves(sec.state.bitmap)) : -1);
      setFound({ epoch, retired: retired.length });
      setUnlocked(u);
      setPhase("done");
      getEngine().play("verified");
    } catch (e) {
      setErr(errorText(e));
      setPhase("password");
    }
  }

  return (
    <div className="card p-5 sm:p-8">
      <h2 className="text-3xl font-light">{V.restore.title}</h2>
      {phase === "input" && (
        <div className="mt-5 max-w-xl space-y-4">
          <div role="tablist" className="inline-flex rounded-full border border-seam p-1">
            {(["words", "file"] as const).map((m) => (
              <button
                key={m}
                role="tab"
                type="button"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={cn("h-9 rounded-full px-4 text-sm font-medium", mode === m ? "bg-weave-2 text-mist" : "text-shade")}
              >
                {m === "words" ? V.restore.words : V.restore.file}
              </button>
            ))}
          </div>
          {mode === "words" ? (
            <Field label={V.restore.words}>
              <textarea
                rows={4}
                className={cn(inputCls, "h-auto py-3 font-mono text-sm")}
                placeholder={V.restore.wordsPlaceholder}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={words}
                onChange={(e) => setWords(e.target.value)}
              />
            </Field>
          ) : (
            <>
              <Field label={V.restore.file}>
                <input
                  type="file"
                  accept="application/json,.json"
                  className="block w-full text-sm text-shade file:mr-4 file:h-10 file:rounded-full file:border-0 file:bg-weave-2 file:px-4 file:text-mist"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setFile(JSON.parse(await f.text()) as BackupFile);
                    } catch {
                      setErr("That file is not a backup file.");
                    }
                  }}
                />
              </Field>
              <Field label={V.restore.filePassword}>
                <input type="password" className={inputCls} value={filePw} onChange={(e) => setFilePw(e.target.value)} />
              </Field>
            </>
          )}
          {err && <p className="text-sm text-ember">{err}</p>}
          <div className="flex gap-2">
            <Button onClick={() => void readSecret()} disabled={mode === "words" ? !words.trim() : !file || !filePw}>
              {copy.common.next}
            </Button>
            <Button variant="quiet" onClick={onCancel}>
              {copy.common.cancel}
            </Button>
          </div>
        </div>
      )}
      {phase === "password" && (
        <div className="mt-5 max-w-md">
          <p className="mb-4 text-mist/70">{V.create.passwordHint}</p>
          {err && <p className="mb-3 text-sm text-ember">{err}</p>}
          <PasswordFields onSubmit={(p) => void run(p)} cta={V.restore.run} />
        </div>
      )}
      {phase === "working" && (
        <div className="mt-5 max-w-xl space-y-3">
          <p className="text-mist/80">
            {V.restore.discovering} · epoch <span className="tnum font-mono text-moon">{epochNow}</span>
          </p>
          <BuildProgress done={done} label={`epoch ${epochNow}`} />
        </div>
      )}
      {phase === "notfound" && (
        <Panel tone="danger" className="mt-5 max-w-xl">
          {V.restore.notFound}
        </Panel>
      )}
      {phase === "done" && found && (
        <div className="mt-5 max-w-xl space-y-4">
          <Panel tone="ok">
            {V.restore.found} <span className="font-mono text-moon">{found.epoch}</span>.
          </Panel>
          <Panel tone="warn">
            <strong className="block text-mist">{V.restore.retireTitle}</strong>
            {V.restore.retireBody} ({found.retired} keys)
          </Panel>
        </div>
      )}
    </div>
  );
}

export function UnlockCard() {
  const { record, setUnlocked, setRecord, sec } = useVault();
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pct, setPct] = useState(0);
  if (!record) return null;
  const stale = sec && sec.state.root.toLowerCase() !== record.root.toLowerCase();
  return (
    <div className="card max-w-lg p-5 sm:p-8">
      <h2 className="text-3xl font-light">{V.unlock.title}</h2>
      <p className="mt-2 text-mist/70">{V.unlock.body}</p>
      {stale && (
        <Panel tone="warn" className="mt-4">
          This device holds a key for root <span className="font-mono">{record.root.slice(0, 10)}…</span>, but the vault now has a different root for this account. Restore from your words to load the current one.
          <button type="button" className="link mt-2 block" onClick={() => setRecord(null)}>
            {V.restore.title}
          </button>
        </Panel>
      )}
      <form
        className="mt-5 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(null);
          try {
            setUnlocked(await unlockKey(record, pw, setPct));
            getEngine().play("draw");
          } catch {
            setErr(V.unlock.wrong);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={V.create.password} error={err}>
          <input type="password" autoComplete="current-password" className={inputCls} value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        <Button type="submit" disabled={busy || !pw}>
          {busy ? `${Math.round(pct * 100)}%` : V.unlock.cta}
        </Button>
      </form>
    </div>
  );
}

export type { Hex };
