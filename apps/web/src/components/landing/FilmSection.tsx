"use client";

import Link from "next/link";
import { useState } from "react";
import { Reveal, SectionHead } from "@/components/landing/parts";
import { brand } from "@qcloak/config";
import { FILM } from "@/components/landing/film";

/** Poster with a play button. Clicking swaps in the film, playing inline with sound. */
export function FilmPlayer({ className }: { className?: string }) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className={`relative aspect-video overflow-hidden rounded-3xl border border-seam bg-ink ${className ?? ""}`}>
      {playing ? (
        <video
          className="absolute inset-0 size-full"
          src={FILM.src}
          poster={FILM.poster}
          controls
          autoPlay
          playsInline
          preload="metadata"
          aria-label={FILM.title}
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          className="group absolute inset-0 size-full cursor-pointer"
          aria-label={`Play the film: ${FILM.title}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={FILM.poster} alt="" className="absolute inset-0 size-full object-cover transition-transform duration-700 group-hover:scale-[1.02]" />
          <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink/70 via-ink/10 to-transparent" />
          <span
            aria-hidden
            className="absolute left-1/2 top-1/2 flex size-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-moon/50 bg-ink/60 shadow-[0_0_40px_-8px_var(--moon)] backdrop-blur transition-transform duration-300 group-hover:scale-110 group-focus-visible:scale-110"
          >
            <svg viewBox="0 0 24 24" className="ml-1 size-8 fill-moon">
              <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" />
            </svg>
          </span>
          <span className="absolute bottom-4 left-5 font-mono text-xs text-mist/80">72 s · sound on</span>
        </button>
      )}
    </div>
  );
}

export function FilmSection() {
  return (
    <section aria-labelledby="film" className="mx-auto max-w-[1200px] px-4 py-20 md:px-8">
      <SectionHead id="film" eyebrow="The film" title={<>{brand.name} in <em>72 seconds</em></>} body="Why your wallet key is exposed, and how a cloak of one time keys covers it." />
      <Reveal className="mt-12">
        <FilmPlayer />
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <Link href="/film" className="font-semibold text-moon hover:underline">
            Open the film page
          </Link>
          <a href={FILM.vertical} className="text-mist/70 hover:text-mist">
            Vertical cut
          </a>
        </div>
      </Reveal>
    </section>
  );
}
