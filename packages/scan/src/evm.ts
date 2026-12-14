/**
 * EVM address facts for /scan and the watcher: transaction count (nonce), bytecode and balance
 * per chain. Same reads the web scanner does; no score, only facts.
 */
import type { Address, PublicClient } from "viem";

export interface EvmChainFacts {
  chain: string;
  nonce: number;
  /** Bytecode at the address ("0x" for none). */
  code: string;
  balanceWei: bigint;
}

export interface EvmChainReader {
  name: string;
  client: Pick<PublicClient, "getTransactionCount" | "getCode" | "getBalance">;
}

/** Reads every chain; chains that fail are left out. Throws only when all fail. */
export async function readEvmFacts(address: Address, chains: EvmChainReader[]): Promise<EvmChainFacts[]> {
  const settled = await Promise.allSettled(
    chains.map(async ({ name, client }) => {
      const [nonce, code, balanceWei] = await Promise.all([
        client.getTransactionCount({ address }),
        client.getCode({ address }),
        client.getBalance({ address }),
      ]);
      return { chain: name, nonce, code: code ?? "0x", balanceWei } satisfies EvmChainFacts;
    }),
  );
  const ok = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  if (!ok.length) throw new Error("no EVM chain could be read");
  return ok;
}
