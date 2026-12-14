"use client";

import { motion } from "motion/react";
import { memo, useState } from "react";
import { copy } from "@qcloak/config";
import { cn } from "@/lib/cn";
import { getEngine } from "@/lib/audio";

const TOTAL = 1024;

const Cell = memo(function Cell({
  i,
  used,
  retired,
  next,
  onHover,
}: {
  i: number;
  used: boolean;
  retired: boolean;
  next: boolean;
  onHover: (i: number | null) => void;
}) {
  return (
    <motion.button
      type="button"
      tabIndex={-1}
      aria-hidden
      onPointerEnter={() => onHover(i)}
      onFocus={() => onHover(i)}
      onClick={() => onHover(i)}
      initial={false}
      animate={used ? { scale: [1.6, 1], opacity: 1 } : { scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 500, damping: 20 }}
      className={cn(
        "relative aspect-square rounded-[2px] outline-none",
        used
          ? "bg-ember/35 [background-image:linear-gradient(135deg,transparent_42%,var(--ember)_42%,var(--ember)_58%,transparent_58%)]"
          : retired
            ? "bg-lamp/25"
            : next
              ? "bg-moon shadow-[0_0_10px_var(--moon)]"
              : "bg-moon/18 hover:bg-moon/45",
      )}
    />
  );
});

/**
 * The 32 × 32 key meter: one cell per one-time key. Used keys are stitched
 * closed in ember, the next key glows. On small screens it becomes a
 * scrollable 16-column grid with a summary bar.
 */
export function KeyMeter({
  isUsed,
  isRetired,
  next,
  usedCount,
  txOf,
  className,
}: {
  isUsed: (leaf: number) => boolean;
  isRetired?: (leaf: number) => boolean;
  next: number | null;
  usedCount: number;
  txOf?: (leaf: number) => string | undefined;
  className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const onHover = (i: number | null) => {
    setHover(i);
    if (i !== null) getEngine().play("tick");
  };
  const label = `${usedCount.toLocaleString("en-US")} of 1,024 keys used`;
  const hoveredState =
    hover === null ? null : isUsed(hover) ? copy.vault.keys.used : isRetired?.(hover) ? "retired" : hover === next ? copy.vault.keys.next : "unused";
  return (
    <div className={className}>
      <div className="mb-3 flex items-center justify-between gap-3 text-sm">
        <span className="tnum font-mono text-mist/80">
          <span className="text-ember">{usedCount}</span> {copy.vault.keys.used} ·{" "}
          <span className="text-moon">{TOTAL - usedCount}</span> {copy.vault.keys.left}
        </span>
        <span className="tnum min-h-5 font-mono text-xs text-shade" aria-live="polite">
          {hover !== null && (
            <>
              #{hover} · {hoveredState}
              {txOf?.(hover) ? ` · ${txOf(hover)!.slice(0, 10)}…` : ""}
            </>
          )}
        </span>
      </div>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-weave-2 sm:hidden" aria-hidden>
        <div className="h-full rounded-full bg-ember" style={{ width: `${(usedCount / TOTAL) * 100}%` }} />
      </div>
      <div role="img" aria-label={label} className="max-h-[360px] overflow-y-auto sm:max-h-none sm:overflow-visible" onPointerLeave={() => setHover(null)}>
        <div className="grid grid-cols-16 gap-[3px] sm:grid-cols-32 sm:gap-[2px]">
          {Array.from({ length: TOTAL }, (_, i) => (
            <Cell key={i} i={i} used={isUsed(i)} retired={!!isRetired?.(i)} next={i === next} onHover={onHover} />
          ))}
        </div>
      </div>
    </div>
  );
}
