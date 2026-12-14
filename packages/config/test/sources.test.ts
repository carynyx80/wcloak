import { describe, expect, it } from "vitest";
import { sources, qdayMeter, sourceById } from "../src/sources";
import { mainnetTokens } from "../src/tokens";
import { brand } from "../src/brand";

describe("sources", () => {
  it("every entry has a primary source URL and an as-of date", () => {
    expect(sources.length).toBeGreaterThan(0);
    for (const s of sources) {
      expect(s.sourceUrl, s.id).toMatch(/^https:\/\//);
      expect(s.asOf, s.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isFinite(s.value) && s.value > 0, s.id).toBe(true);
      expect(s.notes.length, s.id).toBeGreaterThan(10);
    }
  });
  it("ids are unique", () => {
    expect(new Set(sources.map((s) => s.id)).size).toBe(sources.length);
  });
  it("meter references resolve", () => {
    for (const id of Object.values(qdayMeter)) expect(sourceById(id).id).toBe(id);
  });
});

describe("tokens", () => {
  it("every token has a source and a checksummed-looking address", () => {
    for (const t of mainnetTokens) {
      expect(t.sourceUrl).toMatch(/^https:\/\//);
      expect(t.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    }
  });
});

describe("brand", () => {
  it("has no audit report until one exists", () => {
    expect(brand.audit.reportUrl).toBeNull();
  });
});
