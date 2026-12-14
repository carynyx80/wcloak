"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRef, useState } from "react";
import { keccak_256 } from "@noble/hashes/sha3";
import { utf8ToBytes } from "@noble/hashes/utils";
import {
  createSigner,
  deriveSeeds,
  digits,
  LeafAlreadySignedError,
  MemoryLedger,
  SIG_BYTES,
  toHex,
  verify,
  type Signer,
  type Tree,
} from "@qcloak/wots";
import { copy } from "@qcloak/config";
import { Button } from "@/components/ui/Button";
import { KeyMeter } from "@/components/KeyMeter";
import { getEngine } from "@/lib/audio";
import { buildInWorker } from "@/lib/treeWorker";
import { cn } from "@/lib/cn";

const C = copy.lock.toy;
/** Fixed, public demo seed. It guards nothing. */
const DEMO_M = keccak_256(utf8ToBytes("public demo seed / guards nothing / not for funds"));
const DEMO_VAULT = new Uint8Array(20);

type Ready = { tree: Tree & { ms: number }; signer: Signer; used: Set<number> };
type Last = { leaf: number; digest: string; digits: number[]; ok: boolean; message: string };

export function BurnToy() {
  const [phase, setPhase] = useState<"idle" | "building" | "ready">("idle");
  const [done, setDone] = useState(0);
  const [msg, setMsg] = useState<string>(C.messageDefault);
  const [last, setLast] = useState<Last | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [, force] = useState(0);
  const state = useRef<Ready | null>(null);

  async function build() {
    setPhase("building");
    const seeds = deriveSeeds(DEMO_M, 0, DEMO_VAULT, 0);
    const tree = await buildInWorker(seeds, (d) => {
      setDone(d);
      if (d % 64 === 0) getEngine().play("tick");
    });
    state.current = { tree, signer: createSigner({ tree, skSeed: seeds.skSeed, ledger: new MemoryLedger() }), used: new Set() };
    setPhase("ready");
    getEngine().play("verified");
  }

  async function signNext() {
    const s = state.current;
    if (!s) return;
    setRefusal(null);
    const m = keccak_256(utf8ToBytes(msg));
    const leaf = await s.signer.nextLeaf(s.used);
    const sig = await s.signer.signLeaf(leaf, m);
    const ok = verify(m, s.tree.root, leaf, sig);
    s.used.add(leaf);
    setLast({ leaf, digest: toHex(m), digits: digits(m), ok, message: msg });
    getEngine().play("burn");
    if (ok) setTimeout(() => getEngine().play("verified"), 180);
    force((x) => x + 1);
  }

  async function resignSame() {
    const s = state.current;
    if (!s || !last) return;
    const other = keccak_256(utf8ToBytes(last.message + " (and something else)"));
    try {
      await s.signer.signLeaf(last.leaf, other);
      setRefusal(null);
    } catch (e) {
      if (e instanceof LeafAlreadySignedError) {
        setRefusal(C.refused);
        getEngine().play("alarm");
      } else throw e;
    }
  }

  const s = state.current;
  const next = s ? [...Array(1024).keys()].find((l) => !s.used.has(l)) ?? null : null;

  return (
    <div className="card grain relative overflow-hidden p-5 sm:p-8">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-2xl font-normal sm:text-3xl">{C.title}</h3>
        <span className="rounded-full border border-ember/40 bg-ember/10 px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-ember">
          {C.label}
        </span>
      </div>
      <p className="mt-3 max-w-2xl text-[0.95rem] leading-relaxed text-mist/70">{C.body}</p>

      <div className="mt-7 grid gap-8 lg:grid-cols-[1.1fr_1fr]">
        <div>
          {phase === "idle" && (
            <Button onClick={() => void build()} size="lg">
              {C.build}
            </Button>
          )}
          {phase === "building" && (
            <div aria-live="polite">
              <div className="flex justify-between text-sm">
                <span className="text-mist/80">{C.building}</span>
                <span className="tnum font-mono text-mist">{done} / 1,024</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-weave-2">
                <motion.div className="h-full rounded-full bg-moon" animate={{ width: `${(done / 1024) * 100}%` }} transition={{ duration: 0.2 }} />
              </div>
              <div className="tnum mt-2 font-mono text-xs text-shade">
                {(done * 67 * 15).toLocaleString("en-US")} / 1,029,120 {C.hashes}
              </div>
            </div>
          )}
          {phase === "ready" && s && (
            <div className="space-y-4">
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-shade">{C.root}</dt>
                <dd className="truncate font-mono text-moon/90">{toHex(s.tree.root)}</dd>
                <dt className="text-shade">{C.timing}</dt>
                <dd className="tnum font-mono">{(s.tree.ms / 1000).toFixed(2)} s</dd>
              </dl>
              <label className="block">
                <span className="text-sm text-mist/70">{C.messageLabel}</span>
                <input
                  value={msg}
                  onChange={(e) => setMsg(e.target.value)}
                  maxLength={120}
                  className="mt-1.5 h-12 w-full rounded-xl border border-seam-strong bg-ink/60 px-4 text-mist outline-none transition-colors focus:border-moon"
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void signNext()} disabled={!msg}>
                  {C.sign}
                </Button>
                {last && (
                  <Button variant="ghost" onClick={() => void resignSame()}>
                    {C.resign}
                  </Button>
                )}
              </div>
              <AnimatePresence>
                {refusal && (
                  <motion.p
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    role="alert"
                    className="rounded-xl border border-ember/40 bg-ember/10 p-3 text-sm text-mist"
                  >
                    {refusal}
                  </motion.p>
                )}
              </AnimatePresence>
              {last && (
                <motion.div key={last.leaf} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <span>
                      {C.leaf} <span className="tnum font-mono text-ember">#{last.leaf}</span>
                    </span>
                    <span className="text-shade">
                      {C.sigBytes} <span className="tnum font-mono text-mist">{SIG_BYTES.toLocaleString("en-US")} B</span>
                    </span>
                    <span className={cn("inline-flex items-center gap-1.5", last.ok ? "text-moon" : "text-ember")}>
                      <span className={cn("size-2 rounded-full", last.ok ? "bg-moon" : "bg-ember")} />
                      {last.ok ? C.verified : "✗"}
                    </span>
                  </div>
                  <div>
                    <div className="eyebrow">{C.revealed}</div>
                    <div className="mt-2 flex h-20 items-end gap-[2px]" aria-hidden>
                      {last.digits.map((d, i) => (
                        <motion.span
                          key={i}
                          initial={{ height: 0 }}
                          animate={{ height: `${((d + 1) / 16) * 100}%` }}
                          transition={{ delay: i * 0.006, type: "spring", stiffness: 260, damping: 22 }}
                          className={cn("flex-1 rounded-t-[2px]", i >= 64 ? "bg-lamp/80" : "bg-moon/70")}
                        />
                      ))}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-shade">{C.revealedHint}</p>
                  </div>
                </motion.div>
              )}
            </div>
          )}
        </div>
        <div className={cn("transition-opacity", phase === "ready" ? "opacity-100" : "opacity-35")}>
          <KeyMeter
            isUsed={(l) => !!s?.used.has(l)}
            next={phase === "ready" ? next : null}
            usedCount={s?.used.size ?? 0}
          />
        </div>
      </div>
    </div>
  );
}
