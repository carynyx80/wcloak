import { brand } from "@qcloak/config";
import { pageMeta } from "@/lib/meta";
import { FILM } from "@/components/landing/film";

export const metadata = pageMeta({
  title: "The film",
  description: `${brand.name} in 72 seconds: why your wallet key is exposed, and how a cloak of one time keys covers it.`,
  path: "/film",
});

export default function FilmPage() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 pb-24 pt-10 md:px-8 md:pt-16">
      <h1 className="text-[clamp(2.3rem,5vw,3.6rem)] font-light leading-[1.05]">The film</h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-mist/75">
        {brand.name} in 72 seconds. Quantum visuals are a simulation. {brand.name} is live on Robinhood Chain and unaudited.
      </p>
      <div className="mt-10 overflow-hidden rounded-3xl border border-seam bg-ink">
        <video className="block aspect-video w-full" src={FILM.src} poster={FILM.poster} controls playsInline preload="metadata" aria-label={FILM.title} />
      </div>
      <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <a href={FILM.vertical} className="font-semibold text-moon hover:underline">
          Vertical cut (1080 × 1920)
        </a>
        <a href={FILM.src} download="qcloak-film.mp4" className="text-mist/70 hover:text-mist">
          Download MP4 (1920 × 1080)
        </a>
        <a href={FILM.vertical} download="qcloak-film-vertical.mp4" className="text-mist/70 hover:text-mist">
          Download vertical MP4
        </a>
      </div>
    </div>
  );
}
