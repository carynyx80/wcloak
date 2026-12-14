import { describe, expect, it } from "vitest";
import { qcloakCreditsAbi, qcloakTipJarAbi } from "@qcloak/abi";
import { createPublicClient, custom, encodeAbiParameters, encodeEventTopics, type Abi } from "viem";
import { ViemChainSource } from "../src/chain.js";
import { derive } from "../src/core/fold.js";

const CREDITS = "0x00000000000000000000000000000000000000c1";
const TIPJAR = "0x00000000000000000000000000000000000000c2";
const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";

function log(address: string, abi: Abi, eventName: string, args: Record<string, unknown>, data: `0x${string}`, logIndex: number) {
  return {
    address,
    topics: encodeEventTopics({ abi, eventName, args } as never),
    data,
    blockNumber: "0x10",
    blockHash: "0x" + "ab".repeat(32),
    transactionHash: "0x" + "cd".repeat(32),
    transactionIndex: "0x0",
    logIndex: "0x" + logIndex.toString(16),
    removed: false,
  };
}

describe("ViemChainSource decodes credits + tip jar events with the generated ABIs", () => {
  it("decodes and derives rows", async () => {
    const logs = [
      log(CREDITS, qcloakCreditsAbi as Abi, "CreditsPurchased", { buyer: A, beneficiary: B, product: 1 },
        encodeAbiParameters([{ type: "uint32" }, { type: "uint256" }, { type: "uint64" }, { type: "uint64" }], [2, 10n ** 18n, 1000n, 1000n + 2n * 2592000n]), 0),
      log(TIPJAR, qcloakTipJarAbi as Abi, "Tipped", { from: A, forAccount: B }, encodeAbiParameters([{ type: "uint256" }], [5n]), 1),
      log(TIPJAR, qcloakTipJarAbi as Abi, "BuybackBurned", {}, encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }], [5n, 70n, 60n]), 2),
    ];
    let filter: { address?: string[] } = {};
    const client = createPublicClient({
      transport: custom({
        async request({ method, params }: { method: string; params?: unknown }) {
          if (method === "eth_getLogs") {
            filter = (params as [{ address: string[] }])[0];
            return logs.filter((l) => filter.address!.includes(l.address));
          }
          throw new Error(method);
        },
      }),
    });
    const src = new ViemChainSource(client as never, { credits: CREDITS, tipjar: TIPJAR });
    const evs = await src.getLogs(1, 20);
    expect(evs.map((e) => [e.source, e.name])).toEqual([["credits", "CreditsPurchased"], ["tipjar", "Tipped"], ["tipjar", "BuybackBurned"]]);
    expect(derive("credits", evs[0]!.name, evs[0]!.args)).toEqual({
      table: "credits_purchases", buyer: A, beneficiary: B, product: 1, units: 2, amount: "1000000000000000000", validFrom: 1000, validUntil: 1000 + 2 * 2592000,
    });
    expect(derive("tipjar", evs[1]!.name, evs[1]!.args)).toEqual({ table: "tips", sender: A, forAccount: B, amount: "5" });
    expect(derive("tipjar", evs[2]!.name, evs[2]!.args)).toEqual({ table: "buybacks", ethIn: "5", tokenOut: "70", minOut: "60" });

    // source filter restricts the queried addresses
    await src.getLogs(1, 20, ["credits"]);
    expect(filter.address).toEqual([CREDITS]);
  });
});
