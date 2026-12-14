import { guides } from "@/content";
import { ogContentType, ogImage, ogSize } from "@/lib/og";

export const size = ogSize;
export const contentType = ogContentType;
export const alt = "Guides";

export function generateStaticParams() {
  return guides.map((p) => ({ slug: p.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = guides.find((x) => x.slug === slug);
  return ogImage({ eyebrow: "Guides", title: p?.title ?? "Guides", description: p?.description });
}
