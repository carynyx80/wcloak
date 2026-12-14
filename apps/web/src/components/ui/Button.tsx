"use client";

import { motion, type HTMLMotionProps } from "motion/react";
import Link from "next/link";
import { forwardRef } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "ghost" | "quiet" | "danger";
type Size = "sm" | "md" | "lg";

const base =
  "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold tracking-tight transition-[background,color,border-color,box-shadow,opacity] duration-200 disabled:opacity-45 disabled:pointer-events-none";
const variants: Record<Variant, string> = {
  primary:
    "bg-moon text-moon-ink shadow-[0_0_0_1px_color-mix(in_oklab,var(--moon)_60%,transparent),0_10px_30px_-12px_var(--moon)] hover:shadow-[0_0_0_1px_var(--moon),0_14px_44px_-12px_var(--moon)]",
  ghost: "border border-seam-strong bg-weave/60 text-mist hover:border-moon/60 hover:text-moon backdrop-blur",
  quiet: "text-shade hover:text-mist hover:bg-weave-2",
  danger:
    "bg-ember text-white shadow-[0_10px_30px_-14px_var(--ember)] hover:shadow-[0_0_0_1px_var(--ember),0_14px_40px_-12px_var(--ember)]",
};
const sizes: Record<Size, string> = {
  sm: "h-9 px-4 text-sm",
  md: "h-11 px-5 text-[0.95rem]",
  lg: "h-13 px-7 text-base min-h-[52px]",
};

export type ButtonProps = HTMLMotionProps<"button"> & { variant?: Variant; size?: Size };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", className, ...rest },
  ref,
) {
  return (
    <motion.button
      ref={ref}
      whileTap={{ scale: 0.96 }}
      whileHover={{ y: -1 }}
      transition={{ type: "spring", stiffness: 520, damping: 28 }}
      className={cn(base, variants[variant], sizes[size], className)}
      {...rest}
    />
  );
});

const MotionLink = motion.create(Link);

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
  external,
  ...rest
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: React.ReactNode;
  external?: boolean;
} & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  const cls = cn(base, variants[variant], sizes[size], className);
  if (external)
    return (
      <motion.a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        whileTap={{ scale: 0.96 }}
        whileHover={{ y: -1 }}
        className={cls}
        {...(rest as object)}
      >
        {children}
      </motion.a>
    );
  return (
    <MotionLink
      href={href}
      whileTap={{ scale: 0.96 }}
      whileHover={{ y: -1 }}
      transition={{ type: "spring", stiffness: 520, damping: 28 }}
      className={cls}
      {...(rest as object)}
    >
      {children}
    </MotionLink>
  );
}
