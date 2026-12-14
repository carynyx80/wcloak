"use client";

import { motion, useReducedMotion } from "motion/react";
import { Mark } from "@/components/Logo";

/** The cloak, hanging over nothing: the mark drifts, its shadow breathes on an empty floor. */
export function FloatingMark() {
  const reduce = useReducedMotion();
  return (
    <div className="relative flex flex-col items-center" aria-hidden>
      <motion.div
        initial={{ opacity: 0, y: -16 }}
        animate={reduce ? { opacity: 1, y: 0 } : { opacity: 1, y: [0, -10, 0], rotate: [0, -1.5, 0] }}
        transition={
          reduce
            ? { duration: 0.6 }
            : {
                opacity: { duration: 0.8 },
                y: { duration: 6, repeat: Infinity, ease: "easeInOut" },
                rotate: { duration: 6, repeat: Infinity, ease: "easeInOut" },
              }
        }
        className="drop-shadow-[0_0_60px_rgba(111,240,210,0.18)]"
      >
        <Mark className="w-[min(46vw,200px)] h-auto" priority />
      </motion.div>
      <motion.div
        className="mt-6 h-3 w-[min(36vw,150px)] rounded-[50%] bg-mist/15 blur-[6px]"
        animate={reduce ? undefined : { scaleX: [1, 0.86, 1], opacity: [0.7, 0.45, 0.7] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
      />
    </div>
  );
}
