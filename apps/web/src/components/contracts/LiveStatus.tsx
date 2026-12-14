"use client";

import { useQuery } from "@tanstack/react-query";
import { qcloakVaultAbi, verifierRouterAbi } from "@qcloak/abi";
import { copy, deployments } from "@qcloak/config";
import { securityClients } from "@/lib/vault/chain";
import { Skeleton } from "@/components/ui/Field";

export function LiveStatus() {
  const q = useQuery({
    queryKey: ["contracts-live"],
    queryFn: async () => {
      const c = securityClients()[0];
      const blockNumber = await c.getBlockNumber();
      const vault = deployments.vault!;
      const router = deployments.router;
      const [verifier, owner, admin, pendingAdmin, s1, s2] = await Promise.all([
        c.readContract({ address: vault, abi: qcloakVaultAbi, functionName: "verifier", blockNumber }),
        c.readContract({ address: vault, abi: qcloakVaultAbi, functionName: "owner", blockNumber }),
        router ? c.readContract({ address: router, abi: verifierRouterAbi, functionName: "admin", blockNumber }) : null,
        router ? c.readContract({ address: router, abi: verifierRouterAbi, functionName: "pendingAdmin", blockNumber }) : null,
        router ? c.readContract({ address: router, abi: verifierRouterAbi, functionName: "verifiers", args: [1], blockNumber }) : null,
        router ? c.readContract({ address: router, abi: verifierRouterAbi, functionName: "verifiers", args: [2], blockNumber }) : null,
      ]);
      return { blockNumber, verifier, owner, admin, pendingAdmin, s1, s2 };
    },
  });
  const rows: [string, unknown][] = q.data
    ? [
        ["Vault verifier (immutable)", q.data.verifier],
        ["Vault owner (sweep surplus only)", q.data.owner],
        ["Router admin", q.data.admin],
        ["Router pending admin", q.data.pendingAdmin],
        ["Router scheme 1", q.data.s1],
        ["Router scheme 2", q.data.s2],
      ]
    : [];
  return (
    <section className="card mt-6 p-5 sm:p-7" aria-labelledby="live">
      <h2 id="live" className="text-2xl font-normal">
        {copy.contracts.live} {q.data && <span className="font-mono text-sm text-shade">· block {q.data.blockNumber.toString()}</span>}
      </h2>
      {q.isLoading && <Skeleton className="mt-4 h-24 w-full" />}
      {q.error && <p className="mt-3 text-lamp">{copy.proof.unavailable}</p>}
      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="rounded-xl border border-seam p-3">
            <dt className="eyebrow">{k}</dt>
            <dd className="mt-1 break-all font-mono text-sm">{v ? String(v) : copy.common.notSet}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
