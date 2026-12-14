"use client";

import { AnimatePresence, motion } from "motion/react";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";

type Tone = "info" | "ok" | "warn" | "error";
type Toast = { id: number; text: string; tone: Tone };

let queue: Toast[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((s) => s());

export function toast(text: string, tone: Tone = "info", ms = 3600) {
  const id = ++seq;
  queue = [...queue, { id, text, tone }].slice(-4);
  emit();
  setTimeout(() => {
    queue = queue.filter((t) => t.id !== id);
    emit();
  }, ms);
}

const empty: Toast[] = [];

export function Toaster() {
  const items = useSyncExternalStore(
    (l) => {
      subs.add(l);
      return () => subs.delete(l);
    },
    () => queue,
    () => empty,
  );
  return (
    <div
      aria-live="polite"
      role="status"
      className="pointer-events-none fixed inset-x-0 top-3 z-[90] flex flex-col items-center gap-2 px-4 md:top-auto md:bottom-6"
    >
      <AnimatePresence initial={false}>
        {items.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className={cn(
              "pointer-events-auto max-w-md rounded-2xl border bg-weave/95 px-4 py-3 text-sm shadow-2xl backdrop-blur",
              t.tone === "ok" && "border-moon/40 text-mist",
              t.tone === "warn" && "border-lamp/40 text-mist",
              t.tone === "error" && "border-ember/50 text-mist",
              t.tone === "info" && "border-seam-strong text-mist",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "mr-2 inline-block size-2 rounded-full align-middle",
                t.tone === "ok" && "bg-moon",
                t.tone === "warn" && "bg-lamp",
                t.tone === "error" && "bg-ember",
                t.tone === "info" && "bg-shade",
              )}
            />
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
