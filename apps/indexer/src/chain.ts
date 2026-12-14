import { qcloakCreditsAbi, qcloakKeysAbi, qcloakTipJarAbi, qcloakVaultAbi, verifierRouterAbi } from "@qcloak/abi";
import { createPublicClient, decodeEventLog, fallback, http, type Abi, type Address, type PublicClient } from "viem";
import type { ChainSource, ContractSource, IndexedEvent } from "./core/types.js";

export interface Contracts {
  vault?: Address;
  router?: Address;
  keys?: Address;
  credits?: Address;
  tipjar?: Address;
}

export function makeClient(urls: string[]): PublicClient {
  const transports = urls.map((u) => http(u, { batch: { batchSize: 50 }, retryCount: 1, timeout: 20_000 }));
  return createPublicClient({ transport: transports.length === 1 ? transports[0]! : fallback(transports) });
}

/** JSON-safe event args: bigint → decimal string, address/bytes → lower-case hex. */
export function normaliseArgs(args: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!args || typeof args !== "object") return out;
  for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
    if (typeof v === "bigint") out[k] = v.toString();
    else if (typeof v === "string") out[k] = v.toLowerCase();
    else if (typeof v === "number" || typeof v === "boolean") out[k] = v;
    else out[k] = String(v);
  }
  return out;
}

export class ViemChainSource implements ChainSource {
  private readonly bySource = new Map<string, { source: ContractSource; abi: Abi }>();

  constructor(
    private readonly client: PublicClient,
    contracts: Contracts,
  ) {
    if (contracts.vault) this.bySource.set(contracts.vault.toLowerCase(), { source: "vault", abi: qcloakVaultAbi as Abi });
    if (contracts.router) this.bySource.set(contracts.router.toLowerCase(), { source: "router", abi: verifierRouterAbi as Abi });
    if (contracts.keys) this.bySource.set(contracts.keys.toLowerCase(), { source: "keys", abi: qcloakKeysAbi as Abi });
    if (contracts.credits) this.bySource.set(contracts.credits.toLowerCase(), { source: "credits", abi: qcloakCreditsAbi as Abi });
    if (contracts.tipjar) this.bySource.set(contracts.tipjar.toLowerCase(), { source: "tipjar", abi: qcloakTipJarAbi as Abi });
  }

  async getBlockNumber(): Promise<number> {
    return Number(await this.client.getBlockNumber({ cacheTime: 0 }));
  }

  async getBlockHash(n: number): Promise<string | null> {
    try {
      const b = await this.client.getBlock({ blockNumber: BigInt(n) });
      return b.hash ? b.hash.toLowerCase() : null;
    } catch (err) {
      if (err instanceof Error && /not found|could not be found/i.test(err.message)) return null;
      throw err;
    }
  }

  async getLogs(fromBlock: number, toBlock: number, sources?: readonly ContractSource[]): Promise<IndexedEvent[]> {
    const addresses = [...this.bySource.entries()].filter(([, m]) => !sources || sources.includes(m.source)).map(([a]) => a) as Address[];
    if (addresses.length === 0) return [];
    const logs = await this.client.getLogs({ address: addresses, fromBlock: BigInt(fromBlock), toBlock: BigInt(toBlock) });
    const out: IndexedEvent[] = [];
    for (const log of logs) {
      if (log.blockNumber == null || log.blockHash == null || log.transactionHash == null || log.logIndex == null) continue; // pending
      const meta = this.bySource.get(log.address.toLowerCase());
      if (!meta) continue;
      let decoded;
      try {
        decoded = decodeEventLog({ abi: meta.abi, data: log.data, topics: log.topics, strict: true });
      } catch {
        continue; // event not in our ABI
      }
      out.push({
        blockNumber: Number(log.blockNumber),
        blockHash: log.blockHash.toLowerCase(),
        txHash: log.transactionHash.toLowerCase(),
        logIndex: Number(log.logIndex),
        address: log.address.toLowerCase(),
        source: meta.source,
        name: decoded.eventName ?? "unknown",
        args: normaliseArgs(decoded.args),
      });
    }
    return out.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
  }
}
