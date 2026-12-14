/**
 * Bitcoin address facts for /scan, via a mempool.space/esplora-compatible REST API.
 * Returns raw facts only (no score). Results are cached in memory for 60 s and
 * nothing else is stored.
 */
import { createHash } from "node:crypto";

export type BtcAddressType = "p2pkh" | "p2sh" | "p2wpkh" | "p2wsh" | "p2tr" | "p2pk";

const B58 = "[1-9A-HJ-NP-Za-km-z]";
const BECH = "[02-9ac-hj-np-z]";
const PATTERNS: [BtcAddressType, RegExp][] = [
  ["p2pkh", new RegExp(`^1${B58}{25,34}$`)],
  ["p2sh", new RegExp(`^3${B58}{25,34}$`)],
  ["p2wpkh", new RegExp(`^bc1q${BECH}{38}$`)],
  ["p2wsh", new RegExp(`^bc1q${BECH}{58}$`)],
  ["p2tr", new RegExp(`^bc1p${BECH}{58}$`)],
  ["p2pk", /^(0[23][0-9a-f]{64}|04[0-9a-f]{128})$/],
];

/** Detects a mainnet address type (bech32 is case-insensitive but must not be mixed case). */
export function detectBtcAddressType(input: string): { type: BtcAddressType; normalized: string } | null {
  const raw = input.trim();
  let a = raw;
  if (/^bc1/i.test(raw)) {
    if (raw !== raw.toLowerCase() && raw !== raw.toUpperCase()) return null;
    a = raw.toLowerCase();
  } else if (/^0[234][0-9a-fA-F]+$/.test(raw)) {
    a = raw.toLowerCase();
  }
  for (const [type, re] of PATTERNS) if (re.test(a)) return { type, normalized: a };
  return null;
}

/** P2PK scriptPubKey = <push len> <pubkey> OP_CHECKSIG; esplora scripthash = sha256(script) byte-reversed. */
export function p2pkScript(pubkeyHex: string): string {
  const len = (pubkeyHex.length / 2).toString(16).padStart(2, "0");
  return `${len}${pubkeyHex}ac`;
}
export function scriptHash(scriptHex: string): string {
  return Buffer.from(createHash("sha256").update(Buffer.from(scriptHex, "hex")).digest()).reverse().toString("hex");
}

// ---- esplora response shapes (subset) ----
export interface EsploraStats {
  funded_txo_count: number;
  funded_txo_sum: number;
  spent_txo_count: number;
  spent_txo_sum: number;
  tx_count: number;
}
export interface EsploraAddressInfo {
  chain_stats: EsploraStats;
  mempool_stats: EsploraStats;
}
interface Out {
  scriptpubkey?: string;
  scriptpubkey_address?: string;
  value: number;
}
export interface EsploraTx {
  txid: string;
  vin: { prevout?: Out | null; is_coinbase?: boolean }[];
  vout: Out[];
  status: { confirmed: boolean; block_height?: number; block_time?: number };
}

export interface BtcFacts {
  address: string;
  type: BtcAddressType;
  txCount: number;
  unconfirmedTxCount: number;
  fundedTxoCount: number;
  fundedSum: number;
  spentTxoCount: number;
  spentSum: number;
  balance: number;
  hasSpent: boolean;
  /** Earliest spend among the transactions examined. */
  firstSpend: { txid: string; time: number | null; blockHeight: number | null; confirmed: boolean } | null;
  /** true/false when determinable; null if history was truncated and no later receipt was seen. */
  receivedAfterFirstSpend: boolean | null;
  receivedAfterFirstSpendSum: number;
  txsExamined: number;
  historyComplete: boolean;
  /** P2PK reveals the key by definition; P2TR embeds a tweaked key in the address. */
  keyInScript: boolean;
}

/** Pure: derive facts from esplora JSON. `txs` may be in any order. */
export function extractBtcFacts(
  address: string,
  type: BtcAddressType,
  info: EsploraAddressInfo,
  txs: EsploraTx[],
  matchScript?: string,
): BtcFacts {
  const c = info.chain_stats;
  const m = info.mempool_stats;
  const mine = (o: Out | null | undefined) =>
    !!o && (matchScript ? o.scriptpubkey?.toLowerCase() === matchScript : o.scriptpubkey_address === address);

  const txCount = c.tx_count + m.tx_count;
  const fundedSum = c.funded_txo_sum + m.funded_txo_sum;
  const spentSum = c.spent_txo_sum + m.spent_txo_sum;
  const spentTxoCount = c.spent_txo_count + m.spent_txo_count;

  // chronological: confirmed by height, then unconfirmed
  const order = (t: EsploraTx) => (t.status.confirmed ? (t.status.block_height ?? 0) : Number.MAX_SAFE_INTEGER);
  const seen = new Map<string, EsploraTx>();
  for (const t of txs) seen.set(t.txid, t);
  const chrono = [...seen.values()].sort((a, b) => order(a) - order(b));

  const spend = chrono.find((t) => t.vin.some((i) => mine(i.prevout)));
  const firstSpend = spend
    ? {
        txid: spend.txid,
        time: spend.status.confirmed ? (spend.status.block_time ?? null) : null,
        blockHeight: spend.status.confirmed ? (spend.status.block_height ?? null) : null,
        confirmed: spend.status.confirmed,
      }
    : null;

  let receivedAfterSum = 0;
  let receivedAfter = false;
  if (spend) {
    const spendOrder = order(spend);
    for (const t of chrono) {
      const after = t.txid === spend.txid || order(t) > spendOrder;
      if (!after) continue;
      const got = t.vout.filter((o) => mine(o)).reduce((s, o) => s + o.value, 0);
      if (got > 0) {
        receivedAfter = true;
        receivedAfterSum += got;
      }
    }
  }
  const historyComplete = seen.size >= txCount;
  const hasSpent = spentTxoCount > 0 || !!spend;

  return {
    address,
    type,
    txCount,
    unconfirmedTxCount: m.tx_count,
    fundedTxoCount: c.funded_txo_count + m.funded_txo_count,
    fundedSum,
    spentTxoCount,
    spentSum,
    balance: fundedSum - spentSum,
    hasSpent,
    firstSpend,
    receivedAfterFirstSpend: !hasSpent ? false : receivedAfter ? true : historyComplete && spend ? false : null,
    receivedAfterFirstSpendSum: receivedAfterSum,
    txsExamined: seen.size,
    historyComplete,
    keyInScript: type === "p2pk" || type === "p2tr",
  };
}

export class UpstreamError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface BtcScannerOptions {
  baseUrl: string;
  ttlMs?: number;
  maxPages?: number;
  maxEntries?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

/** Fetches + caches facts. Cache key is the normalised address; entries expire after ttlMs. */
export class BtcScanner {
  private readonly cache = new Map<string, { at: number; facts: BtcFacts }>();
  private readonly inflight = new Map<string, Promise<BtcFacts>>();
  private readonly base: string;
  private readonly ttl: number;
  private readonly maxPages: number;
  private readonly maxEntries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(o: BtcScannerOptions) {
    this.base = o.baseUrl.replace(/\/+$/, "");
    this.ttl = o.ttlMs ?? 60_000;
    this.maxPages = o.maxPages ?? 8;
    this.maxEntries = o.maxEntries ?? 5000;
    this.fetchImpl = o.fetchImpl ?? fetch;
    this.now = o.now ?? Date.now;
  }

  async scan(address: string, type: BtcAddressType): Promise<{ facts: BtcFacts; cached: boolean; fetchedAt: number }> {
    this.prune();
    const hit = this.cache.get(address);
    if (hit && this.now() - hit.at < this.ttl) return { facts: hit.facts, cached: true, fetchedAt: hit.at };
    let p = this.inflight.get(address);
    if (!p) {
      p = this.fetchFacts(address, type).finally(() => this.inflight.delete(address));
      this.inflight.set(address, p);
    }
    const facts = await p;
    const at = this.now();
    this.cache.set(address, { at, facts });
    return { facts, cached: false, fetchedAt: at };
  }

  private prune() {
    const now = this.now();
    for (const [k, v] of this.cache) if (now - v.at >= this.ttl) this.cache.delete(k);
    while (this.cache.size >= this.maxEntries) {
      const first = this.cache.keys().next().value;
      if (first === undefined) break;
      this.cache.delete(first);
    }
  }

  private async get<T>(path: string): Promise<T> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.base}${path}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new UpstreamError(502, "bitcoin data source unreachable");
    }
    if (res.status === 400 || res.status === 404) throw new UpstreamError(400, "address rejected by bitcoin data source");
    if (res.status === 429) throw new UpstreamError(503, "bitcoin data source rate limited; try again shortly");
    if (!res.ok) throw new UpstreamError(502, `bitcoin data source returned ${res.status}`);
    return (await res.json()) as T;
  }

  private async fetchFacts(address: string, type: BtcAddressType): Promise<BtcFacts> {
    const script = type === "p2pk" ? p2pkScript(address) : undefined;
    const root = script ? `/scripthash/${scriptHash(script)}` : `/address/${address}`;
    const info = await this.get<EsploraAddressInfo>(root);
    const txs: EsploraTx[] = [];
    if (info.chain_stats.tx_count + info.mempool_stats.tx_count > 0) {
      let page = await this.get<EsploraTx[]>(`${root}/txs`);
      txs.push(...page);
      for (let i = 1; i < this.maxPages; i++) {
        const confirmed = page.filter((t) => t.status.confirmed);
        if (confirmed.length < 25) break; // esplora pages hold 25 confirmed txs
        page = await this.get<EsploraTx[]>(`${root}/txs/chain/${confirmed[confirmed.length - 1]!.txid}`);
        if (page.length === 0) break;
        txs.push(...page);
      }
    }
    return extractBtcFacts(address, type, info, txs, script);
  }
}
