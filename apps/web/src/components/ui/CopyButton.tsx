"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { copy as text } from "@qcloak/config";
import { cn } from "@/lib/cn";
import { getEngine } from "@/lib/audio";

export function CopyButton({ value, label, className }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          getEngine().play("tick");
          setTimeout(() => setDone(false), 1400);
        } catch {
          setDone(false);
        }
      }}
      aria-label={done ? text.common.copied : (label ?? text.common.copy)}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-shade transition-colors hover:bg-weave-2 hover:text-mist",
        className,
      )}
    >
      <AnimatePresence mode="wait" initial={false}>
        {done ? (
          <motion.svg
            key="ok"
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.4, opacity: 0 }}
            viewBox="0 0 16 16"
            className="size-4 text-moon"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <motion.path d="M3 8.5l3 3 7-7" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.25 }} />
          </motion.svg>
        ) : (
          <motion.svg
            key="copy"
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.4, opacity: 0 }}
            viewBox="0 0 16 16"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          >
            <rect x="5" y="5" width="8.5" height="8.5" rx="2" />
            <path d="M10.5 3.2V3a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.3" />
          </motion.svg>
        )}
      </AnimatePresence>
    </button>
  );
}
