"use client";

import { motion, useInView, useMotionValue, animate } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { copy } from "@qcloak/config";
import { cn } from "@/lib/cn";

export function Reveal({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

export function SectionHead({ eyebrow, title, body, id }: { eyebrow: string; title: React.ReactNode; body?: string; id?: string }) {
  return (
    <Reveal className="max-w-2xl">
      <div className="eyebrow flex items-center gap-3">
        <span className="h-px w-8 bg-moon/60" aria-hidden />
        {eyebrow}
      </div>
      <h2 id={id} className="mt-4 text-[clamp(2rem,5vw,3.4rem)] font-light leading-[1.05]">
        {title}
      </h2>
      {body && <p className="mt-5 text-lg leading-relaxed text-mist/75">{body}</p>}
    </Reveal>
  );
}

export function SimCard({
  title,
  body,
  children,
  className,
  label = copy.story.simLabel,
}: {
  title: string;
  body: string;
  children: React.ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <Reveal className={cn("card grain flex flex-col overflow-hidden p-5 sm:p-7", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-lamp/30 bg-lamp/10 px-2.5 py-1 font-mono text-[0.66rem] uppercase tracking-[0.14em] text-lamp">
          <span className="size-1.5 rounded-full bg-lamp" aria-hidden />
          {label}
        </span>
        <span className="text-xs text-shade">{copy.story.simNote}</span>
      </div>
      <h3 className="mt-4 text-2xl font-normal sm:text-[1.7rem]">{title}</h3>
      <p className="mt-2 text-[0.95rem] leading-relaxed text-mist/70">{body}</p>
      <div className="mt-6 flex-1">{children}</div>
    </Reveal>
  );
}

/** Number that animates to its value when it scrolls into view. */
export function Counter({ value, format = (n) => Math.round(n).toLocaleString("en-US"), className }: { value: number; format?: (n: number) => string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(0);
  const [text, setText] = useState(format(0));
  const fmt = useRef(format);
  fmt.current = format;
  useEffect(() => {
    const format = fmt.current;
    if (!inView) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setText(format(value));
      return;
    }
    const c = animate(mv, value, { duration: 1.6, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => setText(format(v)) });
    return () => c.stop();
  }, [inView, value, mv]);
  return (
    <span ref={ref} className={cn("tnum", className)}>
      {text}
    </span>
  );
}
