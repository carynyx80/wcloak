"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { brand, copy } from "@qcloak/config";
import { startAudio } from "@/lib/useSound";
import { getEngine } from "@/lib/audio";
import { createFabric, type FabricRenderer } from "./fabric";
import { Mark } from "@/components/Logo";

/** secp256k1 generator point G, compressed: the public key of private key 1. A fine example of "exposed". */
const EXAMPLE_PUBKEY = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
const SEEN_KEY = "qc:intro-seen";

const T = { type: 0.9, weaveEnd: 2.6, veilEnd: 4.2 };
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3));
const easeInOut = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

type Mode = "pending" | "full" | "fade" | "static" | "done";

export function Intro() {
  const [mode, setMode] = useState<Mode>("pending");
  const [ready, setReady] = useState(false); // wordmark + Enter visible
  const [skippable, setSkippable] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hexRef = useRef<HTMLSpanElement>(null);
  const hexWrapRef = useRef<HTMLDivElement>(null);
  const counterRef = useRef<HTMLSpanElement>(null);
  const counterWrapRef = useRef<HTMLDivElement>(null);
  const enterRef = useRef<HTMLButtonElement>(null);

  // Decide which intro to show.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const replay = params.get("intro") === "replay";
    if (replay) window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    let seen = false;
    try {
      seen = sessionStorage.getItem(SEEN_KEY) === "1";
    } catch {
      seen = false;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (seen && !replay) setMode("fade");
    else if (reduced) setMode("static");
    else setMode("full");
  }, []);

  // Lock scroll while the intro covers the page.
  useEffect(() => {
    if (mode === "full" || mode === "static") {
      const prev = document.documentElement.style.overflow;
      document.documentElement.style.overflow = "hidden";
      return () => {
        document.documentElement.style.overflow = prev;
      };
    }
  }, [mode]);

  // Run the timeline.
  useEffect(() => {
    if (mode !== "full" && mode !== "static") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const light = window.matchMedia("(max-width: 767px)").matches;
    let fabric: FabricRenderer;
    try {
      fabric = createFabric(canvas, { ink: brand.theme.ink, weave: brand.theme.weave, moon: brand.theme.moon }, { light });
    } catch {
      setReady(true);
      return;
    }

    if (mode === "static") {
      fabric.render({ weave: 1, veil: 1, time: 3 });
      if (hexWrapRef.current) hexWrapRef.current.style.opacity = "0";
      setReady(true);
      setSkippable(true);
      const onResize = () => {
        fabric.resize();
        fabric.render({ weave: 1, veil: 1, time: 3 });
      };
      window.addEventListener("resize", onResize);
      return () => {
        window.removeEventListener("resize", onResize);
        fabric.dispose();
      };
    }

    let raf = 0;
    let last = performance.now();
    let elapsed = 0;
    let shownReady = false;
    let lastCount = -1;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;
      const e = elapsed;
      const typed = Math.floor(ease(e / T.type) * EXAMPLE_PUBKEY.length);
      if (hexRef.current) hexRef.current.textContent = EXAMPLE_PUBKEY.slice(0, typed);
      const weave = easeInOut((e - T.type) / (T.weaveEnd - T.type));
      const veil = easeInOut((e - T.weaveEnd) / (T.veilEnd - T.weaveEnd));
      const count = Math.round(weave * 1024);
      if (counterRef.current && count !== lastCount) {
        counterRef.current.textContent = String(count).padStart(4, "0");
        if (count > 0 && count < 1024 && count % 16 === 0) getEngine().play("tick");
        lastCount = count;
      }
      if (counterWrapRef.current) counterWrapRef.current.style.opacity = String(Math.min(1, weave * 4) * (1 - veil));
      if (hexWrapRef.current) {
        hexWrapRef.current.style.opacity = String(Math.max(0, 1 - veil * 1.25));
        hexWrapRef.current.style.filter = `blur(${(veil * 6).toFixed(2)}px)`;
      }
      fabric.render({ weave, veil, time: e });
      if (e >= 0.5) setSkippable(true);
      if (!shownReady && e >= T.veilEnd) {
        shownReady = true;
        setReady(true);
      }
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    const onVis = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else start();
    };
    const onResize = () => fabric.resize();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("resize", onResize);
    start();
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", onResize);
      fabric.dispose();
    };
  }, [mode]);

  useEffect(() => {
    if (ready) enterRef.current?.focus({ preventScroll: true });
  }, [ready]);

  const finish = useCallback(() => {
    try {
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* session storage unavailable: the intro simply plays again next time */
    }
    setLeaving(true);
  }, []);

  const enter = useCallback(async () => {
    try {
      await startAudio();
      getEngine().play("draw");
    } catch {
      /* audio is optional */
    }
    finish();
  }, [finish]);

  useEffect(() => {
    if (!(mode === "full" || mode === "static") || !ready) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === " ") && document.activeElement?.tagName !== "BUTTON") {
        e.preventDefault();
        void enter();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, ready, enter]);

  if (mode === "done") return null;

  if (mode === "fade")
    return (
      <motion.div
        aria-hidden
        className="fixed inset-0 z-[80] bg-ink"
        initial={{ opacity: 1 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 0.4 }}
        onAnimationComplete={() => setMode("done")}
        style={{ pointerEvents: "none" }}
      />
    );

  return (
    <AnimatePresence onExitComplete={() => setMode("done")}>
      {!leaving && (
        <motion.div
          key="intro"
          data-intro
          role="dialog"
          aria-modal="true"
          aria-label={`${brand.name} intro`}
          className="intro fixed inset-0 z-[80] overflow-hidden bg-ink text-mist"
          exit={{ clipPath: "inset(0% 0% 100% 0% round 0 0 48% 48%)", opacity: 0.6 }}
          initial={{ clipPath: "inset(0% 0% 0% 0% round 0 0 0% 0%)" }}
          transition={{ duration: 0.85, ease: [0.65, 0, 0.35, 1] }}
        >
          <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden />

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6">
            <div ref={hexWrapRef} className="max-w-[min(92vw,760px)] text-center" aria-hidden={mode === "static"}>
              <div className="eyebrow mb-3 text-shade">{copy.intro.exampleLabel}</div>
              <div className="break-all font-mono text-[clamp(0.85rem,2.4vw,1.35rem)] leading-relaxed text-mist [text-shadow:0_0_18px_color-mix(in_oklab,var(--ember)_55%,transparent)]">
                <span ref={hexRef} />
                <span className="ml-0.5 inline-block h-[1.1em] w-[0.55ch] translate-y-[0.18em] animate-pulse bg-mist/70" />
              </div>
              <div className="mt-3 font-mono text-xs uppercase tracking-[0.3em] text-ember/90">{copy.intro.exposed}</div>
            </div>
            <div ref={counterWrapRef} className="absolute bottom-[14vh] text-center opacity-0" aria-hidden>
              <span ref={counterRef} className="tnum font-mono text-3xl text-moon">
                0000
              </span>
              <div className="eyebrow mt-1">{copy.intro.counterLabel}</div>
            </div>
          </div>

          <AnimatePresence>
            {ready && (
              <motion.div
                className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.6 }}
              >
                <motion.div
                  initial={{ opacity: 0, y: -14, scale: 0.9, filter: "blur(8px)" }}
                  animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                  transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
                  className="mb-5 drop-shadow-[0_0_40px_rgba(111,240,210,0.25)]"
                >
                  <Mark className="size-[clamp(4.5rem,14vw,7rem)]" priority />
                </motion.div>
                <motion.h1
                  className="font-display text-[clamp(3.2rem,12vw,8.5rem)] font-light italic leading-none"
                  initial={{ letterSpacing: "0.32em", opacity: 0, filter: "blur(10px)" }}
                  animate={{ letterSpacing: "-0.02em", opacity: 1, filter: "blur(0px)" }}
                  transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }}
                >
                  {brand.name}
                </motion.h1>
                <motion.p
                  className="mt-5 max-w-md text-lg text-mist/80"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.5, duration: 0.7 }}
                >
                  {brand.tagline}
                </motion.p>
                <MagneticEnter onEnter={enter} buttonRef={enterRef} />
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {skippable && !ready && (
              <motion.button
                type="button"
                onClick={finish}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="absolute right-4 top-4 rounded-full border border-seam-strong bg-ink/40 px-4 py-2 text-sm text-mist/80 backdrop-blur hover:text-mist sm:right-6 sm:top-6"
              >
                {copy.intro.skip}
              </motion.button>
            )}
          </AnimatePresence>
          {ready && (
            <button
              type="button"
              onClick={finish}
              className="absolute right-4 top-4 rounded-full px-4 py-2 text-sm text-mist/60 hover:text-mist sm:right-6 sm:top-6"
            >
              {copy.intro.skip}
            </button>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function MagneticEnter({ onEnter, buttonRef }: { onEnter: () => void; buttonRef: React.RefObject<HTMLButtonElement | null> }) {
  const [pos, setPos] = useState({ x: 0, y: 0 });
  return (
    <motion.div
      className="mt-10 p-6"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.9, duration: 0.6 }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setPos({ x: (e.clientX - r.left - r.width / 2) * 0.3, y: (e.clientY - r.top - r.height / 2) * 0.3 });
      }}
      onPointerLeave={() => setPos({ x: 0, y: 0 })}
    >
      <motion.button
        ref={buttonRef}
        type="button"
        onClick={onEnter}
        animate={{ x: pos.x, y: pos.y }}
        whileTap={{ scale: 0.95 }}
        transition={{ type: "spring", stiffness: 300, damping: 18 }}
        className="group relative inline-flex h-14 min-w-44 items-center justify-center gap-3 rounded-full border border-moon/60 bg-ink/50 px-9 text-base font-semibold tracking-wide text-moon backdrop-blur-md [animation:pulse-ring_2.4s_ease-out_infinite] hover:bg-moon hover:text-moon-ink"
      >
        {copy.intro.enter}
        <svg viewBox="0 0 20 20" className="size-4 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="M4 10h12M11 5l5 5-5 5" />
        </svg>
      </motion.button>
      <div className="eyebrow mt-4 text-center opacity-70">{copy.intro.hint}</div>
    </motion.div>
  );
}
