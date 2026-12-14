import type { Metadata } from "next";
import { brand, copy } from "@qcloak/config";

/** The X handle derived from brand.links.x, e.g. "@qcloakx". Undefined when no X link is set. */
export const twitterHandle: string | undefined = brand.links.x ? `@${brand.links.x.replace(/\/+$/, "").split("/").pop()}` : undefined;

/** Per-page metadata with a canonical URL. OG images come from each route's opengraph-image. */
export function pageMeta(opts: { title?: string; description?: string; path: string }): Metadata {
  const title = opts.title ? `${opts.title} · ${brand.name}` : `${brand.name}: ${brand.tagline}`;
  const description = opts.description ?? copy.meta.description;
  return {
    title,
    description,
    alternates: { canonical: opts.path },
    openGraph: { title, description, url: opts.path, siteName: brand.name, type: "website" },
    twitter: { card: "summary_large_image", site: twitterHandle, creator: twitterHandle, title, description },
  };
}
