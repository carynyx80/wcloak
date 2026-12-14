import Link from "next/link";
import { copy } from "@qcloak/config";
import { guides } from "@/content";
import { pageMeta } from "@/lib/meta";
import { Icon } from "@/components/shell/icons";

export const metadata = pageMeta({ title: copy.guides.title, description: copy.guides.description, path: "/guides" });

export default function GuidesIndex() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-10 md:px-8 md:pt-16">
      <div className="eyebrow">{copy.guides.title}</div>
      <h1 className="mt-3 max-w-2xl text-[clamp(2.3rem,5vw,3.6rem)] font-light leading-[1.05]">{copy.guides.description}</h1>
      <ol className="mt-12 grid gap-4 md:grid-cols-2">
        {guides.map((g, i) => (
          <li key={g.slug}>
            <Link href={`/guides/${g.slug}`} className="card group flex h-full gap-5 p-6 transition-colors hover:border-moon/40">
              <span className="font-mono text-sm text-moon">0{i + 1}</span>
              <span className="flex-1">
                <span className="block text-xl font-normal group-hover:text-moon">{g.title}</span>
                <span className="mt-2 block text-sm leading-relaxed text-mist/70">{g.description}</span>
              </span>
              {Icon.arrow("size-5 shrink-0 text-shade transition-transform group-hover:translate-x-1 group-hover:text-moon")}
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
