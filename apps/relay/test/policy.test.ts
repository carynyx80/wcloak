import { describe, expect, it } from "vitest";
import { bumpFees, checkLimits, initialFees, NonceManager } from "../src/policy.js";

describe("fees", () => {
  it("initial fees respect the cap", () => {
    expect(initialFees(10n, 2n, 100n)).toEqual({ maxFeePerGas: 22n, maxPriorityFeePerGas: 2n });
    expect(initialFees(60n, 5n, 100n)).toEqual({ maxFeePerGas: 100n, maxPriorityFeePerGas: 5n });
    expect(initialFees(10n, 500n, 100n)).toEqual({ maxFeePerGas: 100n, maxPriorityFeePerGas: 100n });
    expect(initialFees(101n, 1n, 100n)).toBeNull();
  });
  it("bump raises both fields by >= 10% and stops at the cap", () => {
    const b = bumpFees({ maxFeePerGas: 1000n, maxPriorityFeePerGas: 100n }, 10_000n)!;
    expect(b.maxFeePerGas).toBe(1126n);
    expect(b.maxPriorityFeePerGas).toBe(113n);
    expect(bumpFees({ maxFeePerGas: 1000n, maxPriorityFeePerGas: 100n }, 1050n)).toBeNull(); // cap allows only +5%
    expect(bumpFees({ maxFeePerGas: 1000n, maxPriorityFeePerGas: 100n }, 1000n)).toBeNull();
    expect(bumpFees({ maxFeePerGas: 0n, maxPriorityFeePerGas: 0n }, 10n)).toEqual({ maxFeePerGas: 1n, maxPriorityFeePerGas: 1n });
  });
});

describe("rate limits", () => {
  const L = { perAccountPerHour: 2, globalPerHour: 3 };
  const now = 10_000_000;
  it("allows under both limits", () => {
    expect(checkLimits([now - 1000], [now - 1000], now, L)).toEqual({ ok: true });
  });
  it("blocks per account with retry when the oldest send ages out", () => {
    expect(checkLimits([now - 5000, now - 1000], [now - 5000, now - 1000], now, L)).toEqual({ ok: false, scope: "account", retryAt: now - 5000 + 3_600_000 });
  });
  it("blocks globally", () => {
    expect(checkLimits([now - 3, now - 2, now - 1], [], now, L)).toMatchObject({ ok: false, scope: "global" });
  });
  it("ignores sends older than an hour", () => {
    expect(checkLimits([now - 3_600_001, now - 3_600_000, now - 4_000_000], [now - 3_700_000, now - 3_600_000], now, L)).toEqual({ ok: true });
  });
});

describe("NonceManager", () => {
  it("never goes below the chain's pending nonce and advances locally", async () => {
    let chain = 5;
    const m = new NonceManager(async () => chain);
    expect(await m.next()).toBe(5);
    m.commit(5);
    expect(await m.next()).toBe(6); // chain still says 5 (tx not yet visible)
    m.commit(6);
    chain = 9; // other sender / mined
    expect(await m.next()).toBe(9);
    m.reset();
    chain = 3; // after reset trust the chain
    expect(await m.next()).toBe(3);
  });
});
