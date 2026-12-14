import Link from "next/link";
import { copy } from "@qcloak/config";
import { docsIntro, docsPages } from "@/content";
import { Article, SideNav } from "@/components/content/Render";
import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta({ title: copy.docs.title, description: docsIntro.description, path: "/docs" });

export default function DocsIndex() {
  return (
    <>
      <Article page={docsIntro} eyebrow={copy.docs.title} nav={<SideNav title={copy.docs.title} base="/docs" pages={docsPages} />} />
      <div className="mx-auto grid max-w-[1200px] gap-4 px-4 md:grid-cols-2 md:px-8 lg:grid-cols-3">
        {docsPages.map((p) => (
          <Link key={p.slug} href={`/docs/${p.slug}`} className="card group p-6 transition-colors hover:border-moon/40">
            <h2 className="text-xl font-normal group-hover:text-moon">{p.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist/70">{p.description}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
