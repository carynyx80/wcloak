import Link from "next/link";
import { copy, sourceLink } from "@qcloak/config";
import type { Block, Inline, Page } from "@/content/types";
import citations from "@/generated/citations.json";
import { cn } from "@/lib/cn";

const cites = citations as Record<string, number>;

/** Renders [label](href), `code` and **bold** inside a string. */
export function Rich({ text }: { text: Inline }) {
  const out: React.ReactNode[] = [];
  const re = /\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) {
      const href = m[2];
      const ext = /^https?:/.test(href);
      out.push(
        ext ? (
          <a key={k++} href={href} target="_blank" rel="noreferrer noopener">
            {m[1]}
          </a>
        ) : (
          <Link key={k++} href={href}>
            {m[1]}
          </Link>
        ),
      );
    } else if (m[3]) out.push(<code key={k++}>{m[3]}</code>);
    else if (m[4]) out.push(<strong key={k++} className="font-semibold text-mist">{m[4]}</strong>);
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function Cite({ file, symbol, note }: { file: string; symbol: string; note?: Inline }) {
  const line = cites[`${file}:${symbol}`];
  const path = `packages/contracts/src/${file}`;
  return (
    <figure className="not-prose my-6 overflow-hidden rounded-2xl border border-seam bg-ink/50">
      <div className="flex flex-wrap items-center gap-2 border-b border-seam px-4 py-2.5">
        <span className="eyebrow">{copy.docs.cites}</span>
        <a href={sourceLink(path, line)} target="_blank" rel="noreferrer noopener" className="link font-mono text-xs">
          {path}:{line}
        </a>
      </div>
      <pre className="overflow-x-auto px-4 py-3 font-mono text-[0.82rem] text-moon/90">
        <code>{symbol}</code>
      </pre>
      {note && (
        <figcaption className="border-t border-seam px-4 py-3 text-sm leading-relaxed text-mist/75">
          <Rich text={note} />
        </figcaption>
      )}
    </figure>
  );
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case "p":
            return (
              <p key={i} className="my-4">
                <Rich text={b.text} />
              </p>
            );
          case "h2":
            return (
              <h2 key={i} id={slugify(b.text)} className="mt-12 scroll-mt-24 text-[1.75rem] font-normal leading-tight">
                {b.text}
              </h2>
            );
          case "list":
            return (
              <ul key={i} className="my-4 space-y-2.5">
                {b.items.map((t, j) => (
                  <li key={j} className="flex gap-3 leading-relaxed text-mist/85">
                    <span className="mt-[0.7em] size-1.5 shrink-0 rounded-full bg-moon/80" aria-hidden />
                    <span>
                      <Rich text={t} />
                    </span>
                  </li>
                ))}
              </ul>
            );
          case "steps":
            return (
              <ol key={i} className="relative my-8 space-y-6 border-l border-seam pl-8">
                {b.items.map((s, j) => (
                  <li key={j} className="relative">
                    <span className="absolute -left-[45px] flex size-8 items-center justify-center rounded-full border border-moon/50 bg-ink font-mono text-xs text-moon">
                      {j + 1}
                    </span>
                    <h3 className="text-xl font-normal">{s.title}</h3>
                    <p className="mt-1.5">
                      <Rich text={s.body} />
                    </p>
                    {s.calls && (
                      <p className="mt-2 text-sm text-shade">
                        Calls <code>{s.calls}</code>
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            );
          case "cite":
            return <Cite key={i} file={b.file} symbol={b.symbol} note={b.note} />;
          case "callout":
            return (
              <div
                key={i}
                className={cn(
                  "my-6 rounded-2xl border p-4 leading-relaxed",
                  b.tone === "warn" ? "border-lamp/40 bg-lamp/[0.07]" : "border-moon/30 bg-moon/[0.05]",
                )}
              >
                <Rich text={b.text} />
              </div>
            );
          case "code":
            return (
              <pre key={i} className="my-6 overflow-x-auto rounded-2xl border border-seam bg-ink/70 p-4 font-mono text-[0.82rem] leading-relaxed">
                <code>{b.code}</code>
              </pre>
            );
        }
      })}
    </>
  );
}

export function Article({ page, eyebrow, nav }: { page: Page; eyebrow: string; nav?: React.ReactNode }) {
  const headings = page.blocks.filter((b): b is { type: "h2"; text: string } => b.type === "h2");
  return (
    <div className="mx-auto grid max-w-[1200px] gap-10 px-4 pb-10 pt-10 md:px-8 md:pt-16 lg:grid-cols-[220px_minmax(0,1fr)_200px]">
      <aside className="hidden lg:block">{nav}</aside>
      <article className="prose-cloak min-w-0 max-w-[720px]">
        <div className="eyebrow">{eyebrow}</div>
        <h1 className="mt-3 text-[clamp(2.3rem,5vw,3.6rem)] font-light leading-[1.05]">{page.title}</h1>
        <p className="mt-4 text-lg leading-relaxed text-mist/70">{page.description}</p>
        <div className="mt-8">
          <Blocks blocks={page.blocks} />
        </div>
        {page.notProtected.length > 0 && (
          <section aria-labelledby="not-protected" className="mt-14 rounded-3xl border border-ember/30 bg-ember/[0.05] p-6">
            <h2 id="not-protected" className="text-2xl font-normal">
              {copy.docs.notProtected}
            </h2>
            <ul className="mt-4 space-y-2.5">
              {page.notProtected.map((t, j) => (
                <li key={j} className="flex gap-3 leading-relaxed text-mist/85">
                  <span className="mt-[0.7em] size-1.5 shrink-0 rounded-full bg-ember" aria-hidden />
                  <span>
                    <Rich text={t} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {nav && <div className="mt-12 lg:hidden">{nav}</div>}
      </article>
      <aside className="hidden lg:block">
        {headings.length > 0 && (
          <nav aria-label={copy.docs.onThisPage} className="sticky top-24">
            <div className="eyebrow">{copy.docs.onThisPage}</div>
            <ul className="mt-3 space-y-2 border-l border-seam pl-4 text-sm">
              {headings.map((h) => (
                <li key={h.text}>
                  <a href={`#${slugify(h.text)}`} className="text-shade hover:text-mist">
                    {h.text}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </aside>
    </div>
  );
}

export function SideNav({ title, base, pages, current }: { title: string; base: string; pages: { slug: string; title: string }[]; current?: string }) {
  return (
    <nav aria-label={title} className="sticky top-24">
      <Link href={base} className="eyebrow hover:text-mist">
        {title}
      </Link>
      <ul className="mt-3 space-y-1">
        {pages.map((p) => (
          <li key={p.slug}>
            <Link
              href={`${base}/${p.slug}`}
              aria-current={current === p.slug ? "page" : undefined}
              className={cn(
                "block rounded-lg px-3 py-2 text-sm transition-colors",
                current === p.slug ? "bg-weave-2 text-mist" : "text-shade hover:text-mist",
              )}
            >
              {p.title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
