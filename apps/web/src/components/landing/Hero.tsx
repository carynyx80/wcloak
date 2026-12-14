"use client";

import { motion } from "motion/react";
import { copy } from "@qcloak/config";
import { ButtonLink } from "@/components/ui/Button";

const H = copy.hero;

export function Hero() {
  return (
    <section className="relative isolate overflow-hidden">
      <div aria-hidden className="weave-bg absolute inset-0 -z-10 opacity-60" />
      <div
        aria-hidden
        className="absolute -top-40 left-1/2 -z-10 h-[620px] w-[900px] -translate-x-1/2 rounded-full opacity-40 blur-3xl"
        style={{ background: "radial-gradient(closest-side, color-mix(in oklab, var(--moon) 30%, transparent), transparent)" }}
      />
      <div className="mx-auto grid max-w-[1200px] items-center gap-14 px-4 pb-20 pt-14 md:px-8 md:pt-24 lg:grid-cols-[1.15fr_1fr] lg:pb-28">
        <div>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="eyebrow flex items-center gap-3"
          >
            <span className="h-px w-8 bg-moon/60" aria-hidden />
            {H.eyebrow}
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
            className="mt-6 text-[clamp(2.7rem,7.4vw,5.6rem)] font-light leading-[0.98] tracking-[-0.025em]"
          >
            {H.title} <em className="font-normal text-moon">{H.titleEm}</em>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.1 }}
            className="mt-7 max-w-2xl text-xl font-bold leading-snug text-mist md:text-2xl"
          >
            {H.statement}
          </motion.p>
          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.15 }}
            className="mt-5 max-w-xl text-lg leading-relaxed text-mist/75"
          >
            {H.body}
          </motion.p>
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.25 }}
            className="mt-9 flex flex-wrap gap-3"
          >
            <ButtonLink href="/vault" size="lg">
              {H.ctaPrimary}
            </ButtonLink>
            <ButtonLink href="/scan" size="lg" variant="ghost">
              {H.ctaSecondary}
            </ButtonLink>
          </motion.div>
        </div>
        <CloakMeter />
      </div>
    </section>
  );
}

function LockRow({ title, note, tone, delay }: { title: string; note: string; tone: "ember" | "moon"; delay: number }) {
  return (
    <div className="rounded-2xl border border-seam bg-ink/50 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={tone === "moon" ? "size-2.5 rounded-full bg-moon shadow-[0_0_12px_var(--moon)]" : "size-2.5 rounded-full bg-ember"}
            aria-hidden
          />
          <span className="font-semibold">{title}</span>
        </div>
        <motion.span
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: delay + 0.9, type: "spring", stiffness: 300, damping: 18 }}
          className={tone === "moon" ? "font-mono text-xs text-moon" : "font-mono text-xs text-ember"}
        >
          required
        </motion.span>
      </div>
      <div className="mt-2 text-sm text-shade">{note}</div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-weave-2">
        <motion.div
          className={tone === "moon" ? "h-full rounded-full bg-moon" : "h-full rounded-full bg-ember/80"}
          initial={{ width: 0 }}
          animate={{ width: "100%" }}
          transition={{ delay, duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
        />
      </div>
    </div>
  );
}

function CloakMeter() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24, rotate: -1 }}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={{ duration: 1, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="card grain relative p-5 shadow-[0_40px_120px_-40px_color-mix(in_oklab,var(--moon)_35%,transparent)] sm:p-7"
    >
      <div className="flex items-baseline justify-between">
        <div>
          <div className="font-display text-2xl italic">{H.meterLabel}</div>
          <div className="mt-1 text-sm text-shade">{H.meterHint}</div>
        </div>
        <svg viewBox="0 0 40 40" className="size-10 text-moon" aria-hidden>
          <circle cx="20" cy="20" r="17" fill="none" stroke="var(--seam-strong)" strokeWidth="3" />
          <motion.circle
            cx="20"
            cy="20"
            r="17"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="107"
            initial={{ strokeDashoffset: 107 }}
            animate={{ strokeDashoffset: 0 }}
            transition={{ delay: 0.6, duration: 1.6, ease: [0.22, 1, 0.36, 1] }}
            transform="rotate(-90 20 20)"
          />
        </svg>
      </div>
      <div className="mt-6 space-y-3">
        <LockRow title={H.meterWallet} note={H.meterWalletNote} tone="ember" delay={0.4} />
        <div className="flex items-center justify-center gap-3 py-1 font-mono text-xs text-shade" aria-hidden>
          <span className="h-px flex-1 bg-seam" />+<span className="h-px flex-1 bg-seam" />
        </div>
        <LockRow title={H.meterOneTime} note={H.meterOneTimeNote} tone="moon" delay={0.7} />
      </div>
      <div className="mt-6 flex items-center justify-between rounded-2xl border border-moon/30 bg-moon/[0.06] px-4 py-3">
        <span className="text-sm font-semibold text-moon">{H.meterBoth}</span>
        <span className="hidden truncate font-mono text-xs text-mist/70 sm:inline">withdraw(…, leaf, sig)</span>
      </div>
    </motion.div>
  );
}
