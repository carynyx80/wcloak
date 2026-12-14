"use client";

import { useQuery } from "@tanstack/react-query";
import { BaseError, ContractFunctionRevertedError, type Address } from "viem";
import { useSignMessage } from "wagmi";
import { copy, deployments, PRODUCT_IDS, type ProductId } from "@qcloak/config";
import { apiUrl } from "@/env";
import { ApiError, getEntitlements, getTokenInfo, getWatch, type Entitlements, type Signed } from "@/lib/token/api";
import { readPaidUntil } from "@/lib/token/chain";
import { alertMessage, type AlertAction, type ChannelKind } from "@/lib/token/message";
import { nowSeconds } from "@/lib/token/units";

const A = copy.alerts;

export type AccountStatus = {
  /** End of paid time per product, from chain (authoritative) with the API as fallback. */
  paidUntil: Record<ProductId, bigint | null>;
  scanSlots: number;
  api: Entitlements | null;
  apiError: ApiError | null;
};

/** Entitlements: chain paidUntil first, /v1/entitlements for slot counts and as a fallback. */
export function useAccountStatus(account: Address | undefined) {
  return useQuery({
    queryKey: ["alerts-status", account],
    enabled: !!account && !!deployments.credits,
    refetchInterval: 60_000,
    queryFn: async (): Promise<AccountStatus> => {
      const now = nowSeconds();
      const [chain, api] = await Promise.all([
        readPaidUntil(account!).catch(() => null),
        apiUrl ? getEntitlements(account!, now).catch((e: unknown) => (e instanceof ApiError ? e : new ApiError("network", 0))) : Promise.resolve(null),
      ]);
      const ent = api instanceof ApiError ? null : api;
      if (!chain && !ent) throw new Error(copy.proof.unavailable);
      const pick = (p: ProductId): bigint | null => {
        if (chain) return chain[p] > 0n ? chain[p] : null;
        if (!ent) return null;
        if (p === 1) return ent.exitWatch.paidUntil;
        if (p === 2) return ent.relayPriority.paidUntil;
        return ent.scanSlots.paidUntil.reduce<bigint | null>((m, t) => (m === null || t > m ? t : m), null);
      };
      const paidUntil = Object.fromEntries(PRODUCT_IDS.map((p) => [p, pick(p)])) as Record<ProductId, bigint | null>;
      const slotsFromChain = paidUntil[3] !== null && now < paidUntil[3]! ? 1 : 0;
      // One slot per account: more units extend the time, they never add slots.
      const scanSlots = Math.min(1, ent ? Math.max(ent.scanSlots.count, slotsFromChain) : slotsFromChain);
      return { paidUntil, scanSlots, api: ent, apiError: api instanceof ApiError ? api : null };
    },
  });
}

export function useTokenInfo() {
  return useQuery({
    queryKey: ["token-info"],
    enabled: !!apiUrl,
    staleTime: 30_000,
    retry: 0,
    queryFn: getTokenInfo,
  });
}

export function useWatch(account: Address | undefined) {
  return useQuery({
    queryKey: ["watch", account],
    enabled: !!account && !!apiUrl,
    retry: 0,
    queryFn: () => getWatch(account!),
  });
}

/** Build a fresh message and have the connected wallet sign it (EIP-191 personal_sign). */
export function useSignAlert(account: Address | undefined) {
  const { signMessageAsync } = useSignMessage();
  return async (action: AlertAction, kind: ChannelKind, target: string): Promise<Signed> => {
    if (!account) throw new Error(copy.shell.connect);
    const message = alertMessage(action, account, kind, target);
    const signature = await signMessageAsync({ message, account });
    return { message, signature };
  };
}

/** Readable reason for API, wallet and contract errors. */
export function alertsErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.notConfigured) return A.errors.notConfigured;
    if (e.status === 0) return A.errors.network;
    const known = e.code ? (A.errors.codes as Record<string, string>)[e.code] : undefined;
    if (known) return known;
    return `${A.errors.refused} (${e.message})`;
  }
  if (e instanceof BaseError) {
    if (/User rejected|denied/i.test(e.message)) return "You declined the request in your wallet.";
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      return name ? `The credits contract refused: ${name}.` : revert.shortMessage;
    }
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}
