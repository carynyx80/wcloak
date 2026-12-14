"use client";

import { BaseError, ContractFunctionRevertedError, formatUnits, getAddress, parseUnits, type Address, type Hash, type WalletClient } from "viem";
import { qcloakVaultAbi } from "@qcloak/abi";
import { activeChain } from "@qcloak/config";
import { securityClients } from "@/lib/vault/chain";

export type VaultFn =
  | "setRoot"
  | "deposit"
  | "depositNative"
  | "withdraw"
  | "rotateRoot"
  | "requestExit"
  | "cancelExit"
  | "executeExit"
  | "claimClosed";

/** Simulate against the chain, then send from the connected wallet. */
export async function sendVault(
  wallet: WalletClient,
  vault: Address,
  fn: VaultFn,
  args: readonly unknown[],
  value?: bigint,
): Promise<Hash> {
  const [client] = securityClients();
  const account = wallet.account!;
  const { request } = await client.simulateContract({
    address: vault,
    abi: qcloakVaultAbi,
    functionName: fn,
    args: args as never,
    account,
    value,
    chain: activeChain,
  } as never);
  return wallet.writeContract(request as never);
}

export async function waitIncluded(hash: Hash) {
  const [client] = securityClients();
  const r = await client.waitForTransactionReceipt({ hash, confirmations: 1, timeout: 180_000 });
  if (r.status !== "success") throw new Error("The transaction was included but reverted.");
  return r;
}

/** Human-readable reason from a viem error, including the vault's custom errors. */
export function errorText(e: unknown): string {
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      if (name) return `The vault refused: ${name}${revert.data?.args?.length ? `(${revert.data.args.map(String).join(", ")})` : ""}.`;
      return revert.shortMessage;
    }
    if (/User rejected|denied/i.test(e.message)) return "You declined the request in your wallet.";
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}

export function fmt(v: bigint, decimals: number, max = 6): string {
  const s = formatUnits(v, decimals);
  const [i, f = ""] = s.split(".");
  const intPart = Number(i).toLocaleString("en-US");
  const frac = f.slice(0, max).replace(/0+$/, "");
  return frac ? `${intPart}.${frac}` : intPart;
}

export function parseAmount(s: string, decimals: number): bigint | null {
  const t = s.trim().replace(/,/g, "");
  if (!/^\d*(\.\d*)?$/.test(t) || t === "" || t === ".") return null;
  const [, f = ""] = t.split(".");
  if (f.length > decimals) return null;
  try {
    return parseUnits(t, decimals);
  } catch {
    return null;
  }
}

/** 0x1234 abcd … in groups of four for reading aloud / comparing. */
export function groups(addr: string): string[] {
  const a = getAddress(addr);
  return ["0x", ...(a.slice(2).match(/.{1,4}/g) ?? [])];
}

export function downloadJson(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
