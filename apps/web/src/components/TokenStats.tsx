"use client";

import { useEffect, useState } from "react";
import { erc20Abi, type Address } from "viem";
import { copy, explorerAddress } from "@qcloak/config";
import { securityClients } from "@/lib/vault/chain";
import { fmt } from "@/components/vault/tx";
import { Skeleton } from "@/components/ui/Field";

const DEAD: Address = "0x000000000000000000000000000000000000dEaD";

export function TokenStats({ address }: { address: Address }) {
  const [d, setD] = useState<{ supply: bigint; dead: bigint; decimals: number } | null | "err">(null);
  useEffect(() => {
    const c = securityClients()[0];
    Promise.all([
      c.readContract({ address, abi: erc20Abi, functionName: "totalSupply" }),
      c.readContract({ address, abi: erc20Abi, functionName: "balanceOf", args: [DEAD] }),
      c.readContract({ address, abi: erc20Abi, functionName: "decimals" }),
    ])
      .then(([supply, dead, decimals]) => setD({ supply, dead, decimals: Number(decimals) }))
      .catch(() => setD("err"));
  }, [address]);
  return (
    <dl className="mt-8 grid gap-4 sm:grid-cols-2">
      <div className="card p-5 sm:col-span-2">
        <dt className="eyebrow">{copy.token.address}</dt>
        <dd className="mt-2 break-all font-mono text-sm">
          <a className="link" href={explorerAddress(address)} target="_blank" rel="noreferrer noopener">
            {address}
          </a>
        </dd>
      </div>
      <div className="card p-5">
        <dt className="eyebrow">{copy.token.supply}</dt>
        <dd className="tnum mt-2 font-mono text-2xl">{d === null ? <Skeleton className="h-7 w-32" /> : d === "err" ? copy.proof.unavailable : fmt(d.supply, d.decimals, 2)}</dd>
      </div>
      <div className="card p-5">
        <dt className="eyebrow">{copy.token.burned} (sent to 0x…dEaD)</dt>
        <dd className="tnum mt-2 font-mono text-2xl">{d === null ? <Skeleton className="h-7 w-32" /> : d === "err" ? copy.proof.unavailable : fmt(d.dead, d.decimals, 2)}</dd>
      </div>
    </dl>
  );
}
