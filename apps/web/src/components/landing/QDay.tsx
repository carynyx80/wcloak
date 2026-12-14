"use client";

import { motion } from "motion/react";
import { copy, qdayMeter, sourceById, sources } from "@qcloak/config";
import { Counter, Reveal } from "./parts";
import { cn } from "@/lib/cn";

const MIN = 2; // 10^2
const MAX = 9; // 10^9
const pos = (v: number) => ((Math.log10(v) - MIN) / (MAX - MIN)) * 100;

export function QDayMeter() {
  const machine = sourceById(qdayMeter.machine);
  const recent = sourceById(qdayMeter.recent);
  const conservative = sourceById(qdayMeter.conservative);
  const rows = [
    { s: recent, label: copy.qday.recent },
    { s: conservative, label: copy.qday.conservative },
  ];
  return (
    <div className="card grain overflow-hidden p-5 sm:p-8">
      <div className="relative pb-24 pt-20 sm:pb-20">
        {/* axis */}
        <div className="relative h-3 rounded-full bg-weave-2">
          <motion.div
            className="absolute inset-y-0 rounded-full bg-gradient-to-r from-moon/70 via-lamp/60 to-ember/70"
            style={{ left: `${pos(machine.value)}%` }}
            initial={{ width: 0 }}
            whileInView={{ width: `${pos(conservative.value) - pos(machine.value)}%` }}
            viewport={{ once: true }}
            transition={{ duration: 1.8, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
        {Array.from({ length: MAX - MIN + 1 }, (_, k) => (
          <div key={k} className="absolute top-[5.1rem] -translate-x-1/2 text-center" style={{ left: `${(k / (MAX - MIN)) * 100}%` }}>
            <div className="mx-auto h-2 w-px bg-seam-strong" />
            <div className="mt-1 font-mono text-[10px] text-shade">10{["²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"][k]}</div>
          </div>
        ))}
        {/* machine marker (below) */}
        <Marker v={machine.value} side="below" tone="moon" title={copy.qday.machine} value={machine.value} />
        {rows.map((r, i) => (
          <Marker key={r.s.id} v={r.s.value} side="above" tone={i === 0 ? "lamp" : "ember"} title={r.label} value={r.s.value} alignRight={i === 1} />
        ))}
      </div>
      <div className="grid gap-4 border-t border-seam pt-6 sm:grid-cols-2">
        {rows.map((r) => {
          const ratio = r.s.value / machine.value;
          return (
            <div key={r.s.id} className="rounded-2xl border border-seam bg-ink/40 p-4">
              <div className="eyebrow">{r.label}</div>
              <div className="mt-2 font-display text-4xl font-light">
                <Counter value={ratio} /> <span className="text-xl text-mist/60">×</span>
              </div>
              <div className="mt-1 text-sm text-mist/70">
                {copy.qday.gap} · {Math.log10(ratio).toFixed(1)} {copy.qday.orders}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-5 text-sm leading-relaxed text-mist/60">{copy.qday.caveat}</p>
    </div>
  );
}

function Marker({
  v,
  side,
  tone,
  title,
  value,
  alignRight,
}: {
  v: number;
  side: "above" | "below";
  tone: "moon" | "lamp" | "ember";
  title: string;
  value: number;
  alignRight?: boolean;
}) {
  const color = tone === "moon" ? "bg-moon" : tone === "lamp" ? "bg-lamp" : "bg-ember";
  const text = tone === "moon" ? "text-moon" : tone === "lamp" ? "text-lamp" : "text-ember";
  return (
    <div className={cn("absolute", side === "above" ? "top-0" : "top-[3.6rem]")} style={{ left: `${pos(v)}%` }}>
      <div className={cn("absolute left-0 w-px", color, side === "above" ? "top-[3.1rem] h-6" : "-top-[1rem] h-4")} />
      <span className={cn("absolute left-0 size-3 -translate-x-1/2 rounded-full ring-4 ring-ink", color, side === "above" ? "top-[4.7rem]" : "-top-[1.35rem]")} />
      <div className={cn("absolute w-max max-w-[44vw] sm:max-w-none", alignRight ? "right-0 text-right" : "-translate-x-1/2 text-center", side === "above" ? "top-0" : "top-6")}>
        <div className={cn("tnum font-mono text-sm sm:text-base", text)}>{value.toLocaleString("en-US")}</div>
        <div className="text-[11px] leading-tight text-shade">{title}</div>
      </div>
    </div>
  );
}

export function SourcedStats() {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {sources.map((s, i) => (
        <Reveal key={s.id} delay={i * 0.06} className="card flex flex-col p-6">
          <div className="font-display text-[2.6rem] font-light leading-none text-mist">
            <Counter value={s.value} />
          </div>
          <div className="mt-1 font-mono text-xs uppercase tracking-[0.12em] text-moon">{s.unit}</div>
          <p className="mt-4 text-[0.95rem] leading-snug text-mist/85">{s.label}</p>
          <p className="mt-3 text-sm leading-relaxed text-shade">{s.notes}</p>
          <a href={s.sourceUrl} target="_blank" rel="noreferrer noopener" className="link mt-auto pt-5 text-sm">
            {copy.curve.source}: {s.sourceTitle.split(" — ")[0]} · {copy.curve.asOf} {s.asOf}
          </a>
        </Reveal>
      ))}
    </div>
  );
}
