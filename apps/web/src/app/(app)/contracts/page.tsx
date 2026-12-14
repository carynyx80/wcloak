import { activeChain, brand, contractList, copy, deployments, explorerAddress, isDeployed, robinhoodTestnet, sourceLink } from "@qcloak/config";
import buildHashes from "@/generated/build-hashes.json";
import deploymentRecords from "@/generated/deployments.json";
import { pageMeta } from "@/lib/meta";
import { PageTitle, Panel } from "@/components/ui/Field";
import { CopyButton } from "@/components/ui/CopyButton";
import { UnauditedBadge } from "@/components/shell/controls";
import { LiveStatus } from "@/components/contracts/LiveStatus";

export const metadata = pageMeta({ title: copy.contracts.title, description: copy.contracts.description, path: "/contracts" });

type Rec = { contracts?: Record<string, { address?: string }>; [k: string]: unknown };
const hashFile = buildHashes as { chainId: number | null; contracts: { name: string; codeHash: string }[] };
const published = hashFile.chainId === activeChain.id ? hashFile.contracts : [];

export default function ContractsPage() {
  const testnet = (deploymentRecords as Record<string, Rec>)[String(robinhoodTestnet.id)];
  return (
    <>
      <PageTitle title={copy.contracts.title} description={copy.contracts.description}>
        <UnauditedBadge />
      </PageTitle>

      <section className="card overflow-hidden" aria-labelledby="addr">
        <div className="flex flex-wrap items-baseline justify-between gap-2 p-5 sm:p-7">
          <h2 id="addr" className="text-2xl font-normal">
            {activeChain.name} <span className="font-mono text-base text-shade">· {activeChain.id}</span>
          </h2>
        </div>
        {!isDeployed && (
          <Panel tone="warn" className="mx-5 mb-5 sm:mx-7">
            {copy.contracts.notDeployed}
          </Panel>
        )}
        <ul className="divide-y divide-seam border-t border-seam">
          {contractList.map((c) => {
            const addr = deployments[c.key];
            const hash = published.find((p) => p.name === c.name)?.codeHash;
            return (
              <li key={c.key} className="grid gap-2 px-5 py-4 sm:grid-cols-[220px_1fr] sm:px-7">
                <div>
                  <div className="font-semibold">{c.name}</div>
                  <a className="link text-xs" href={sourceLink(`packages/contracts/src/${c.file}`)} target="_blank" rel="noreferrer noopener">
                    {c.file}
                  </a>
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    {addr ? (
                      <>
                        <a href={explorerAddress(addr)} target="_blank" rel="noreferrer noopener" className="link truncate font-mono text-sm">
                          {addr}
                        </a>
                        <CopyButton value={addr} />
                      </>
                    ) : (
                      <span className="font-mono text-sm text-shade">{copy.common.notSet}</span>
                    )}
                  </div>
                  <div className="truncate font-mono text-xs text-shade">code hash: {hash ?? "not published yet"}</div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {isDeployed && <LiveStatus />}

      <section className="card mt-6 overflow-hidden" aria-labelledby="who">
        <h2 id="who" className="p-5 text-2xl font-normal sm:p-7">
          {copy.contracts.who}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-y border-seam bg-ink/40 text-xs uppercase tracking-wider text-shade">
              <tr>
                {copy.contracts.whoCols.map((c) => (
                  <th key={c} className="px-5 py-3 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-seam">
              {copy.contracts.whoRows.map((r, i) => (
                <tr key={i}>
                  <td className="px-5 py-3 font-semibold">{r[0]}</td>
                  <td className="px-5 py-3">{r[1]}</td>
                  <td className="px-5 py-3 text-moon/90">{r[2]}</td>
                  <td className="px-5 py-3 text-mist/70">{r[3]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card mt-6 p-5 sm:p-7" aria-labelledby="testnet">
        <h2 id="testnet" className="text-2xl font-normal">
          {copy.contracts.testnet} <span className="font-mono text-base text-shade">· {robinhoodTestnet.id}</span>
        </h2>
        {testnet?.contracts ? (
          <ul className="mt-4 space-y-2">
            {Object.entries(testnet.contracts).map(([name, v]) => (
              <li key={name} className="flex flex-wrap gap-3 text-sm">
                <span className="w-48 font-semibold">{name}</span>
                {v.address && (
                  <a className="link font-mono" href={explorerAddress(v.address, robinhoodTestnet.id)} target="_blank" rel="noreferrer noopener">
                    {v.address}
                  </a>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-mist/70">{copy.contracts.notDeployed}</p>
        )}
      </section>
      <p className="mt-6 text-sm text-shade">
        {brand.name} · <a className="link" href={brand.links.github} target="_blank" rel="noreferrer noopener">{brand.links.github.replace("https://", "")}</a>
      </p>
    </>
  );
}
