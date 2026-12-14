/**
 * Exposure verdicts, same rules as the web scanner (apps/web/src/lib/scan/classify.ts):
 *   exposed = the public key is recoverable from chain data; hidden = only its hash is known;
 *   na = a contract (no key).
 */
import type { BtcFacts } from "./btc.js";
import type { EvmChainFacts } from "./evm.js";

export type Verdict = "exposed" | "hidden" | "na";

const DELEGATION_PREFIX = "0xef0100"; // EIP-7702 delegation designator

export function evmVerdict(facts: EvmChainFacts[]): Verdict {
  const isContract = (f: EvmChainFacts) => f.code !== "0x" && f.code !== "" && !f.code.toLowerCase().startsWith(DELEGATION_PREFIX);
  const contractOn = facts.filter(isContract);
  const delegatedOn = facts.filter((f) => f.code.toLowerCase().startsWith(DELEGATION_PREFIX));
  const sentOn = facts.filter((f) => f.nonce > 0 && !isContract(f));
  if (contractOn.length && !sentOn.length && !delegatedOn.length) return "na";
  if (sentOn.length || delegatedOn.length) return "exposed";
  return "hidden";
}

export function btcVerdict(f: Pick<BtcFacts, "type" | "hasSpent">): Verdict {
  if (f.type === "p2pk" || f.type === "p2tr") return "exposed";
  return f.hasSpent ? "exposed" : "hidden";
}
