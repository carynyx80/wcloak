/**
 * Pure exposure classifiers for /scan. Inputs are raw facts (from RPCs or the
 * Bitcoin API); outputs are a verdict, the reasons behind it and a fix list.
 * No scores: only statements that follow from the facts.
 */
import type { BtcType } from "./detect";

export type Verdict = "exposed" | "hidden" | "na";
export type Result = { verdict: Verdict; reasons: string[]; fixes: string[]; atRiskSince?: number | null };

export type EvmChainFacts = {
  chain: string;
  nonce: number;
  /** Bytecode at the address ("0x" for none). */
  code: string;
  balanceWei: bigint;
};

const DELEGATION_PREFIX = "0xef0100"; // EIP-7702 delegation designator

export function classifyEvm(facts: EvmChainFacts[]): Result {
  const reasons: string[] = [];
  const contractOn = facts.filter((f) => f.code !== "0x" && f.code !== "" && !f.code.toLowerCase().startsWith(DELEGATION_PREFIX));
  const delegatedOn = facts.filter((f) => f.code.toLowerCase().startsWith(DELEGATION_PREFIX));
  const sentOn = facts.filter((f) => f.nonce > 0 && !contractOn.includes(f));

  if (contractOn.length && !sentOn.length && !delegatedOn.length) {
    return {
      verdict: "na",
      reasons: contractOn.map((f) => `On ${f.chain} this address is a contract. Contracts have no private key. Their safety depends on their code and on whoever controls them.`),
      fixes: ["Check the keys that control this contract (owners, signers) with this scanner instead."],
    };
  }
  for (const f of sentOn) reasons.push(`It has sent ${f.nonce.toLocaleString("en-US")} transaction${f.nonce === 1 ? "" : "s"} on ${f.chain}. Each signature lets anyone recover the public key.`);
  for (const f of delegatedOn) reasons.push(`On ${f.chain} it carries an EIP-7702 delegation, which the key had to sign. The public key is recoverable from that signature.`);
  if (reasons.length) {
    return {
      verdict: "exposed",
      reasons,
      fixes: [
        "Move funds you want to keep long-term into a vault that also needs a hash-based one-time signature.",
        "For anything left in a normal wallet, use a fresh address that has never sent a transaction, and keep it that way.",
        "Don't reuse this address to receive new funds.",
      ],
    };
  }
  return {
    verdict: "hidden",
    reasons: facts.map((f) => `No transaction sent from it on ${f.chain} (nonce 0). Only the hash of its public key is on chain.`),
    fixes: [
      "The first transaction you send from this address will reveal its public key. Plan that moment: send everything at once to protected storage.",
      "Receiving is safe. A balance alone does not expose the key.",
    ],
  };
}

/** Shape returned by GET /v1/scan/btc/:address (raw facts, no score). */
export type BtcFacts = {
  address: string;
  type: BtcType;
  txCount: number;
  fundedTxoCount: number;
  spentTxoCount: number;
  balance: number;
  hasSpent: boolean;
  firstSpend: { txid: string; time: number | null; blockHeight: number | null; confirmed: boolean } | null;
  receivedAfterFirstSpend: boolean | null;
  receivedAfterFirstSpendSum: number;
  historyComplete: boolean;
  keyInScript: boolean;
};

export function sats(n: number) {
  return `${(n / 1e8).toLocaleString("en-US", { maximumFractionDigits: 8 })} BTC`;
}

const BTC_FIXES_EXPOSED = [
  "Move the coins to a fresh address type that hides the key behind a hash (P2WPKH, bc1q…) and has never spent.",
  "Never receive to an address again after spending from it.",
  "Follow Bitcoin's post-quantum proposals (for example BIP-360) as they mature. None is active today.",
];

export function classifyBtc(f: BtcFacts): Result {
  const reasons: string[] = [];
  if (f.type === "p2pk") {
    reasons.push("Pay-to-public-key outputs put the full public key on chain by definition.");
    return { verdict: "exposed", reasons, fixes: BTC_FIXES_EXPOSED, atRiskSince: null };
  }
  if (f.type === "p2tr") {
    reasons.push("A Taproot address (bc1p…) is a tweaked public key itself, so the key is visible as soon as anyone sees the address.");
    if (f.balance > 0) reasons.push(`It holds ${sats(f.balance)}.`);
    return { verdict: "exposed", reasons, fixes: BTC_FIXES_EXPOSED, atRiskSince: null };
  }
  if (f.hasSpent) {
    reasons.push(
      f.type === "p2sh" || f.type === "p2wsh"
        ? "It has spent before, which revealed the script and the public keys inside it."
        : "It has spent before. Spending reveals the public key in the input.",
    );
    if (f.receivedAfterFirstSpend === true) reasons.push(`It received ${sats(f.receivedAfterFirstSpendSum)} after its first spend (address reuse). Those coins sit behind an already-public key.`);
    if (f.receivedAfterFirstSpend === null) reasons.push("The history was too long to check fully for reuse after the first spend.");
    if (f.balance > 0) reasons.push(`It still holds ${sats(f.balance)}.`);
    const t = f.firstSpend?.time ?? null;
    if (t) reasons.push(`The key has been public since ${new Date(t * 1000).toISOString().slice(0, 10)}.`);
    return { verdict: "exposed", reasons, fixes: BTC_FIXES_EXPOSED, atRiskSince: t };
  }
  reasons.push(
    f.txCount === 0
      ? "No transactions yet. Only a hash of the key (or script) is known."
      : "It has received but never spent. Only a hash of the key (or script) is on chain.",
  );
  if (f.balance > 0) reasons.push(`It holds ${sats(f.balance)}.`);
  return {
    verdict: "hidden",
    reasons,
    fixes: [
      "Spending from it will reveal the key. When you spend, send the full balance to a new, never-used address.",
      "Don't receive to it again after the first spend.",
    ],
  };
}
