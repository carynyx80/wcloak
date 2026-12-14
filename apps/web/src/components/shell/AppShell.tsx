"use client";

import { AnimatePresence, motion, useDragControls } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { brand, copy } from "@qcloak/config";
import { Mark } from "@/components/Logo";
import { cn } from "@/lib/cn";
import { setPrefs, usePrefs } from "@/lib/prefs";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { Icon } from "./icons";
import { appNav, isActive, learnNav, mobileTabs, type NavItem } from "./nav";
import { ChainPill, ReplayIntroLink, SoundToggle, ThemeToggle, UnauditedBadge } from "./controls";

const spring = { type: "spring", stiffness: 380, damping: 36, mass: 0.8 } as const;

function NavLink({ item, collapsed, onNavigate }: { item: NavItem; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname() ?? "/";
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        "group/nav relative flex h-11 items-center gap-3 rounded-xl px-[14px] text-[0.94rem] font-medium transition-colors",
        active ? "text-mist" : "text-shade hover:text-mist hover:bg-weave-2/70",
      )}
    >
      {active && (
        <motion.span
          layoutId="nav-active"
          transition={spring}
          className="absolute inset-0 rounded-xl border border-seam-strong bg-weave-2"
          aria-hidden
        />
      )}
      {active && (
        <motion.span
          layoutId="nav-thread"
          transition={spring}
          aria-hidden
          className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-moon shadow-[0_0_12px_var(--moon)]"
        />
      )}
      <span className={cn("relative z-10 shrink-0", active && "text-moon")}>{Icon[item.icon]("size-5")}</span>
      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.span
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6 }}
            transition={{ duration: 0.16 }}
            className="relative z-10 truncate"
          >
            {item.label}
          </motion.span>
        )}
      </AnimatePresence>
      {collapsed && (
        <span
          role="tooltip"
          className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg border border-seam-strong bg-weave px-2.5 py-1.5 text-xs text-mist opacity-0 shadow-xl transition-opacity group-hover/nav:opacity-100 group-focus-visible/nav:opacity-100"
        >
          {item.label}
        </span>
      )}
    </Link>
  );
}

function SidebarBody({
  collapsed,
  onToggle,
  onNavigate,
  toggleLabel,
}: {
  collapsed: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
  toggleLabel: string;
}) {
  return (
    <div className="flex h-full flex-col gap-2 overflow-hidden px-3 py-4">
      <div className={cn("flex h-11 items-center", collapsed ? "justify-center" : "justify-between pl-2")}>
        <Link href="/" aria-label={brand.name} className="flex items-center gap-2.5" onClick={onNavigate}>
          <Mark className="size-8" />
          {!collapsed && <span className="font-display text-xl font-medium italic tracking-tight">{brand.name}</span>}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label={toggleLabel}
            title={`${toggleLabel}. ${copy.nav.shortcut}`}
            className="inline-flex size-9 items-center justify-center rounded-lg text-shade hover:bg-weave-2 hover:text-mist"
          >
            {Icon.panel("size-5")}
          </button>
        )}
      </div>
      {collapsed && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={toggleLabel}
          title={`${toggleLabel}. ${copy.nav.shortcut}`}
          className="mx-auto inline-flex size-10 items-center justify-center rounded-lg text-shade hover:bg-weave-2 hover:text-mist"
        >
          {Icon.panel("size-5")}
        </button>
      )}
      <nav aria-label="App" className="mt-3 flex flex-col gap-1">
        {appNav.map((i) => (
          <NavLink key={i.href} item={i} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
      </nav>
      <div className="mx-3 my-3 h-px bg-seam" />
      <nav aria-label="Learn" className="flex flex-col gap-1">
        {learnNav.map((i) => (
          <NavLink key={i.href} item={i} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
      </nav>
      <div className={cn("mt-auto flex gap-1 pt-4", collapsed ? "flex-col items-center" : "flex-col")}>
        <SoundToggle withLabel={!collapsed} />
        <ThemeToggle withLabel={!collapsed} />
        <ReplayIntroLink withLabel={!collapsed} />
        <div className={cn("flex gap-1", collapsed ? "flex-col" : "px-1 pt-2")}>
          {brand.links.x && (
            <a
              href={brand.links.x}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={copy.nav.x}
              className="inline-flex size-10 items-center justify-center rounded-xl text-shade hover:bg-weave-2 hover:text-mist"
            >
              {Icon.x("size-4")}
            </a>
          )}
          <a
            href={brand.links.github}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={copy.nav.github}
            className="inline-flex size-10 items-center justify-center rounded-xl text-shade hover:bg-weave-2 hover:text-mist"
          >
            {Icon.github("size-5")}
          </a>
        </div>
      </div>
    </div>
  );
}

function MoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const controls = useDragControls();
  const pathname = usePathname();
  useEffect(() => {
    onClose();
    // close when the route changes
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const items: NavItem[] = [...appNav.slice(mobileTabs.length), ...learnNav];
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="scrim"
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm md:hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            key="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={copy.nav.more}
            className="safe-bottom fixed inset-x-0 bottom-0 z-[61] rounded-t-[28px] border-t border-seam-strong bg-weave pb-4 shadow-[0_-20px_60px_-20px_black] md:hidden"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={spring}
            drag="y"
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 90 || info.velocity.y > 500) onClose();
            }}
          >
            <div
              className="flex h-8 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
              onPointerDown={(e) => controls.start(e)}
            >
              <span className="h-1.5 w-12 rounded-full bg-seam-strong" aria-hidden />
            </div>
            <nav aria-label={copy.nav.more} className="grid grid-cols-2 gap-2 px-4 pt-1">
              {items.map((i) => (
                <Link
                  key={i.href}
                  href={i.href}
                  className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-seam bg-weave-2/60 px-4 text-sm font-medium text-mist active:scale-[0.98]"
                >
                  <span className="text-moon">{Icon[i.icon]("size-5")}</span>
                  {i.label}
                </Link>
              ))}
            </nav>
            <div className="mt-3 flex items-center justify-around border-t border-seam px-4 pt-3">
              <SoundToggle withLabel />
              <ThemeToggle />
              <ReplayIntroLink />
              {brand.links.x && (
                <a
                  href={brand.links.x}
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label={copy.nav.x}
                  className="inline-flex size-11 items-center justify-center rounded-xl text-shade"
                >
                  {Icon.x("size-4")}
                </a>
              )}
              <a
                href={brand.links.github}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={copy.nav.github}
                className="inline-flex size-11 items-center justify-center rounded-xl text-shade"
              >
                {Icon.github("size-5")}
              </a>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function MobileTabBar({ onMore, moreOpen }: { onMore: () => void; moreOpen: boolean }) {
  const pathname = usePathname() ?? "/";
  return (
    <nav
      aria-label="Primary"
      className="safe-bottom fixed inset-x-0 bottom-0 z-50 border-t border-seam bg-ink/85 backdrop-blur-xl md:hidden"
    >
      <div className="grid h-16 grid-cols-4">
        {mobileTabs.map((t) => {
          const active = isActive(pathname, t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex flex-col items-center justify-center gap-1 text-[0.7rem] font-semibold",
                active ? "text-moon" : "text-shade",
              )}
            >
              {active && (
                <motion.span
                  layoutId="tab-thread"
                  className="absolute top-0 h-[2px] w-10 rounded-full bg-moon shadow-[0_0_10px_var(--moon)]"
                  transition={spring}
                />
              )}
              {Icon[t.icon]("size-[22px]")}
              {t.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={onMore}
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          className={cn("flex flex-col items-center justify-center gap-1 text-[0.7rem] font-semibold", moreOpen ? "text-moon" : "text-shade")}
        >
          {Icon.more("size-[22px]")}
          {copy.nav.more}
        </button>
      </div>
    </nav>
  );
}

export function AppShell({
  children,
  wallet,
  wrongChain,
}: {
  children: React.ReactNode;
  wallet?: React.ReactNode;
  wrongChain?: boolean;
}) {
  const { sidebarCollapsed } = usePrefs();
  const isDesktop = useMediaQuery("(min-width: 1024px)", true);
  const [overlay, setOverlay] = useState(false);
  const [more, setMore] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const collapsed = isDesktop ? sidebarCollapsed : true;
  const toggle = () => {
    if (isDesktop) setPrefs({ sidebarCollapsed: !sidebarCollapsed });
    else setOverlay((o) => !o);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === "[" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        toggle();
      }
      if (e.key === "Escape") setOverlay(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="flex min-h-dvh">
      <motion.aside
        aria-label="Sidebar"
        initial={false}
        animate={{ width: collapsed ? 72 : 264 }}
        transition={ready ? spring : { duration: 0 }}
        className="sticky top-0 z-40 hidden h-dvh shrink-0 border-r border-seam bg-weave/70 backdrop-blur-xl md:block"
      >
        <SidebarBody
          collapsed={collapsed}
          onToggle={toggle}
          toggleLabel={collapsed ? copy.nav.expand : copy.nav.collapse}
        />
      </motion.aside>

      <AnimatePresence>
        {overlay && !isDesktop && (
          <>
            <motion.div
              className="fixed inset-0 z-[55] hidden bg-black/50 backdrop-blur-sm md:block"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOverlay(false)}
            />
            <motion.aside
              aria-label="Sidebar"
              className="fixed inset-y-0 left-0 z-[56] hidden w-[264px] border-r border-seam-strong bg-weave shadow-2xl md:block"
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={spring}
            >
              <SidebarBody
                collapsed={false}
                onToggle={() => setOverlay(false)}
                onNavigate={() => setOverlay(false)}
                toggleLabel={copy.nav.collapse}
              />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-seam bg-ink/75 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-2 px-4 sm:gap-3 md:px-8">
            <Link href="/" aria-label={brand.name} className="flex items-center gap-2 md:hidden">
              <Mark className="size-7" />
            </Link>
            <ChainPill wrong={wrongChain} className="hidden sm:inline-flex" />
            <UnauditedBadge />
            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              <SoundToggle className="hidden md:inline-flex" />
              <ThemeToggle className="hidden md:inline-flex" />
              {wallet}
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1200px] flex-1 px-4 pb-28 pt-6 md:px-8 md:pb-16 md:pt-10">
          {children}
        </main>
      </div>

      <MobileTabBar onMore={() => setMore((m) => !m)} moreOpen={more} />
      <MoreSheet open={more} onClose={() => setMore(false)} />
    </div>
  );
}
