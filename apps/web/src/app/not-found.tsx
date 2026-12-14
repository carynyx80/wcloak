import { copy } from "@qcloak/config";
import { SiteFooter, SiteHeader } from "@/components/shell/SiteChrome";
import { ButtonLink } from "@/components/ui/Button";
import { FloatingMark } from "@/components/FloatingMark";

export const metadata = { title: copy.notFound.title, robots: { index: false } };

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="relative mx-auto flex min-h-[70dvh] max-w-[1200px] flex-col items-center justify-center px-4 py-16 text-center">
        <div aria-hidden className="weave-bg absolute inset-0 -z-10 opacity-50" />
        <FloatingMark />
        <div className="eyebrow mt-6">404</div>
        <h1 className="mt-3 text-[clamp(2.2rem,6vw,4rem)] font-light italic leading-tight">{copy.notFound.title}</h1>
        <p className="mt-4 max-w-md text-lg text-mist/70">{copy.notFound.body}</p>
        <ButtonLink href="/" size="lg" className="mt-9">
          {copy.notFound.home}
        </ButtonLink>
      </main>
      <SiteFooter />
    </>
  );
}
