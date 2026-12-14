import Link from "next/link";
import { copy, deployments, launchVenue } from "@qcloak/config";
import { pageMeta } from "@/lib/meta";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/shell/icons";
import { TokenLive } from "@/components/token/TokenLive";
import { ProductCards, WhoTable } from "@/components/token/sections";

export const metadata = pageMeta({ title: copy.token.title, description: copy.token.description, path: "/token" });

const T = copy.token;

export default function TokenPage() {
  const token = deployments.token;
  return (
    <div className="mx-auto max-w-[1080px] px-4 pb-10 pt-10 md:px-8 md:pt-16">
      <header className="max-w-[760px]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="eyebrow">{T.eyebrow}</span>
          {token ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-moon/40 bg-moon/[0.07] px-2.5 py-1 text-xs font-semibold text-moon">
              <span aria-hidden className="size-1.5 rounded-full bg-moon shadow-[0_0_8px_var(--moon)]" />
              {T.live}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-lamp/40 bg-lamp/[0.07] px-2.5 py-1 text-xs font-semibold text-lamp">
              <span aria-hidden className="size-1.5 rounded-full bg-lamp" />
              {T.notLaunched.badge}
            </span>
          )}
        </div>
        <h1 className="mt-4 font-display text-[clamp(2.6rem,7vw,4.4rem)] font-light leading-[1.02] tracking-tight">{T.title}</h1>
        <p className="mt-4 text-lg leading-relaxed text-mist/75">{T.description}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink href="/alerts">
            {Icon.alerts("size-4")}
            {T.cta}
          </ButtonLink>
          <ButtonLink href="/contracts" variant="ghost">
            {copy.nav.contracts}
          </ButtonLink>
        </div>
      </header>

      <section aria-labelledby="vault-line" className="card grain relative mt-10 overflow-hidden p-6 sm:p-8">
        <div aria-hidden className="weave-bg absolute inset-0 opacity-60" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-moon/40 bg-moon/[0.08] text-moon">
            {Icon.vault("size-6")}
          </span>
          <div>
            <h2 id="vault-line" className="text-2xl font-normal">
              {T.vault.title}
            </h2>
            <p className="mt-2 max-w-2xl leading-relaxed text-mist/75">{T.vault.body}</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="live" className="mt-10">
        <h2 id="live" className="text-[1.7rem] font-light">
          {T.figures.title}
        </h2>
        <div className="mt-4">
          {token ? (
            <TokenLive token={token} />
          ) : (
            <div className="rounded-[20px] border border-dashed border-lamp/40 bg-lamp/[0.04] p-6 sm:p-8">
              <h3 className="text-xl font-normal text-lamp">{T.notLaunched.title}</h3>
              <p className="mt-2 max-w-2xl leading-relaxed text-mist/75">{T.notLaunched.body}</p>
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="where" className="card mt-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div className="max-w-2xl">
          <h2 id="where" className="text-xl font-normal">
            {T.where.title}
          </h2>
          {token ? (
            <p className="mt-2 text-sm leading-relaxed text-mist/75">{T.where.launched}</p>
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-mist/75">
              <span className="font-semibold text-mist">{T.where.before}</span> {T.where.beforeNote}
            </p>
          )}
        </div>
        {token && (
          <div className="flex flex-wrap gap-2">
            {launchVenue.tokenUrl && (
              <ButtonLink href={launchVenue.tokenUrl} external size="sm">
                {T.where.openToken}
                {Icon.external("size-4")}
              </ButtonLink>
            )}
            <ButtonLink href={launchVenue.url} external size="sm" variant="ghost">
              {T.where.open}
              {Icon.external("size-4")}
            </ButtonLink>
          </div>
        )}
      </section>

      <ProductCards />

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 [&>*]:min-w-0">
        <section aria-labelledby="burn" className="card p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="text-ember">{Icon.flame("size-6")}</span>
            <h2 id="burn" className="text-xl font-normal">
              {T.burn.title}
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-mist/75">{T.burn.body}</p>
          <p className="mt-3 break-all text-xs leading-relaxed text-shade">{T.burn.dead}</p>
        </section>
        <section aria-labelledby="tipsx" className="card p-5 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="text-moon">{Icon.priority("size-6")}</span>
            <h2 id="tipsx" className="text-xl font-normal">
              {T.tips.title}
            </h2>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-mist/75">{T.tips.body}</p>
          {!deployments.tipjar && <p className="mt-3 text-xs text-shade">{T.tips.off}</p>}
        </section>
      </div>

      <WhoTable />

      <p className="mt-6 text-sm leading-relaxed text-shade">
        {T.note}{" "}
        <Link className="link" href="/docs">
          {copy.nav.docs}
        </Link>
      </p>
    </div>
  );
}
