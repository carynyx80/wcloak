import { describe, expect, it } from "vitest";
import { derive, foldAccount, liveExitState, type StoredEvent } from "../src/core/fold.js";

let li = 0;
const ev = (blockNumber: number, name: string, args: StoredEvent["args"]): StoredEvent => ({ name, args, blockNumber, logIndex: li++, txHash: `0x${blockNumber}` });
const R1 = "0x" + "11".repeat(32);
const R2 = "0x" + "22".repeat(32);

describe("foldAccount", () => {
  it("tracks root through set, rotate and exit", () => {
    const s = foldAccount([
      ev(1, "RootSet", { root: R1 }),
      ev(2, "ExitRequested", { nonce: "1", to: "0xabc", unlockAt: "100", expiresAt: "200" }),
      ev(3, "ExitRequested", { nonce: "2", to: "0xabc", unlockAt: "110", expiresAt: "210" }),
      ev(4, "ExitCancelled", { nonce: "2", leaf: "7", wasPending: true }),
      ev(5, "RootRotated", { oldRoot: R1, newRoot: R2 }),
      ev(5, "RootRetired", { root: R1 }),
    ]);
    expect(s.root).toBe(R2);
    expect(s.closed).toBe(false);
    expect(s.exits.map((x) => [x.nonce, x.state])).toEqual([[1, "superseded"], [2, "cancelled"]]);
    expect(s.exits[1]!.cancelLeaf).toBe(7);
  });
  it("stale cancel does not change exit state; execute closes the account", () => {
    const s = foldAccount([
      ev(1, "RootSet", { root: R1 }),
      ev(2, "ExitRequested", { nonce: "1", to: "0xabc", unlockAt: "100", expiresAt: "200" }),
      ev(3, "ExitCancelled", { nonce: "9", leaf: "3", wasPending: false }),
      ev(9, "RootRetired", { root: R1 }),
      ev(9, "ExitExecuted", { nonce: "1", to: "0xabc" }),
    ]);
    expect(s.closed).toBe(true);
    expect(s.root).toBeNull();
    expect(s.exits[0]!.state).toBe("executed");
    expect(s.updatedBlock).toBe(9);
  });
  it("liveExitState matches the contract's time boundaries", () => {
    const x = { state: "pending" as const, unlockAt: 100, expiresAt: 200 };
    expect(liveExitState(x, 99)).toBe("locked");
    expect(liveExitState(x, 100)).toBe("open");
    expect(liveExitState(x, 199)).toBe("open");
    expect(liveExitState(x, 200)).toBe("expired");
    expect(liveExitState({ ...x, state: "cancelled" }, 150)).toBe("none");
  });
  it("derive maps events to append-only rows", () => {
    expect(derive("vault", "KeyUsed", { root: R1, leaf: "4", action: "1" })).toEqual({ table: "keys_used", root: R1, leaf: 4, action: 1 });
    expect(derive("vault", "ExitTransfer", { account: "0xA", token: "0xT", to: "0xB", amount: "5", ok: false })).toMatchObject({ kind: "exit_transfer", ok: false, account: "0xa" });
    expect(derive("router", "VerifierSet", { scheme: "2", impl: "0x1" })).toEqual({ table: "router_events" });
    expect(derive("vault", "RootSet", { account: "0xa", root: R1 })).toBeNull();
  });
});
