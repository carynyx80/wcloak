"use client";

import { motion } from "motion/react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";

export type StepState = "todo" | "active" | "done" | "error";

/** Live transaction stepper. Buzzes briefly (where supported) when a step completes. */
export function Stepper({ steps, states, className }: { steps: readonly string[]; states: StepState[]; className?: string }) {
  const doneCount = states.filter((s) => s === "done").length;
  const prev = useRef(doneCount);
  useEffect(() => {
    if (doneCount > prev.current && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(8);
    prev.current = doneCount;
  }, [doneCount]);
  return (
    <ol className={cn("flex items-start gap-2", className)} aria-label="Progress">
      {steps.map((s, i) => {
        const st = states[i] ?? "todo";
        return (
          <li key={s} className="flex flex-1 flex-col items-center gap-2 text-center" aria-current={st === "active" ? "step" : undefined}>
            <div className="flex w-full items-center">
              <span className={cn("h-px flex-1", i === 0 ? "opacity-0" : st === "todo" ? "bg-seam" : "bg-moon/60")} />
              <motion.span
                animate={st === "active" ? { scale: [1, 1.15, 1] } : { scale: 1 }}
                transition={st === "active" ? { repeat: Infinity, duration: 1.4 } : {}}
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full border font-mono text-xs",
                  st === "done" && "border-moon bg-moon text-moon-ink",
                  st === "active" && "border-moon text-moon shadow-[0_0_16px_-4px_var(--moon)]",
                  st === "todo" && "border-seam-strong text-shade",
                  st === "error" && "border-ember bg-ember/15 text-ember",
                )}
              >
                {st === "done" ? "✓" : st === "error" ? "!" : i + 1}
              </motion.span>
              <span className={cn("h-px flex-1", i === steps.length - 1 ? "opacity-0" : states[i + 1] && states[i + 1] !== "todo" ? "bg-moon/60" : "bg-seam")} />
            </div>
            <span className={cn("text-xs", st === "todo" ? "text-shade" : st === "error" ? "text-ember" : "text-mist")}>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}
