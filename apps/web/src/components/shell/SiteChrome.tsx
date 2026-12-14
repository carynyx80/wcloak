"use client";

import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { brand, copy } from "@qcloak/config";
import { Wordmark, Mark } from "@/components/Logo";
import { ButtonLink } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { Icon } from "./icons";
import { isActive } from "./nav";
import { ReplayIntroLink, SoundToggle, ThemeToggle } from "./controls";

const links = [
  { href: "/scan", label: copy.nav.scan },
  { href: "/proof", label: copy.nav.proof },
  { href: "/contracts", label: copy.nav.contracts },
  { href: "/docs", label: copy.nav.docs },
  { href: "/guides", label: copy.nav.guides },
  { href: "/answers", label: copy.nav.answers },
];

export function SiteHeader() {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, "change", (y) => setScrolled(y > 12));
  useEffect(() => setOpen(false), [pathname]);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 transition-[background,border-color,backdrop-filter] duration-300",
        scrolled || open ? "border-b border-seam bg-ink/75 backdrop-blur-xl" : "border-b border-transparent",
      )}
    >
      <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-4 px-4 md:px-8">
        <Link href="/" aria-label={`${brand.name} home`} className="shrink-0">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="ml-6 hidden items-center gap-1 lg:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isActive(pathname, l.href) ? "page" : undefined}
              className={cn(
                "rounded-full px-3.5 py-2 text-sm font-medium transition-colors",
                isActive(pathname, l.href) ? "text-mist bg-weave-2" : "text-shade hover:text-mist",
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <SoundToggle className="hidden sm:inline-flex" />
          <ThemeToggle className="hidden sm:inline-flex" />
          <ButtonLink href="/vault" size="sm" className="ml-2 hidden sm:inline-flex">
            {copy.nav.openApp}
          </ButtonLink>
          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-xl text-mist lg:hidden"
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label="Menu"
            onClick={() => setOpen((o) => !o)}
          >
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <motion.path animate={{ d: open ? "M4 4L16 16" : "M3 7h14" }} />
              <motion.path animate={{ d: open ? "M16 4L4 16" : "M3 13h14" }} />
            </svg>
          </button>
        </div>
      </div>
      <AnimatePresence>
        {open && (
          <motion.nav
            id="site-menu"
            aria-label="Main"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden border-t border-seam lg:hidden"
          >
            <div className="mx-auto grid max-w-[1200px] gap-1 px-4 py-4">
              <Link href="/vault" className="flex min-h-12 items-center rounded-xl px-3 text-base font-semibold text-moon">
                {copy.nav.openApp}
              </Link>
              {links.map((l) => (
                <Link key={l.href} href={l.href} className="flex min-h-12 items-center rounded-xl px-3 text-base text-mist hover:bg-weave-2">
                  {l.label}
                </Link>
              ))}
              <div className="mt-2 flex items-center gap-2 border-t border-seam pt-3">
                <SoundToggle withLabel />
                <ThemeToggle />
                <ReplayIntroLink />
              </div>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}

export function SiteFooter() {
  const cols: { title: string; links: { href: string; label: string; ext?: boolean }[] }[] = [
    {
      title: copy.footer.columns.product,
      links: [
        { href: "/vault", label: copy.nav.vault },
        { href: "/scan", label: copy.nav.scan },
        { href: "/status", label: copy.nav.status },
      ],
    },
    {
      title: copy.footer.columns.learn,
      links: [
        { href: "/docs", label: copy.nav.docs },
        { href: "/guides", label: copy.nav.guides },
        { href: "/answers", label: copy.nav.answers },
        { href: "/legal", label: copy.nav.legal },
      ],
    },
    {
      title: copy.footer.columns.verify,
      links: [
        { href: "/proof", label: copy.nav.proof },
        { href: "/contracts", label: copy.nav.contracts },
        { href: "/offline", label: copy.nav.offline },
        { href: brand.links.github, label: copy.nav.github, ext: true },
      ],
    },
  ];
  return (
    <footer className="relative mt-24 border-t border-seam">
      <div className="mx-auto grid max-w-[1200px] gap-10 px-4 py-14 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-8">
        <div className="max-w-sm">
          <Mark className="size-10" />
          <p className="mt-4 font-display text-2xl italic">{brand.tagline}</p>
          <p className="mt-3 text-sm leading-relaxed text-shade">{copy.footer.line}</p>
          <div className="mt-5 flex items-center gap-1">
            <ReplayIntroLink withLabel />
            {brand.links.x && (
              <a
                href={brand.links.x}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={copy.nav.x}
                title={copy.nav.x}
                className="inline-flex size-10 items-center justify-center rounded-xl text-shade hover:bg-weave-2 hover:text-mist"
              >
                {Icon.x("size-4")}
              </a>
            )}
          </div>
        </div>
        {cols.map((c) => (
          <div key={c.title}>
            <h2 className="eyebrow !font-mono !tracking-[0.14em]">{c.title}</h2>
            <ul className="mt-4 space-y-2.5">
              {c.links.map((l) => (
                <li key={l.href}>
                  {l.ext ? (
                    <a href={l.href} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 text-sm text-mist/85 hover:text-moon">
                      {l.label} {Icon.external("size-3.5")}
                    </a>
                  ) : (
                    <Link href={l.href} className="text-sm text-mist/85 hover:text-moon">
                      {l.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </footer>
  );
}
