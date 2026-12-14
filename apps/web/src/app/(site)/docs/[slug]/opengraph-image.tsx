import { docsPages } from "@/content";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = "Docs";

export function generateStaticParams() {
  return docsPages.map((p) => ({ slug: p.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = docsPages.find((x) => x.slug === slug);
  return ogImage({ eyebrow: "Docs", title: p?.title ?? "Docs", description: p?.description });
}
