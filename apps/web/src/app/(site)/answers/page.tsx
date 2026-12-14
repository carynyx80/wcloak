import Link from "next/link";
import { copy } from "@qcloak/config";
import { answers } from "@/content";
import { Rich, slugify } from "@/components/content/Render";
import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta({ title: copy.answers.title, description: copy.answers.description, path: "/answers" });

export default function AnswersPage() {
  return (
    <div className="mx-auto max-w-[860px] px-4 pt-10 md:px-8 md:pt-16">
      <div className="eyebrow">{copy.answers.title}</div>
      <h1 className="mt-3 text-[clamp(2.3rem,5vw,3.6rem)] font-light leading-[1.05]">{copy.answers.description}</h1>
      <div className="prose-cloak mt-10 divide-y divide-seam border-y border-seam">
        {answers.map((f) => (
          <details key={f.q} id={slugify(f.q)} className="group scroll-mt-24 py-2">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-lg font-medium text-mist [&::-webkit-details-marker]:hidden">
              {f.q}
              <span aria-hidden className="text-2xl font-light text-moon transition-transform duration-300 group-open:rotate-45">
                +
              </span>
            </summary>
            <div className="pb-5">
              <p>
                <Rich text={f.a} />
              </p>
              <Link href={f.href} className="mt-2 inline-block text-sm">
                {copy.common.readMore} →
              </Link>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
