import { describe, expect, it } from "vitest";
import { parseEntitlements, parseTokenInfo, parseWatch } from "./api";
import { clampUnits, daysLeft, extendPaidUntil, formatAmount, isActive, toSeconds, toWei, totalCost, UNIT } from "./units";

const E18 = 10n ** 18n;

describe("units and price math", () => {
  it("clamps units to whole 1..12", () => {
    expect(clampUnits(0)).toBe(1);
    expect(clampUnits(13)).toBe(12);
    expect(clampUnits(2.6)).toBe(3);
    expect(clampUnits(Number.NaN)).toBe(1);
  });
  it("total is price times units, exactly", () => {
    expect(totalCost(250n * E18, 3)).toBe(750n * E18);
    expect(totalCost(1n, 12)).toBe(12n);
    expect(totalCost(0n, 5)).toBe(0n);
    const odd = 333_333_333_333_333_333n;
    expect(totalCost(odd, 7)).toBe(odd * 7n);
  });
  it("extends from max(now, paidUntil)", () => {
    const now = 1_800_000_000n;
    expect(extendPaidUntil(0n, now, 1)).toEqual({ validFrom: now, validUntil: now + UNIT });
    expect(extendPaidUntil(now - 5n, now, 2).validUntil).toBe(now + 2n * UNIT);
    const later = now + 10n * 86_400n;
    expect(extendPaidUntil(later, now, 3)).toEqual({ validFrom: later, validUntil: later + 3n * UNIT });
    expect(UNIT).toBe(2_592_000n);
  });
  it("active iff now < paidUntil", () => {
    expect(isActive(100n, 99n)).toBe(true);
    expect(isActive(100n, 100n)).toBe(false);
    expect(isActive(null, 1)).toBe(false);
    expect(daysLeft(100n + 86_400n, 100n)).toBe(1);
    expect(daysLeft(101n + 86_400n, 100n)).toBe(2);
    expect(daysLeft(5n, 10n)).toBe(0);
  });
  it("formats big amounts without float loss", () => {
    expect(formatAmount(1_000_000_000n * E18, 18, 2)).toBe("1,000,000,000");
    expect(formatAmount(123_456_789_012_345_678_901_234n, 18, 2)).toBe("123,456.78");
    expect(formatAmount(10n ** 30n, 0)).toBe("1,000,000,000,000,000,000,000,000,000,000");
    expect(formatAmount(15n * 10n ** 17n, 18)).toBe("1.5");
  });
  it("reads API timestamps and wei", () => {
    expect(toSeconds(1_800_000_000)).toBe(1_800_000_000n);
    expect(toSeconds(1_800_000_000_000)).toBe(1_800_000_000n);
    expect(toSeconds("1800000000")).toBe(1_800_000_000n);
    expect(toSeconds("2027-01-15T00:00:00Z")).toBe(BigInt(Date.parse("2027-01-15T00:00:00Z") / 1000));
    expect(toSeconds(null)).toBeNull();
    expect(toWei("1000000000000000000000")).toBe(1000n * E18);
    expect(toWei("-1")).toBeNull();
    expect(toWei(1.5)).toBeNull();
  });
});

describe("API payload readers", () => {
  it("parses /v1/entitlements", () => {
    const now = 1_800_000_000n;
    const e = parseEntitlements(
      { exitWatch: { active: true, paidUntil: 1_800_100_000 }, relayPriority: { active: false, paidUntil: null }, scanSlots: { count: 1, paidUntil: [1_800_200_000] } },
      now,
    );
    expect(e.exitWatch).toEqual({ active: true, paidUntil: 1_800_100_000n });
    expect(e.relayPriority.active).toBe(false);
    expect(e.scanSlots).toEqual({ count: 1, paidUntil: [1_800_200_000n] });
    expect(parseEntitlements({}, now).scanSlots.count).toBe(0);
  });
  it("parses /v1/token and tolerates missing fields", () => {
    const t = parseTokenInfo({
      configured: true,
      prices: { 1: "1000", 2: "0", 3: null },
      totalBurned: "5",
      tipsWei: "7",
      buybacks: [{ txHash: "0xab", ethIn: "1", tokenOut: "9" }],
      channels: { webhook: true, telegram: false, email: true },
    });
    expect(t.prices).toEqual({ 1: 1000n, 2: 0n, 3: null });
    expect(t.buybacks[0].tokenOut).toBe(9n);
    expect(t.channels).toEqual({ webhook: true, telegram: false, email: true });
    const empty = parseTokenInfo({ configured: false });
    expect(empty.channels).toBeNull();
    expect(empty.buybacks).toEqual([]);
  });
  it("parses /v1/watch/:address", () => {
    const w = parseWatch({
      channels: [{ id: "c1", kind: "webhook", target: "https://h…/…", status: "active" }, { id: "c2", kind: "telegram", target: "pending", status: "pending" }],
      watchlist: [{ address: "bc1q…", lastVerdict: "hidden" }, "0xabc"],
    });
    expect(w.channels.map((c) => [c.id, c.kind, c.pending])).toEqual([
      ["c1", "webhook", false],
      ["c2", "telegram", true],
    ]);
    expect(w.watchlist).toEqual([
      { id: null, address: "bc1q…", verdict: "hidden" },
      { id: null, address: "0xabc", verdict: null },
    ]);
    expect(parseWatch(["email:m***@e.org"]).channels[0]).toMatchObject({ kind: "email", target: "m***@e.org" });
  });
});
