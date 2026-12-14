"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { erc20Abi, type Address, type Hex } from "viem";
import { useAccount, useWalletClient } from "wagmi";
import { qcloakVaultAbi } from "@qcloak/abi";
import { activeChain, deployments, tokensFor, type TokenEntry } from "@qcloak/config";
import { createSigner, IndexedDBLedger, type Signer } from "@qcloak/wots";
import { bitmapCount, bitmapUsed, hasRoot, readSecurity, securityClients, usedLeaves, type SecurityRead } from "@/lib/vault/chain";
import { keyId, keystore, outbox, type KeyRecord, type OutboxEntry, type Unlocked } from "@/lib/vault/keystore";

export type Holding = TokenEntry & { vault: bigint; wallet: bigint; decimalsLive: number };

type Ctx = {
  vault: Address;
  account: Address;
  sec: SecurityRead | undefined;
  secError: unknown;
  secLoading: boolean;
  refresh: () => Promise<void>;
  record: KeyRecord | null | undefined;
  setRecord: (r: KeyRecord | null) => void;
  unlocked: Unlocked | null;
  setUnlocked: (u: Unlocked | null) => void;
  signer: Signer | null;
  holdings: Holding[] | undefined;
  used: (leaf: number) => boolean;
  usedCount: number;
  ledgerRetired: Set<number>;
  ledgerSigned: Set<number>;
  reloadLedger: () => Promise<void>;
  outboxEntries: OutboxEntry[];
  reloadOutbox: () => Promise<void>;
  signingBlocked: boolean;
};

const VaultCtx = createContext<Ctx | null>(null);

export function useVault(): Ctx {
  const v = useContext(VaultCtx);
  if (!v) throw new Error("useVault outside provider");
  return v;
}

export function useWallet() {
  const { data } = useWalletClient();
  return data;
}

export function VaultProvider({ children }: { children: React.ReactNode }) {
  const vault = deployments.vault as Address;
  const { address } = useAccount();
  const account = address as Address;
  const qc = useQueryClient();

  const secQ = useQuery({
    queryKey: ["sec", vault, account],
    queryFn: () => readSecurity(vault, account),
    enabled: !!account,
    refetchInterval: 15_000,
  });

  const [record, setRecordState] = useState<KeyRecord | null | undefined>(undefined);
  const [unlocked, setUnlocked] = useState<Unlocked | null>(null);
  useEffect(() => {
    setUnlocked(null);
    setRecordState(undefined);
    if (!account) return;
    keystore
      .get(keyId(activeChain.id, vault, account))
      .then((r) => setRecordState(r ?? null))
      .catch(() => setRecordState(null));
  }, [account, vault]);

  const setRecord = useCallback(
    (r: KeyRecord | null) => {
      setRecordState(r);
      if (!r && account) void keystore.remove(keyId(activeChain.id, vault, account));
    },
    [account, vault],
  );

  const signer = useMemo(() => {
    if (!unlocked) return null;
    return createSigner({ tree: unlocked.tree, skSeed: unlocked.seeds.skSeed, ledger: new IndexedDBLedger() });
  }, [unlocked]);

  const [ledgerRetired, setRetired] = useState<Set<number>>(new Set());
  const [ledgerSigned, setSigned] = useState<Set<number>>(new Set());
  const reloadLedger = useCallback(async () => {
    if (!signer) return;
    const entries = await signer.entries();
    setRetired(new Set(entries.filter((e) => e.digest === null).map((e) => e.leaf)));
    setSigned(new Set(entries.filter((e) => e.digest !== null).map((e) => e.leaf)));
  }, [signer]);
  useEffect(() => {
    void reloadLedger();
  }, [reloadLedger]);

  const [outboxEntries, setOutbox] = useState<OutboxEntry[]>([]);
  const reloadOutbox = useCallback(async () => {
    try {
      setOutbox(await outbox.all());
    } catch {
      setOutbox([]);
    }
  }, []);
  useEffect(() => {
    void reloadOutbox();
  }, [reloadOutbox]);

  const bitmap = secQ.data?.state.bitmap;
  const used = useCallback((leaf: number) => (bitmap ? bitmapUsed(bitmap, leaf) : false), [bitmap]);
  const usedCount = bitmap ? bitmapCount(bitmap) : 0;

  const holdingsQ = useQuery({
    queryKey: ["holdings", vault, account, secQ.data?.state.block?.toString()],
    enabled: !!account && !!secQ.data,
    queryFn: async () => {
      const [client] = securityClients();
      const list = tokensFor(activeChain.id);
      return Promise.all(
        list.map(async (t): Promise<Holding> => {
          const inVault = (await client.readContract({ address: vault, abi: qcloakVaultAbi, functionName: "balanceOf", args: [account, t.address] })) as bigint;
          if (t.kind === "native") {
            const wallet = await client.getBalance({ address: account });
            return { ...t, vault: inVault, wallet, decimalsLive: 18 };
          }
          const [wallet, dec] = await Promise.all([
            client.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
            client.readContract({ address: t.address, abi: erc20Abi, functionName: "decimals" }),
          ]);
          return { ...t, vault: inVault, wallet, decimalsLive: Number(dec) };
        }),
      );
    },
  });

  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ["sec", vault, account] });
    await qc.invalidateQueries({ queryKey: ["holdings"] });
    await qc.invalidateQueries({ queryKey: ["activity"] });
  }, [qc, vault, account]);

  const sec = secQ.data;
  const signingBlocked = !sec || !sec.agree;

  const value: Ctx = {
    vault,
    account,
    sec,
    secError: secQ.error,
    secLoading: secQ.isLoading,
    refresh,
    record,
    setRecord,
    unlocked,
    setUnlocked,
    signer,
    holdings: holdingsQ.data,
    used,
    usedCount,
    ledgerRetired,
    ledgerSigned,
    reloadLedger,
    outboxEntries,
    reloadOutbox,
    signingBlocked,
  };
  return <VaultCtx.Provider value={value}>{children}</VaultCtx.Provider>;
}

export { hasRoot, usedLeaves };
export type { Hex };
