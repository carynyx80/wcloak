import { notFound } from "next/navigation";
import { copy } from "@qcloak/config";
import { guides } from "@/content";
import { Article, SideNav } from "@/components/content/Render";
import { pageMeta } from "@/lib/meta";

export const dynamicParams = false;

export function generateStaticParams() {
  return guides.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = guides.find((x) => x.slug === slug);
  return p ? pageMeta({ title: p.title, description: p.description, path: `/guides/${slug}` }) : {};
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = guides.find((p) => p.slug === slug);
  if (!page) notFound();
  return <Article page={page} eyebrow={copy.guides.title} nav={<SideNav title={copy.guides.title} base="/guides" pages={guides} current={slug} />} />;
}
