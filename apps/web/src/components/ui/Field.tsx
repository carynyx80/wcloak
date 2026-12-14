import { cn } from "@/lib/cn";

export function Field({ label, hint, error, children, className }: { label: string; hint?: React.ReactNode; error?: string | null; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block", className)}>
      <span className="text-sm font-medium text-mist/85">{label}</span>
      <div className="mt-1.5">{children}</div>
      {error ? <span className="mt-1.5 block text-sm text-ember">{error}</span> : hint ? <span className="mt-1.5 block text-xs leading-relaxed text-shade">{hint}</span> : null}
    </label>
  );
}

export const inputCls =
  "h-12 w-full rounded-xl border border-seam-strong bg-ink/60 px-4 text-mist outline-none transition-colors placeholder:text-shade/70 focus:border-moon focus-visible:outline-none";

export function Panel({ children, className, tone }: { children: React.ReactNode; className?: string; tone?: "warn" | "danger" | "ok" }) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-4 text-sm leading-relaxed",
        tone === "warn" && "border-lamp/40 bg-lamp/[0.07]",
        tone === "danger" && "border-ember/45 bg-ember/[0.08]",
        tone === "ok" && "border-moon/35 bg-moon/[0.06]",
        !tone && "border-seam bg-ink/40",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("skeleton block", className)} />;
}

export function PageTitle({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="text-[clamp(2.2rem,5vw,3.4rem)] font-light leading-none">{title}</h1>
        {description && <p className="mt-3 text-[1.02rem] leading-relaxed text-mist/70">{description}</p>}
      </div>
      {children}
    </div>
  );
}
