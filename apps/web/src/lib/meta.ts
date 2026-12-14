import type { Metadata } from "next";
import { brand, copy } from "@qcloak/config";

/** Per-page metadata with a canonical URL. OG images come from each route's opengraph-image. */
export function pageMeta(opts: { title?: string; description?: string; path: string }): Metadata {
  const title = opts.title ? `${opts.title} · ${brand.name}` : `${brand.name} — ${brand.tagline}`;
  const description = opts.description ?? copy.meta.description;
  return {
    title,
    description,
    alternates: { canonical: opts.path },
    openGraph: { title, description, url: opts.path, siteName: brand.name, type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}
