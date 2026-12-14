import { describe, expect, it } from "vitest";
import { bitmapCount, bitmapUsed, usedLeaves } from "./chain";

describe("used bitmap", () => {
  it("maps leaf bits across the four words", () => {
    const bm = [1n, 1n << 255n, 0n, (1n << 3n) | (1n << 4n)];
    expect(bitmapUsed(bm, 0)).toBe(true);
    expect(bitmapUsed(bm, 1)).toBe(false);
    expect(bitmapUsed(bm, 511)).toBe(true);
    expect(bitmapUsed(bm, 768 + 3)).toBe(true);
    expect(bitmapCount(bm)).toBe(4);
    expect(usedLeaves(bm)).toEqual([0, 511, 771, 772]);
  });
});
