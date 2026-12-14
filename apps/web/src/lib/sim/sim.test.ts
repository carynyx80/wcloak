import { describe, expect, it } from "vitest";
import { run, sample } from "./statevector";
import { shor, period } from "./shor";

describe("statevector", () => {
  it("H then CX makes a Bell pair", () => {
    const p = run([["H", null], [null, "CX"], [null, null]]);
    expect(p[0b000]).toBeCloseTo(0.5);
    expect(p[0b110]).toBeCloseTo(0.5);
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
  it("X flips", () => {
    const p = run([["X"], [null], [null]]);
    expect(p[0b100]).toBeCloseTo(1);
  });
  it("sampling sums to shots", () => {
    const p = run([["H"], ["H"], ["H"]]);
    expect(sample(p, 1024).reduce((a, b) => a + b, 0)).toBe(1024);
  });
});

describe("shor N=15", () => {
  it("a=7 has period 4 and factors 3×5", () => {
    expect(period(7, 15)).toBe(4);
    const r = shor(7, 15);
    expect(r.kind).toBe("ok");
    if (r.kind === "ok") expect(r.factors.sort((x, y) => x - y)).toEqual([3, 5]);
  });
  it("a=14 fails (trivial root)", () => {
    expect(shor(14, 15)).toMatchObject({ kind: "fail" });
  });
  it("a=6 shares a factor", () => {
    expect(shor(6, 15)).toEqual({ kind: "lucky", factor: 3 });
  });
});
