import { describe, expect, it } from "vitest";
import { btcVerdict, evmVerdict, readEvmFacts, type EvmChainFacts } from "../src/index.js";

const f = (o: Partial<EvmChainFacts>): EvmChainFacts => ({ chain: "x", nonce: 0, code: "0x", balanceWei: 0n, ...o });

describe("evmVerdict", () => {
  it("hidden when nothing was ever sent", () => expect(evmVerdict([f({}), f({ chain: "y" })])).toBe("hidden"));
  it("exposed once any chain shows a sent tx", () => expect(evmVerdict([f({}), f({ nonce: 2 })])).toBe("exposed"));
  it("exposed with an EIP-7702 delegation", () => expect(evmVerdict([f({ code: "0xef0100" + "11".repeat(20) })])).toBe("exposed"));
  it("na for a plain contract", () => expect(evmVerdict([f({ code: "0x6080", nonce: 1 })])).toBe("na"));
});

describe("btcVerdict", () => {
  it("p2pk / p2tr always exposed", () => {
    expect(btcVerdict({ type: "p2pk", hasSpent: false })).toBe("exposed");
    expect(btcVerdict({ type: "p2tr", hasSpent: false })).toBe("exposed");
  });
  it("spent hash-type addresses are exposed", () => {
    expect(btcVerdict({ type: "p2wpkh", hasSpent: true })).toBe("exposed");
    expect(btcVerdict({ type: "p2wpkh", hasSpent: false })).toBe("hidden");
  });
});

describe("readEvmFacts", () => {
  const ok = { getTransactionCount: async () => 3, getCode: async () => undefined, getBalance: async () => 5n };
  const bad = { getTransactionCount: async () => { throw new Error("down"); }, getCode: async () => "0x", getBalance: async () => 0n };
  it("skips failing chains", async () => {
    const r = await readEvmFacts("0x00000000000000000000000000000000000000aa", [
      { name: "a", client: ok as never },
      { name: "b", client: bad as never },
    ]);
    expect(r).toEqual([{ chain: "a", nonce: 3, code: "0x", balanceWei: 5n }]);
  });
  it("throws when all fail", async () => {
    await expect(readEvmFacts("0x00000000000000000000000000000000000000aa", [{ name: "b", client: bad as never }])).rejects.toThrow();
  });
});
