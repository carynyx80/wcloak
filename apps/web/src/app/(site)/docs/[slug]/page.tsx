import { notFound } from "next/navigation";
import { copy } from "@qcloak/config";
import { docsPages } from "@/content";
import { Article, SideNav } from "@/components/content/Render";
import { pageMeta } from "@/lib/meta";

export const dynamicParams = false;

export function generateStaticParams() {
  return docsPages.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = docsPages.find((x) => x.slug === slug);
  return p ? pageMeta({ title: p.title, description: p.description, path: `/docs/${slug}` }) : {};
}

export default async function DocPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = docsPages.find((p) => p.slug === slug);
  if (!page) notFound();
  return <Article page={page} eyebrow={copy.docs.title} nav={<SideNav title={copy.docs.title} base="/docs" pages={docsPages} current={slug} />} />;
}
