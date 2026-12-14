"use client";

import { brand, copy } from "@qcloak/config";
import { motion } from "motion/react";
import { setPrefs, usePrefs } from "@/lib/prefs";
import { toggleMute } from "@/lib/useSound";
import { cn } from "@/lib/cn";
import { Icon } from "./icons";

const iconBtn =
  "inline-flex size-10 items-center justify-center rounded-xl text-shade transition-colors hover:bg-weave-2 hover:text-mist";

export function SoundToggle({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  const { muted } = usePrefs();
  return (
    <button
      type="button"
      onClick={() => void toggleMute()}
      aria-pressed={!muted}
      aria-label={muted ? copy.nav.soundOff : copy.nav.soundOn}
      title={muted ? copy.nav.soundOff : copy.nav.soundOn}
      className={cn(withLabel ? "flex h-10 items-center gap-3 rounded-xl px-3 text-sm text-shade hover:bg-weave-2 hover:text-mist" : iconBtn, className)}
    >
      {muted ? Icon.mute("size-5") : Icon.sound("size-5")}
      {withLabel && <span>{muted ? copy.nav.soundOff : copy.nav.soundOn}</span>}
    </button>
  );
}

export function ThemeToggle({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  const { theme } = usePrefs();
  const next = theme === "cloak" ? "linen" : "cloak";
  const label = theme === "cloak" ? copy.nav.themeCloak : copy.nav.themeLinen;
  return (
    <button
      type="button"
      onClick={() => setPrefs({ theme: next })}
      aria-label={`${copy.nav.theme}: ${label}`}
      title={`${copy.nav.theme}: ${label}`}
      className={cn(withLabel ? "flex h-10 items-center gap-3 rounded-xl px-3 text-sm text-shade hover:bg-weave-2 hover:text-mist" : iconBtn, className)}
    >
      <motion.span key={theme} initial={{ rotate: -40, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} className="inline-flex">
        {theme === "cloak" ? Icon.moon("size-5") : Icon.sun("size-5")}
      </motion.span>
      {withLabel && <span>{label}</span>}
    </button>
  );
}

export function UnauditedBadge({ className }: { className?: string }) {
  if (brand.audit.reportUrl) return null;
  return (
    <a
      href="/legal"
      title={copy.nav.unauditedTitle}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border border-lamp/40 bg-lamp/10 px-2.5 font-mono text-[0.68rem] font-medium uppercase tracking-[0.12em] text-lamp",
        className,
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-lamp" />
      {copy.nav.unaudited}
    </a>
  );
}

export function ChainPill({ wrong, className }: { wrong?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-8 items-center gap-2 rounded-full border px-3 text-xs font-semibold",
        wrong ? "border-ember/50 text-ember" : "border-seam-strong text-mist",
        className,
      )}
    >
      <span aria-hidden className={cn("size-2 rounded-full", wrong ? "bg-ember" : "bg-moon shadow-[0_0_10px_var(--moon)]")} />
      {wrong ? copy.shell.wrongChain : copy.shell.chainPill}
    </span>
  );
}

export function ReplayIntroLink({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  return (
    <a
      href="/?intro=replay"
      aria-label={copy.nav.replayIntro}
      title={copy.nav.replayIntro}
      className={cn(withLabel ? "flex h-10 items-center gap-3 rounded-xl px-3 text-sm text-shade hover:bg-weave-2 hover:text-mist" : iconBtn, className)}
    >
      {Icon.replay("size-5")}
      {withLabel && <span>{copy.nav.replayIntro}</span>}
    </a>
  );
}
