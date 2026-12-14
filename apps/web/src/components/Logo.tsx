import Image from "next/image";
import { brand } from "@qcloak/config";
import { cn } from "@/lib/cn";

/** The mark: a hood whose fold forms a keyhole. Icon-only; the name is set in type next to it. */
export function Mark({ className, title, priority }: { className?: string; title?: string; priority?: boolean }) {
  return (
    <Image
      src={brand.logo.mark}
      alt={title ?? ""}
      aria-hidden={title ? undefined : true}
      width={128}
      height={128}
      priority={priority}
      draggable={false}
      className={cn("shrink-0 select-none object-contain", className)}
    />
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <Mark className="size-8" priority />
      <span className="font-display text-[1.32rem] font-medium italic tracking-tight">{brand.name}</span>
    </span>
  );
}
