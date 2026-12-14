"use client";

import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPublicClient, hexToBytes, http, keccak256, type Address, type Hex, type PublicClient } from "viem";
import { verifierRouterAbi, qcloakVaultAbi, wotsVerifierAbi } from "@qcloak/abi";
import { activeChain, contractList, copy, deployments, explorerAddress, isDeployed, PUBLIC_RPC, securityRpcs } from "@qcloak/config";
import { verify as localVerify } from "@qcloak/wots";
import vectorsFile from "@/generated/proof-vectors.json";
import buildHashes from "@/generated/build-hashes.json";
import { Button } from "@/components/ui/Button";
import { Field, inputCls, Panel, Skeleton } from "@/components/ui/Field";
import { getEngine } from "@/lib/audio";
import { cn } from "@/lib/cn";

const P = copy.proof;

type Vector = { no: number; corruption: string; expected: boolean; digest: Hex; root: Hex; leaf: number; sig: Hex };
const vectors = (vectorsFile as { vectors: Vector[] }).vectors;

type BuildHash = { name: string; address?: string | null; codeHash: Hex; immutables?: { start: number; length: number }[] };
const hashFile = buildHashes as { chainId: number | null; contracts: BuildHash[] };
const published: BuildHash[] = hashFile.chainId === activeChain.id ? hashFile.contracts : [];

type Row = { status: "pending" | "match" | "mismatch" | "unavailable"; got?: boolean };

async function pool<T>(items: T[], n: number, fn: (t: T, i: number) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const k = i++;
        await fn(items[k], k);
      }
    }),
  );
}

function maskedHash(code: Hex, ranges: { start: number; length: number }[] = []): Hex {
  if (!ranges.length) return keccak256(code);
  const bytes = hexToBytes(code);
  for (const r of ranges) bytes.fill(0, r.start, r.start + r.length);
  return keccak256(bytes);
}

export function ProofApp() {
  const rpcOptions = useMemo(() => {
    const [a, b] = securityRpcs();
    const list: { label: string; url: string }[] = [{ label: "Public RPC", url: activeChain.id === 4663 ? PUBLIC_RPC.mainnet : PUBLIC_RPC.testnet }];
    if (a !== list[0].url) list.push({ label: "Primary RPC", url: a });
    if (b !== list[0].url && b !== a) list.push({ label: "Secondary RPC", url: b });
    return list;
  }, []);
  const [rpc, setRpc] = useState<string>(rpcOptions[0].url);
  const [custom, setCustom] = useState("");
  const [block, setBlock] = useState<bigint | null>(null);
  const [reads, setReads] = useState<Record<string, string | null> | null>(null);
  const [rows, setRows] = useState<Row[]>(() => vectors.map(() => ({ status: "pending" })));
  const [gas, setGas] = useState<bigint | null | "unavailable">(null);
  const [codes, setCodes] = useState<Record<string, { hash: Hex; match: boolean | null } | "unavailable">>({});
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const runId = useRef(0);

  // Local library check: runs entirely in this tab, no network.
  const local = useMemo(() => vectors.map((v) => localVerify(v.digest, v.root, v.leaf, v.sig)), []);

  const run = useCallback(async () => {
    if (!isDeployed) return;
    const id = ++runId.current;
    setRunning(true);
    setErr(null);
    setRows(vectors.map(() => ({ status: "pending" })));
    setGas(null);
    setReads(null);
    setCodes({});
    try {
      const client = createPublicClient({ chain: activeChain, transport: http(rpc, { retryCount: 0, timeout: 20_000 }) }) as PublicClient;
      const blockNumber = await client.getBlockNumber();
      if (id !== runId.current) return;
      setBlock(blockNumber);
      const safe = async <T,>(p: Promise<T>) => {
        try {
          return await p;
        } catch {
          return null;
        }
      };
      const r = deployments.router;
      const [admin, s1, s2, vv] = await Promise.all([
        r ? safe(client.readContract({ address: r, abi: verifierRouterAbi, functionName: "admin", blockNumber })) : null,
        r ? safe(client.readContract({ address: r, abi: verifierRouterAbi, functionName: "verifiers", args: [1], blockNumber })) : null,
        r ? safe(client.readContract({ address: r, abi: verifierRouterAbi, functionName: "verifiers", args: [2], blockNumber })) : null,
        safe(client.readContract({ address: deployments.vault!, abi: qcloakVaultAbi, functionName: "verifier", blockNumber })),
      ]);
      setReads({ admin: admin as string | null, s1: s1 as string | null, s2: s2 as string | null, vv: vv as string | null });

      const verifier = deployments.wotsVerifier as Address;
      let matched = 0;
      await pool(vectors, 2, async (v, i) => {
        if (id !== runId.current) return;
        try {
          const got = (await client.readContract({
            address: verifier,
            abi: wotsVerifierAbi,
            functionName: "verify",
            args: [v.digest, v.root, v.leaf, v.sig],
            blockNumber,
          })) as boolean;
          const ok = got === v.expected;
          if (ok) matched++;
          setRows((rs) => rs.map((x, k) => (k === i ? { status: ok ? "match" : "mismatch", got } : x)));
          getEngine().play("tick");
        } catch {
          setRows((rs) => rs.map((x, k) => (k === i ? { status: "unavailable" } : x)));
        }
      });
      if (matched === vectors.length) getEngine().play("verified");

      const v0 = vectors[0];
      try {
        const g = await client.estimateContractGas({
          address: verifier,
          abi: wotsVerifierAbi,
          functionName: "verify",
          args: [v0.digest, v0.root, v0.leaf, v0.sig],
          account: "0x0000000000000000000000000000000000000001",
          blockNumber,
        } as never);
        setGas(g);
      } catch {
        setGas("unavailable");
      }

      const out: typeof codes = {};
      for (const c of contractList) {
        const addr = deployments[c.key];
        if (!addr) continue;
        try {
          const code = await client.getCode({ address: addr, blockNumber });
          const pub = published.find((p) => p.name === c.name);
          const hash = maskedHash((code ?? "0x") as Hex, pub?.immutables);
          out[c.name] = { hash, match: pub ? pub.codeHash.toLowerCase() === hash.toLowerCase() : null };
        } catch {
          out[c.name] = "unavailable";
        }
      }
      setCodes(out);
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : String(e));
    } finally {
      if (id === runId.current) setRunning(false);
    }
  }, [rpc]);

  useEffect(() => {
    void run();
  }, [run]);

  const matchCount = rows.filter((r) => r.status === "match").length;
  const localMatch = local.filter((g, i) => g === vectors[i].expected).length;

  return (
    <div className="space-y-6">
      <Panel>
        <ul className="space-y-2">
          {P.worth.map((w) => (
            <li key={w} className="flex gap-2.5 text-mist/80">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-moon" aria-hidden />
              {w}
            </li>
          ))}
        </ul>
      </Panel>

      {!isDeployed && <Panel tone="warn">{P.notDeployed}</Panel>}

      {isDeployed && (
        <div className="card flex flex-wrap items-end gap-4 p-5">
          <Field label={P.rpc} className="min-w-[200px] flex-1">
            <select className={inputCls} value={rpcOptions.some((o) => o.url === rpc) ? rpc : "custom"} onChange={(e) => e.target.value !== "custom" && setRpc(e.target.value)}>
              {rpcOptions.map((o) => (
                <option key={o.url} value={o.url}>
                  {o.label} ({new URL(o.url).host})
                </option>
              ))}
              <option value="custom">{P.rpcCustom}</option>
            </select>
          </Field>
          <form
            className="flex min-w-[240px] flex-1 items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              try {
                new URL(custom);
                setRpc(custom.trim());
              } catch {
                setErr("That is not a valid URL.");
              }
            }}
          >
            <Field label={P.rpcCustom} className="flex-1">
              <input className={inputCls} placeholder="https://…" value={custom} onChange={(e) => setCustom(e.target.value)} />
            </Field>
            <Button type="submit" variant="ghost" disabled={!custom}>
              Use
            </Button>
          </form>
          <Button onClick={() => void run()} disabled={running}>
            {P.run}
          </Button>
          <div className="w-full text-sm text-shade">
            {P.block}: <span className="tnum font-mono text-mist">{block?.toString() ?? "…"}</span>
            {err && <span className="ml-3 text-ember">{err}</span>}
          </div>
        </div>
      )}

      {isDeployed && (
        <section className="card p-5 sm:p-7" aria-labelledby="reads">
          <h2 id="reads" className="text-2xl font-normal">
            {P.reads}
          </h2>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              [P.routerAdmin, reads?.admin],
              [P.scheme1, reads?.s1],
              [P.scheme2, reads?.s2],
              [P.vaultVerifier, reads?.vv],
            ].map(([k, v]) => (
              <div key={k as string} className="rounded-xl border border-seam p-3">
                <dt className="eyebrow">{k}</dt>
                <dd className="mt-1 break-all font-mono text-sm">{reads ? (v ? <a className="link" href={explorerAddress(v as string)} target="_blank" rel="noreferrer noopener">{v as string}</a> : P.unavailable) : <Skeleton className="h-5 w-full" />}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="card overflow-hidden" aria-labelledby="vectors">
        <div className="flex flex-wrap items-baseline justify-between gap-3 p-5 sm:p-7">
          <h2 id="vectors" className="text-2xl font-normal">
            {P.vectors}
          </h2>
          <div className="flex flex-wrap gap-4 font-mono text-sm">
            {isDeployed && (
              <span>
                chain <span className={cn("tnum", matchCount === 28 ? "text-moon" : "text-mist")}>{matchCount}</span> of 28 {P.match}
              </span>
            )}
            <span>
              local library <span className={cn("tnum", localMatch === 28 ? "text-moon" : "text-ember")}>{localMatch}</span> of 28 {P.match}
            </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-y border-seam bg-ink/40 text-xs uppercase tracking-wider text-shade">
              <tr>
                <th className="px-5 py-3 font-medium">#</th>
                <th className="px-3 py-3 font-medium">Corruption</th>
                <th className="px-3 py-3 font-medium">Leaf</th>
                <th className="px-3 py-3 font-medium">{P.expected}</th>
                <th className="px-3 py-3 font-medium">This browser</th>
                {isDeployed && <th className="px-3 py-3 font-medium">On chain</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-seam">
              {vectors.map((v, i) => {
                const r = rows[i];
                return (
                  <tr key={v.no} className="hover:bg-weave-2/40">
                    <td className="tnum px-5 py-2.5 font-mono text-shade">{v.no}</td>
                    <td className="px-3 py-2.5">{v.corruption}</td>
                    <td className="tnum px-3 py-2.5 font-mono">{v.leaf}</td>
                    <td className="px-3 py-2.5 font-mono">{String(v.expected)}</td>
                    <td className={cn("px-3 py-2.5 font-mono", local[i] === v.expected ? "text-moon" : "text-ember")}>{String(local[i])}</td>
                    {isDeployed && (
                      <td className="px-3 py-2.5 font-mono">
                        {r.status === "pending" ? (
                          <Skeleton className="h-4 w-16" />
                        ) : r.status === "unavailable" ? (
                          <span className="text-lamp">{P.unavailable}</span>
                        ) : (
                          <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className={r.status === "match" ? "text-moon" : "text-ember"}>
                            {String(r.got)} {r.status === "match" ? "✓" : "✗"}
                          </motion.span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section id="gas" className="card scroll-mt-24 p-5 sm:p-7" aria-labelledby="gas-title">
        <h2 id="gas-title" className="text-2xl font-normal">
          {P.gas}
        </h2>
        <p className="mt-3 text-mist/75">
          {!isDeployed ? (
            "Gas is only shown once it can be measured against a live deployment. No figure is published before then."
          ) : gas === null ? (
            <Skeleton className="h-6 w-40" />
          ) : gas === "unavailable" ? (
            <span className="text-lamp">{P.unavailable}</span>
          ) : (
            <>
              <span className="tnum font-mono text-2xl text-mist">{gas.toLocaleString("en-US")}</span> gas · {P.estimate} at block{" "}
              <span className="tnum font-mono">{block?.toString()}</span>
            </>
          )}
        </p>
      </section>

      <section className="card p-5 sm:p-7" aria-labelledby="code">
        <h2 id="code" className="text-2xl font-normal">
          {P.code}
        </h2>
        {!isDeployed ? (
          <p className="mt-3 text-mist/70">{copy.contracts.notDeployed}</p>
        ) : (
          <ul className="mt-4 divide-y divide-seam">
            {contractList.map((c) => {
              const r = codes[c.name];
              return (
                <li key={c.name} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <span className="font-semibold">{c.name}</span>
                  {r === undefined ? (
                    <Skeleton className="ml-auto h-4 w-40" />
                  ) : r === "unavailable" ? (
                    <span className="ml-auto text-lamp">{P.unavailable}</span>
                  ) : (
                    <>
                      <span className="truncate font-mono text-xs text-shade">{r.hash}</span>
                      <span className={cn("ml-auto font-mono text-xs", r.match === null ? "text-shade" : r.match ? "text-moon" : "text-ember")}>
                        {r.match === null ? "no published hash" : r.match ? "match ✓" : "mismatch ✗"}
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
