"use client";

import { motion } from "motion/react";

/** A draped cloak, hanging over empty air. */
export function EmptyCloak() {
  return (
    <motion.svg
      viewBox="0 0 240 240"
      className="w-[min(60vw,240px)]"
      aria-hidden
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
    >
      <defs>
        <linearGradient id="cl" x1="0" x2="1">
          <stop offset="0" stopColor="var(--weave-2)" />
          <stop offset=".5" stopColor="color-mix(in oklab, var(--moon) 22%, var(--weave-2))" />
          <stop offset="1" stopColor="var(--weave-2)" />
        </linearGradient>
      </defs>
      <motion.path
        d="M120 20c-40 0-62 30-62 72 0 34-8 64-22 104 18-8 30-6 42 4 10-10 22-12 42-4 20-8 32-6 42 4 12-10 24-12 42-4-14-40-22-70-22-104 0-42-22-72-62-72Z"
        fill="url(#cl)"
        stroke="var(--seam-strong)"
        animate={{ d: [
          "M120 20c-40 0-62 30-62 72 0 34-8 64-22 104 18-8 30-6 42 4 10-10 22-12 42-4 20-8 32-6 42 4 12-10 24-12 42-4-14-40-22-70-22-104 0-42-22-72-62-72Z",
          "M120 20c-40 0-62 30-62 72 0 34-10 64-20 104 16-6 30-8 42 2 12-8 22-10 40-2 20-8 32-4 42 2 12-8 26-10 40-2-12-40-20-70-20-104 0-42-22-72-62-72Z",
          "M120 20c-40 0-62 30-62 72 0 34-8 64-22 104 18-8 30-6 42 4 10-10 22-12 42-4 20-8 32-6 42 4 12-10 24-12 42-4-14-40-22-70-22-104 0-42-22-72-62-72Z",
        ] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
      />
      <path d="M120 58c-20 0-30 16-30 36 0 18 4 34 10 48h40c6-14 10-30 10-48 0-20-10-36-30-36Z" fill="var(--ink)" />
      <path d="M100 142h40" stroke="var(--moon)" strokeOpacity=".5" />
      <ellipse cx="120" cy="226" rx="58" ry="6" fill="var(--ink)" opacity=".7" />
    </motion.svg>
  );
}
