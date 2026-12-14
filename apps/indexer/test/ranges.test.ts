import { describe, expect, it } from "vitest";
import { adaptRangeSize, findFirstMismatch, nextRange, refsToStore } from "../src/core/ranges.js";

describe("ranges", () => {
  it("nextRange chunks up to size and stops at head", () => {
    expect(nextRange(99, 5000, 2000)).toEqual({ from: 100, to: 2099 });
    expect(nextRange(4999, 5000, 2000)).toEqual({ from: 5000, to: 5000 });
    expect(nextRange(5000, 5000, 2000)).toBeNull();
    expect(nextRange(-1, 10, 0)).toEqual({ from: 0, to: 0 });
  });
  it("adaptRangeSize halves on error and doubles back to the cap", () => {
    expect(adaptRangeSize(2000, false)).toBe(1000);
    expect(adaptRangeSize(1, false)).toBe(1);
    expect(adaptRangeSize(1000, true)).toBe(2000);
    expect(adaptRangeSize(1500, true)).toBe(2000);
  });
  it("findFirstMismatch returns the lowest diverged block", () => {
    const stored = [
      { number: 10, hash: "0xa" },
      { number: 12, hash: "0xb" },
      { number: 15, hash: "0xc" },
    ];
    expect(findFirstMismatch(stored, new Map([[10, "0xA"], [12, "0xb"], [15, "0xc"]]))).toBeNull();
    expect(findFirstMismatch(stored, new Map([[10, "0xa"], [12, "0xx"], [15, "0xy"]]))).toBe(12);
    expect(findFirstMismatch(stored, new Map([[10, "0xa"], [12, "0xb"], [15, null]]))).toBe(15);
    expect(findFirstMismatch([], new Map())).toBeNull();
  });
  it("refsToStore keeps only the reorg window, deduplicated", () => {
    const r = refsToStore([{ number: 5, hash: "0xA" }, { number: 95, hash: "0xB" }, { number: 95, hash: "0xB" }], { number: 100, hash: "0xC" }, 100, 64);
    expect(r).toEqual([{ number: 95, hash: "0xb" }, { number: 100, hash: "0xc" }]);
  });
});
