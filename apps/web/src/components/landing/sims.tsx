"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useMemo, useRef, useState } from "react";
import { keccak_256 } from "@noble/hashes/sha3";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import { copy } from "@qcloak/config";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { getEngine } from "@/lib/audio";
import { label as bitLabel, run, sample, type Circuit, type Gate } from "@/lib/sim/statevector";
import { bases, powers, shor } from "@/lib/sim/shor";
import { SimCard } from "./parts";

const S = copy.story;

/* ------------------------------------------------------------------ doubling */

function fmtBytes(b: number) {
  const u = ["bytes", "KB", "MB", "GB", "TB", "PB", "EB"];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) {
    b /= 1024;
    i++;
  }
  return `${b >= 100 ? Math.round(b) : b.toFixed(b >= 10 ? 1 : 2)} ${u[i]}`;
}

export function DoublingGrid() {
  const [n, setN] = useState(6);
  const shown = Math.min(n, 10);
  const cells = 1 << shown;
  const cols = 1 << Math.ceil(shown / 2);
  return (
    <SimCard title={S.doubling.title} body={S.doubling.body}>
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="tnum font-display text-5xl font-light text-moon">{n}</div>
          <div className="eyebrow mt-1">{S.doubling.qubits}</div>
        </div>
        <div className="text-right">
          <div className="tnum font-mono text-xl sm:text-2xl">{(2 ** n).toLocaleString("en-US")}</div>
          <div className="eyebrow mt-1">{S.doubling.states}</div>
          <div className="mt-1 font-mono text-xs text-shade">≈ {fmtBytes(2 ** n * 16)} at 16 bytes each</div>
        </div>
      </div>
      <label className="mt-5 block">
        <span className="sr-only">{S.doubling.qubits}</span>
        <input
          type="range"
          min={1}
          max={40}
          value={n}
          onChange={(e) => {
            setN(Number(e.target.value));
            getEngine().play("tick");
          }}
          className="w-full accent-[var(--moon)]"
        />
      </label>
      <div
        className="mx-auto mt-5 grid aspect-square w-full max-w-[280px] gap-[2px]"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        aria-hidden
      >
        {Array.from({ length: cells }, (_, i) => (
          <motion.span
            key={`${shown}-${i}`}
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: Math.min(0.6, i * (0.6 / cells)), duration: 0.25 }}
            className="rounded-[2px] bg-moon/70"
            style={{ opacity: 0.35 + 0.65 * ((i * 2654435761) % 97) / 97 }}
          />
        ))}
      </div>
      {n > 10 && (
        <p className="mt-3 text-center font-mono text-xs text-shade">
          each square now stands for {(2 ** (n - 10)).toLocaleString("en-US")} amplitudes
        </p>
      )}
    </SimCard>
  );
}

/* ------------------------------------------------------------------ arrow */

export function SuperpositionArrow() {
  const [theta, setTheta] = useState(Math.PI / 3);
  const [result, setResult] = useState<0 | 1 | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  const p0 = Math.cos(theta / 2) ** 2;

  const setFromPointer = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    const a = Math.atan2(Math.abs(x), -y); // 0 up, π down
    setTheta(Math.max(0, Math.min(Math.PI, a)));
    setResult(null);
  };
  const tipX = 100 + 78 * Math.sin(theta);
  const tipY = 100 - 78 * Math.cos(theta);

  return (
    <SimCard title={S.arrow.title} body={S.arrow.body}>
      <div className="flex flex-col items-center gap-5 sm:flex-row">
        <svg
          ref={svgRef}
          viewBox="0 0 200 200"
          className="w-full max-w-[220px] touch-none select-none"
          role="slider"
          tabIndex={0}
          aria-label="Qubit angle"
          aria-valuemin={0}
          aria-valuemax={180}
          aria-valuenow={Math.round((theta * 180) / Math.PI)}
          aria-valuetext={`${Math.round(p0 * 100)}% chance of 0`}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowDown") setTheta((t) => Math.min(Math.PI, t + 0.1));
            if (e.key === "ArrowLeft" || e.key === "ArrowUp") setTheta((t) => Math.max(0, t - 0.1));
            setResult(null);
          }}
          onPointerDown={(e) => {
            dragging.current = true;
            (e.target as Element).setPointerCapture?.(e.pointerId);
            setFromPointer(e);
          }}
          onPointerMove={(e) => dragging.current && setFromPointer(e)}
          onPointerUp={() => (dragging.current = false)}
        >
          <circle cx="100" cy="100" r="80" fill="none" stroke="var(--seam-strong)" />
          <ellipse cx="100" cy="100" rx="80" ry="20" fill="none" stroke="var(--seam)" strokeDasharray="3 4" />
          <text x="100" y="12" textAnchor="middle" className="fill-shade font-mono text-[11px]">|0⟩</text>
          <text x="100" y="198" textAnchor="middle" className="fill-shade font-mono text-[11px]">|1⟩</text>
          <motion.line
            x1="100"
            y1="100"
            animate={{ x2: tipX, y2: tipY }}
            transition={{ type: "spring", stiffness: 300, damping: 22 }}
            stroke="var(--moon)"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <motion.circle animate={{ cx: tipX, cy: tipY }} transition={{ type: "spring", stiffness: 300, damping: 22 }} r="9" fill="var(--moon)" className="cursor-grab" />
          <circle cx="100" cy="100" r="3" fill="var(--mist)" />
        </svg>
        <div className="w-full flex-1 space-y-3">
          {[
            { k: S.arrow.p0, v: p0 },
            { k: S.arrow.p1, v: 1 - p0 },
          ].map((row) => (
            <div key={row.k}>
              <div className="flex justify-between text-sm">
                <span className="text-mist/70">{row.k}</span>
                <span className="tnum font-mono">{(row.v * 100).toFixed(1)}%</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-weave-2">
                <motion.div className="h-full rounded-full bg-moon" animate={{ width: `${row.v * 100}%` }} />
              </div>
            </div>
          ))}
          <div className="flex items-center gap-2 pt-2">
            <Button
              size="sm"
              onClick={() => {
                const r = Math.random() < p0 ? 0 : 1;
                setResult(r);
                setTheta(r === 0 ? 0 : Math.PI);
                getEngine().play("tick");
              }}
            >
              {S.arrow.measure}
            </Button>
            <Button size="sm" variant="quiet" onClick={() => (setTheta(Math.PI / 2), setResult(null))}>
              {S.arrow.reset}
            </Button>
            <AnimatePresence>
              {result !== null && (
                <motion.span initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="ml-auto font-mono text-sm" aria-live="polite">
                  {S.arrow.result}: <span className="text-moon">{result}</span>
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </SimCard>
  );
}

/* ------------------------------------------------------------------ entangled pair */

export function EntangledPair() {
  const [last, setLast] = useState<0 | 1 | null>(null);
  const [runs, setRuns] = useState(0);
  const [zeros, setZeros] = useState(0);
  const [spin, setSpin] = useState(0);
  return (
    <SimCard title={S.entangled.title} body={S.entangled.body}>
      <div className="flex items-center justify-center gap-6 py-2 sm:gap-10">
        {[0, 1].map((q) => (
          <motion.div
            key={q}
            animate={{ rotate: spin * 360 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className={cn(
              "flex size-20 items-center justify-center rounded-full border font-mono text-3xl sm:size-24",
              last === null ? "border-seam-strong text-shade" : "border-moon/70 text-moon shadow-[0_0_30px_-8px_var(--moon)]",
            )}
          >
            {last === null ? "?" : last}
          </motion.div>
        ))}
      </div>
      <svg viewBox="0 0 200 20" className="mx-auto -mt-1 h-5 w-40" aria-hidden>
        <path d="M10 10 C 60 -5, 140 25, 190 10" stroke="var(--moon)" strokeOpacity=".5" fill="none" strokeDasharray="4 4" />
      </svg>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <Button
          size="sm"
          onClick={() => {
            const r = Math.random() < 0.5 ? 0 : 1;
            setLast(r);
            setRuns((x) => x + 1);
            if (r === 0) setZeros((z) => z + 1);
            setSpin((s) => s + 1);
            getEngine().play("tick");
          }}
        >
          {S.entangled.measure}
        </Button>
        <div className="tnum font-mono text-sm text-mist/80" aria-live="polite">
          {S.entangled.tally}: {runs}/{runs} · 0s {zeros} · 1s {runs - zeros}
        </div>
      </div>
    </SimCard>
  );
}

/* ------------------------------------------------------------------ circuit */

const GATES: Gate[] = ["H", "X", "Z", "S", "T", "CX"];
const COLS = 5;

function initialCircuit(): Circuit {
  return [
    ["H", null, null, null, null],
    [null, "CX", null, null, null],
    [null, null, "CX", null, null],
  ];
}

export function CircuitEditor() {
  const [circuit, setCircuit] = useState<Circuit>(initialCircuit);
  const [tool, setTool] = useState<Gate>("H");
  const [counts, setCounts] = useState<number[] | null>(null);
  const probs = useMemo(() => run(circuit), [circuit]);

  const place = (q: number, c: number) => {
    setCircuit((prev) => {
      const next = prev.map((r) => [...r]);
      if (tool === "CX" && q === 0) return prev;
      next[q][c] = next[q][c] === tool ? null : tool;
      return next;
    });
    setCounts(null);
    getEngine().play("tick");
  };

  const max = counts ? Math.max(...counts, 1) : 1;
  return (
    <SimCard title={S.circuit.title} body={S.circuit.body}>
      <div role="radiogroup" aria-label={S.circuit.gates} className="flex flex-wrap gap-1.5">
        {GATES.map((g) => (
          <button
            key={g}
            type="button"
            role="radio"
            aria-checked={tool === g}
            onClick={() => setTool(g)}
            className={cn(
              "h-9 min-w-11 rounded-lg border px-2 font-mono text-sm transition-colors",
              tool === g ? "border-moon bg-moon/15 text-moon" : "border-seam-strong text-mist/80 hover:border-moon/50",
            )}
          >
            {g}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-shade">{S.circuit.cnotNote}</p>
      <div className="mt-4 overflow-x-auto no-scrollbar">
        <div className="min-w-[300px] space-y-2">
          {circuit.map((row, q) => (
            <div key={q} className="relative flex items-center gap-2">
              <span className="w-8 shrink-0 font-mono text-xs text-shade">q{q}</span>
              <div className="relative flex flex-1 items-center justify-between">
                <span className="absolute inset-x-0 top-1/2 h-px bg-seam-strong" aria-hidden />
                {row.map((g, c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => place(q, c)}
                    aria-label={`qubit ${q}, step ${c + 1}: ${g ?? "empty"}`}
                    className={cn(
                      "relative z-10 flex size-10 items-center justify-center rounded-lg border font-mono text-sm transition-all",
                      g
                        ? g === "CX"
                          ? "border-lamp/60 bg-ink text-lamp"
                          : "border-moon/60 bg-ink text-moon shadow-[0_0_16px_-6px_var(--moon)]"
                        : "border-dashed border-seam bg-ink/50 text-transparent hover:border-moon/40 hover:text-shade",
                    )}
                  >
                    {g === "CX" ? "⊕" : (g ?? "+")}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <Button
          size="sm"
          onClick={() => {
            setCounts(sample(probs, 1024));
            getEngine().play("verified");
          }}
        >
          {S.circuit.run}
        </Button>
        <Button
          size="sm"
          variant="quiet"
          onClick={() => {
            setCircuit([Array(COLS).fill(null), Array(COLS).fill(null), Array(COLS).fill(null)]);
            setCounts(null);
          }}
        >
          {S.circuit.clear}
        </Button>
      </div>
      <div className="mt-5 grid grid-cols-8 items-end gap-1.5" aria-label={S.circuit.counts}>
        {Array.from(probs).map((p, i) => {
          const v = counts ? counts[i] / max : p;
          return (
            <div key={i} className="flex flex-col items-center gap-1">
              <span className="tnum font-mono text-[10px] text-mist/70">{counts ? counts[i] : ""}</span>
              <div className="flex h-24 w-full items-end overflow-hidden rounded-md bg-weave-2">
                <motion.div
                  className={cn("w-full rounded-md", counts ? "bg-moon" : "bg-moon/25")}
                  animate={{ height: `${Math.max(v * 100, v > 0 ? 3 : 0)}%` }}
                  transition={{ type: "spring", stiffness: 200, damping: 24 }}
                />
              </div>
              <span className="font-mono text-[10px] text-shade">{bitLabel(i, 3)}</span>
            </div>
          );
        })}
      </div>
    </SimCard>
  );
}

/* ------------------------------------------------------------------ Shor */

export function ShorSim() {
  const N = 15;
  const [a, setA] = useState(7);
  const res = shor(a, N);
  const r = res.kind === "lucky" ? 0 : res.r;
  const seq = powers(a, N, 12);
  return (
    <SimCard title={S.shor.title} body={S.shor.body} label={`${copy.story.simLabel} · classical`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-mist/70">{S.shor.pick}</span>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={S.shor.pick}>
          {bases(N).map((b) => (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={a === b}
              onClick={() => {
                setA(b);
                getEngine().play("tick");
              }}
              className={cn(
                "size-9 rounded-lg border font-mono text-sm",
                a === b ? "border-moon bg-moon/15 text-moon" : "border-seam text-mist/70 hover:border-moon/50",
              )}
            >
              {b}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-5 overflow-x-auto no-scrollbar">
        <div className="flex min-w-[420px] items-end gap-1.5">
          {seq.map((v, x) => {
            const inFirst = r > 0 && x < r;
            return (
              <div key={`${a}-${x}`} className="flex flex-1 flex-col items-center gap-1">
                <span className="tnum font-mono text-[11px] text-mist/80">{v}</span>
                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: `${(v / (N - 1)) * 88 + 6}px` }}
                  transition={{ delay: x * 0.03, type: "spring", stiffness: 220, damping: 24 }}
                  className={cn("w-full rounded-t-md", inFirst ? "bg-moon" : "bg-moon/30")}
                />
                <span className="font-mono text-[10px] text-shade">x={x}</span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 font-mono text-xs text-shade">
        {a}ˣ mod {N}
      </div>
      <div className="mt-5 rounded-2xl border border-seam bg-ink/40 p-4 font-mono text-sm leading-relaxed">
        {res.kind === "lucky" && (
          <p>
            gcd({a}, {N}) = <span className="text-moon">{res.factor}</span>, so {a} already shares a factor with {N}. {S.shor.factors}:{" "}
            <span className="text-moon">
              {res.factor} × {N / res.factor}
            </span>
          </p>
        )}
        {res.kind === "ok" && (
          <>
            <p>
              {S.shor.period} = <span className="text-moon">{res.r}</span> (the pattern repeats every {res.r})
            </p>
            <p>
              {a}^{res.r / 2} mod {N} = {res.half}
            </p>
            <p>
              gcd({res.half} − 1, {N}) = {res.factors[0]} · gcd({res.half} + 1, {N}) = {res.factors[1]}
            </p>
            <p className="mt-1 text-mist">
              {S.shor.factors}:{" "}
              <span className="text-moon">
                {N} = {Math.min(...res.factors)} × {Math.max(...res.factors)}
              </span>
            </p>
          </>
        )}
        {res.kind === "fail" && (
          <>
            <p>
              {S.shor.period} = <span className="text-lamp">{res.r}</span>
            </p>
            <p className="mt-1 font-sans text-mist/75">{S.shor.fail}</p>
          </>
        )}
      </div>
      <p className="mt-4 text-sm leading-relaxed text-mist/60">{S.shor.note}</p>
    </SimCard>
  );
}

/* ------------------------------------------------------------------ hash chain */

const SEED = keccak_256(utf8ToBytes("a thread that only runs one way"));

export function HashChain() {
  const [chain, setChain] = useState<Uint8Array[]>([SEED]);
  const [nudge, setNudge] = useState(false);
  const step = useCallback(() => {
    setChain((c) => (c.length >= 16 ? c : [...c, keccak_256(c[c.length - 1])]));
    getEngine().play("tick");
  }, []);
  const cur = chain[chain.length - 1];
  return (
    <SimCard title={S.chain.title} body={S.chain.body}>
      <div className="flex items-center gap-1 overflow-hidden py-2" aria-hidden>
        {Array.from({ length: 16 }, (_, i) => (
          <div key={i} className="flex flex-1 items-center">
            <motion.span
              animate={{
                scale: i === chain.length - 1 ? 1.25 : 1,
                backgroundColor: i < chain.length ? "var(--moon)" : "var(--weave-2)",
              }}
              className="block size-3 shrink-0 rounded-full"
              style={{ boxShadow: i === chain.length - 1 ? "0 0 14px var(--moon)" : undefined }}
            />
            {i < 15 && <span className={cn("h-px flex-1", i < chain.length - 1 ? "bg-moon/60" : "bg-seam")} />}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-baseline justify-between text-sm">
        <span className="text-mist/70">
          {S.chain.position} <span className="tnum font-mono text-mist">{chain.length - 1}</span> / 15
        </span>
      </div>
      <div className="mt-2 break-all rounded-xl border border-seam bg-ink/50 p-3 font-mono text-xs leading-relaxed text-moon/90">
        <motion.span key={chain.length} initial={{ opacity: 0.2 }} animate={{ opacity: 1 }}>
          0x{bytesToHex(cur)}
        </motion.span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" onClick={step} disabled={chain.length >= 16}>
          {S.chain.step}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-disabled="true"
          onClick={() => {
            setNudge(true);
            getEngine().play("burn");
          }}
          className="opacity-60"
        >
          ← {S.chain.back}
        </Button>
        {chain.length > 1 && (
          <Button size="sm" variant="quiet" onClick={() => (setChain([SEED]), setNudge(false))}>
            {S.arrow.reset}
          </Button>
        )}
      </div>
      <AnimatePresence>
        {nudge && (
          <motion.p
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            className="mt-3 text-sm leading-relaxed text-lamp"
            role="status"
          >
            {S.chain.backNote}
          </motion.p>
        )}
      </AnimatePresence>
    </SimCard>
  );
}
