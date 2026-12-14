import { describe, expect, it } from "vitest";
import { detect } from "./detect";
import { classifyBtc, classifyEvm, type BtcFacts } from "./classify";

describe("detect", () => {
  it("recognises EVM addresses and rejects bad checksums", () => {
    expect(detect("0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168")).toMatchObject({ kind: "evm" });
    expect(detect("0x5fc5360d0400a0fd4f2af552add042d716f1d168")).toMatchObject({ kind: "evm" });
    expect(detect("0x5FC5360D0400a0Fd4f2af552ADD042D716F1d168")).toMatchObject({ kind: "invalid" });
  });
  it("recognises every Bitcoin address type", () => {
    expect(detect("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa")).toMatchObject({ kind: "btc", type: "p2pkh" });
    expect(detect("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy")).toMatchObject({ kind: "btc", type: "p2sh" });
    expect(detect("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq")).toMatchObject({ kind: "btc", type: "p2wpkh" });
    expect(detect("bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3")).toMatchObject({ kind: "btc", type: "p2wsh" });
    expect(detect("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0")).toMatchObject({ kind: "btc", type: "p2tr" });
    expect(detect("0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798")).toMatchObject({ kind: "btc", type: "p2pk" });
  });
  it("rejects corrupted checksums", () => {
    expect(detect("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb").kind).toBe("invalid");
    expect(detect("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdp").kind).toBe("invalid");
    expect(detect("hello").kind).toBe("invalid");
  });
});

const evm = (o: Partial<{ chain: string; nonce: number; code: string; balanceWei: bigint }>) => ({ chain: "Ethereum", nonce: 0, code: "0x", balanceWei: 0n, ...o });

describe("classifyEvm", () => {
  it("nonce > 0 means exposed", () => {
    const r = classifyEvm([evm({ nonce: 3 }), evm({ chain: "Robinhood Chain" })]);
    expect(r.verdict).toBe("exposed");
    expect(r.reasons[0]).toMatch(/3 transactions on Ethereum/);
  });
  it("fresh EOA is hidden until spent", () => {
    expect(classifyEvm([evm({}), evm({ chain: "Robinhood Chain" })]).verdict).toBe("hidden");
  });
  it("contracts are not applicable", () => {
    expect(classifyEvm([evm({ code: "0x6080" })]).verdict).toBe("na");
  });
  it("EIP-7702 delegated EOAs are exposed", () => {
    expect(classifyEvm([evm({ code: "0xef0100" + "11".repeat(20), nonce: 0 })]).verdict).toBe("exposed");
  });
});

const btc = (o: Partial<BtcFacts>): BtcFacts => ({
  address: "x",
  type: "p2wpkh",
  txCount: 0,
  fundedTxoCount: 0,
  spentTxoCount: 0,
  balance: 0,
  hasSpent: false,
  firstSpend: null,
  receivedAfterFirstSpend: false,
  receivedAfterFirstSpendSum: 0,
  historyComplete: true,
  keyInScript: false,
  ...o,
});

describe("classifyBtc", () => {
  it("never spent → hidden", () => {
    expect(classifyBtc(btc({ txCount: 2, balance: 5000 })).verdict).toBe("hidden");
  });
  it("spent → exposed with time at risk", () => {
    const r = classifyBtc(btc({ hasSpent: true, txCount: 3, firstSpend: { txid: "a", time: 1_600_000_000, blockHeight: 1, confirmed: true } }));
    expect(r.verdict).toBe("exposed");
    expect(r.atRiskSince).toBe(1_600_000_000);
    expect(r.reasons.join(" ")).toMatch(/2020-09-13/);
  });
  it("reuse after spend is called out", () => {
    const r = classifyBtc(btc({ hasSpent: true, receivedAfterFirstSpend: true, receivedAfterFirstSpendSum: 1e8 }));
    expect(r.reasons.join(" ")).toMatch(/address reuse/);
  });
  it("taproot and p2pk are exposed by construction", () => {
    expect(classifyBtc(btc({ type: "p2tr" })).verdict).toBe("exposed");
    expect(classifyBtc(btc({ type: "p2pk" })).verdict).toBe("exposed");
  });
});
