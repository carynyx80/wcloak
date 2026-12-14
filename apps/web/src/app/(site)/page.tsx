import Link from "next/link";
import { copy } from "@qcloak/config";
import { pageMeta } from "@/lib/meta";
import { Intro } from "@/components/intro/Intro";
import { Hero } from "@/components/landing/Hero";
import { FilmSection } from "@/components/landing/FilmSection";
import { BurnToy } from "@/components/landing/BurnToy";
import { Reveal, SectionHead } from "@/components/landing/parts";
import { CircuitEditor, DoublingGrid, EntangledPair, HashChain, ShorSim, SuperpositionArrow } from "@/components/landing/sims";
import { QDayMeter, SourcedStats } from "@/components/landing/QDay";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/shell/icons";

export const metadata = pageMeta({ path: "/" });

export default function Landing() {
  return (
    <>
      <noscript>
        <style>{`.intro{display:none!important}`}</style>
      </noscript>
      <Intro />
      <Hero />
      <FilmSection />

      <section aria-labelledby="lock" className="mx-auto max-w-[1200px] px-4 py-20 md:px-8 md:py-28">
        <SectionHead id="lock" eyebrow={copy.lock.eyebrow} title={copy.lock.title} body={copy.lock.body} />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {copy.lock.points.map((p, i) => (
            <Reveal key={p.title} delay={i * 0.08} className="card relative overflow-hidden p-6">
              <div className="font-mono text-sm text-moon">0{i + 1}</div>
              <h3 className="mt-3 text-xl font-normal">{p.title}</h3>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-mist/70">{p.body}</p>
            </Reveal>
          ))}
        </div>
        <div className="mt-6">
          <BurnToy />
        </div>
      </section>

      <section aria-labelledby="story" className="mx-auto max-w-[1200px] px-4 py-20 md:px-8">
        <SectionHead id="story" eyebrow={copy.story.eyebrow} title={<>Qubits, briefly, <em>and honestly labelled</em></>} />
        <div className="mt-12 grid gap-4 lg:grid-cols-2">
          <DoublingGrid />
          <SuperpositionArrow />
          <EntangledPair />
          <CircuitEditor />
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-[1.25fr_1fr]">
          <ShorSim />
          <HashChain />
        </div>
      </section>

      <section aria-labelledby="curve" className="mx-auto max-w-[1200px] px-4 py-20 md:px-8">
        <SectionHead id="curve" eyebrow={copy.curve.eyebrow} title={copy.curve.title} body={copy.curve.body} />
        <div className="mt-12">
          <SourcedStats />
        </div>
      </section>

      <section id="when" aria-labelledby="when-title" className="mx-auto max-w-[1200px] scroll-mt-20 px-4 py-20 md:px-8">
        <SectionHead id="when-title" eyebrow={copy.qday.eyebrow} title={copy.qday.title} body={copy.qday.body} />
        <div className="mt-12">
          <QDayMeter />
        </div>
      </section>

      <section aria-labelledby="screens" className="mx-auto max-w-[1200px] px-4 py-20 md:px-8">
        <SectionHead id="screens" eyebrow={copy.screens.eyebrow} title={copy.screens.title} />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {copy.screens.items.map((s, i) => (
            <Reveal key={s.title} delay={i * 0.08}>
              <Link
                href={s.href}
                className="card group relative flex h-full flex-col overflow-hidden p-6 transition-[border-color,transform] duration-300 hover:-translate-y-1 hover:border-moon/40"
              >
                <ScreenArt i={i} />
                <h3 className="mt-6 text-2xl font-normal">{s.title}</h3>
                <p className="mt-2 flex-1 text-[0.95rem] leading-relaxed text-mist/70">{s.body}</p>
                <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-moon">
                  {copy.common.readMore} {Icon.arrow("size-4 transition-transform group-hover:translate-x-1")}
                </span>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-4 py-24 md:px-8">
        <Reveal className="card grain relative overflow-hidden px-6 py-16 text-center sm:px-12 sm:py-24">
          <div aria-hidden className="weave-bg absolute inset-0 -z-10 opacity-70" />
          <h2 className="text-[clamp(2.4rem,6vw,4.4rem)] font-light italic">{copy.cta.title}</h2>
          <p className="mx-auto mt-5 max-w-xl text-lg text-mist/70">{copy.cta.body}</p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/vault" size="lg">
              {copy.cta.primary}
            </ButtonLink>
            <ButtonLink href="/proof" size="lg" variant="ghost">
              {copy.cta.secondary}
            </ButtonLink>
          </div>
        </Reveal>
      </section>
    </>
  );
}

function ScreenArt({ i }: { i: number }) {
  if (i === 0)
    return (
      <div className="flex h-32 flex-col justify-center gap-2 rounded-2xl border border-seam bg-ink/60 p-4" aria-hidden>
        <div className="h-8 rounded-lg border border-seam-strong px-3 font-mono text-[11px] leading-8 text-shade">bc1q… / 0x…</div>
        <div className="flex gap-2">
          <span className="rounded-full bg-ember/15 px-2 py-0.5 font-mono text-[10px] text-ember">exposed</span>
          <span className="rounded-full bg-moon/15 px-2 py-0.5 font-mono text-[10px] text-moon">hidden until spent</span>
        </div>
      </div>
    );
  if (i === 1)
    return (
      <div className="grid h-32 grid-cols-16 content-center gap-[3px] rounded-2xl border border-seam bg-ink/60 p-4" aria-hidden>
        {Array.from({ length: 64 }, (_, k) => (
          <span key={k} className={k < 11 ? "aspect-square rounded-[2px] bg-ember/60" : k === 11 ? "aspect-square rounded-[2px] bg-moon shadow-[0_0_8px_var(--moon)]" : "aspect-square rounded-[2px] bg-moon/20"} />
        ))}
      </div>
    );
  return (
    <div className="relative flex h-32 items-center rounded-2xl border border-seam bg-ink/60 p-4" aria-hidden>
      <div className="relative h-2 w-full rounded-full bg-weave-2">
        <div className="absolute inset-y-0 left-[16%] right-[6%] rounded-full bg-gradient-to-r from-moon/70 via-lamp/60 to-ember/70" />
        <span className="absolute left-[16%] top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-moon" />
        <span className="absolute right-[6%] top-1/2 size-3 translate-x-1/2 -translate-y-1/2 rounded-full bg-ember" />
      </div>
    </div>
  );
}
