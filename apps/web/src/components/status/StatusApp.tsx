"use client";

import { useQuery } from "@tanstack/react-query";
import { formatEther } from "viem";
import { copy, explorerTx, isDeployed } from "@qcloak/config";
import { apiUrl } from "@/env";
import { WatcherLine } from "@/components/alerts/WatcherLine";
import { Panel, Skeleton } from "@/components/ui/Field";
import { cn } from "@/lib/cn";

const S = copy.status;

type Status = {
  chainHead: number | null;
  indexedBlock: number | null;
  lagBlocks: number | null;
  rpc: { name: string; ok: boolean; latencyMs: number }[];
  relay: { address: string; balanceWei: string; ok: boolean; lowFloat: boolean; stale: boolean } | null;
  lastEvents: { name: string; blockNumber: number; txHash: string; logIndex: number }[];
  time: string;
  watcher?: { ok?: boolean; status?: string } | null;
};

function Tile({ label, children, tone }: { label: string; children: React.ReactNode; tone?: "ok" | "warn" | "bad" }) {
  return (
    <div className="card p-5">
      <div className="eyebrow flex items-center gap-2">
        {tone && <span className={cn("size-2 rounded-full", tone === "ok" ? "bg-moon" : tone === "warn" ? "bg-lamp" : "bg-ember")} aria-hidden />}
        {label}
      </div>
      <div className="mt-3 font-display text-3xl font-light">{children}</div>
    </div>
  );
}

export function StatusApp() {
  const q = useQuery({
    queryKey: ["status"],
    enabled: !!apiUrl,
    refetchInterval: 15_000,
    queryFn: async (): Promise<Status> => {
      const r = await fetch(`${apiUrl}/v1/status`);
      if (!r.ok) throw new Error(S.error);
      return r.json();
    },
  });
  if (!apiUrl) return <Panel tone="warn">{S.unconfigured}</Panel>;
  if (q.error) return <Panel tone="danger">{S.error}</Panel>;
  const d = q.data;
  return (
    <div className="space-y-6">
      {!isDeployed && <Panel tone="warn">{S.notDeployed}</Panel>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={S.head}>{d ? <span className="tnum">{d.chainHead?.toLocaleString("en-US") ?? S.unknown}</span> : <Skeleton className="h-8 w-28" />}</Tile>
        <Tile label={S.indexed}>{d ? <span className="tnum">{d.indexedBlock?.toLocaleString("en-US") ?? S.unknown}</span> : <Skeleton className="h-8 w-28" />}</Tile>
        <Tile label={S.lag} tone={d?.lagBlocks == null ? undefined : d.lagBlocks < 20 ? "ok" : d.lagBlocks < 200 ? "warn" : "bad"}>
          {d ? (
            <span className="tnum">
              {d.lagBlocks == null ? S.unknown : <>{d.lagBlocks.toLocaleString("en-US")} <span className="text-base text-shade">{S.blocks}</span></>}
            </span>
          ) : (
            <Skeleton className="h-8 w-20" />
          )}
        </Tile>
        <Tile label={S.relay} tone={d?.relay ? (d.relay.ok && !d.relay.lowFloat ? "ok" : "warn") : undefined}>
          {d ? d.relay ? <span className="tnum">{Number(formatEther(BigInt(d.relay.balanceWei))).toFixed(4)} ETH</span> : S.unknown : <Skeleton className="h-8 w-24" />}
        </Tile>
      </div>
      <WatcherLine fromStatus={d ? (d.watcher ? d.watcher.ok === true || d.watcher.status === "ok" : null) : undefined} />
      <section className="card p-5 sm:p-7" aria-labelledby="rpc">
        <h2 id="rpc" className="text-2xl font-normal">
          {S.rpc}
        </h2>
        <ul className="mt-4 divide-y divide-seam">
          {!d && <Skeleton className="h-10 w-full" />}
          {d?.rpc.map((r) => (
            <li key={r.name} className="flex items-center gap-3 py-3 text-sm">
              <span className={cn("size-2 rounded-full", r.ok ? "bg-moon" : "bg-ember")} aria-hidden />
              <span className="font-semibold">{r.name}</span>
              <span className={cn("ml-auto font-mono", r.ok ? "text-mist" : "text-ember")}>{r.ok ? `${S.ok} · ${r.latencyMs} ms` : S.down}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="card p-5 sm:p-7" aria-labelledby="events">
        <h2 id="events" className="text-2xl font-normal">
          {S.events}
        </h2>
        {d && d.lastEvents.length === 0 && <p className="mt-3 text-mist/70">{copy.vault.activity.empty}</p>}
        <ul className="mt-4 divide-y divide-seam">
          {d?.lastEvents.map((e) => (
            <li key={`${e.txHash}:${e.logIndex}`} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <span className="font-semibold">{e.name}</span>
              <span className="tnum font-mono text-xs text-shade">#{e.blockNumber.toLocaleString("en-US")}</span>
              <a className="link ml-auto font-mono text-xs" href={explorerTx(e.txHash)} target="_blank" rel="noreferrer noopener">
                {e.txHash.slice(0, 14)}…
              </a>
            </li>
          ))}
        </ul>
      </section>
      {d && <p className="text-xs text-shade">Updated {new Date(d.time).toLocaleTimeString()}</p>}
    </div>
  );
}
