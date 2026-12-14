import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Custom colour tokens from globals.css so conflicting text-/bg- utilities resolve predictably.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      font: ["display", "sans", "mono"],
      color: ["ink", "weave", "weave-2", "seam", "seam-strong", "mist", "shade", "moon", "moon-ink", "ember", "lamp"],
    },
  },
});

export function cn(...v: ClassValue[]): string {
  return twMerge(clsx(v));
}
