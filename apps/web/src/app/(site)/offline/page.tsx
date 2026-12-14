import { copy } from "@qcloak/config";
import offline from "@/generated/offline.json";
import { pageMeta } from "@/lib/meta";
import { ButtonLink } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";

export const metadata = pageMeta({ title: copy.offline.title, description: copy.offline.description, path: "/offline" });

const FILE = "/offline/qcloak-verify.html";

export default function OfflinePage() {
  const o = offline as { sha256: string | null; bytes: number };
  return (
    <div className="mx-auto max-w-[860px] px-4 pt-10 md:px-8 md:pt-16">
      <div className="eyebrow">{copy.nav.offline}</div>
      <h1 className="mt-3 text-[clamp(2.3rem,5vw,3.6rem)] font-light leading-[1.05]">{copy.offline.title}</h1>
      <p className="mt-5 text-lg leading-relaxed text-mist/75">{copy.offline.body}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href={FILE} size="lg" download="verify-offline.html" external>
          {copy.offline.download}
        </ButtonLink>
        <ButtonLink href={FILE} size="lg" variant="ghost" external>
          {copy.offline.open}
        </ButtonLink>
      </div>
      <section className="card mt-10 p-6">
        <div className="eyebrow">{copy.offline.sha}</div>
        {o.sha256 ? (
          <div className="mt-3 flex items-start gap-2">
            <code className="flex-1 break-all font-mono text-sm text-moon">{o.sha256}</code>
            <CopyButton value={o.sha256} />
          </div>
        ) : (
          <p className="mt-3 text-lamp">{copy.proof.unavailable}</p>
        )}
        <p className="mt-2 text-xs text-shade">{o.bytes.toLocaleString("en-US")} bytes</p>
        <div className="eyebrow mt-6">{copy.offline.check}</div>
        <pre className="mt-3 overflow-x-auto rounded-xl border border-seam bg-ink/70 p-4 font-mono text-[0.8rem] leading-relaxed">
          <code>{`# macOS / Linux
shasum -a 256 verify-offline.html

# Windows (PowerShell)
Get-FileHash verify-offline.html -Algorithm SHA256`}</code>
        </pre>
      </section>
    </div>
  );
}
