import { describe, expect, it } from "vitest";
import { relayCancelBody } from "../src/relay-body.js";

const ok = { account: "0x00000000000000000000000000000000000000aa", nonce: "1", leaf: 7, sig: "0x" + "ab".repeat(2500) };

describe("relay cancel body", () => {
  it("accepts a 2,500-byte signature", () => {
    const r = relayCancelBody.parse(ok);
    expect(r.nonce).toBe(1n);
    expect(r.sig.length).toBe(2 + 5000);
  });
  it("accepts numeric nonce and checksummed account", () => {
    expect(relayCancelBody.safeParse({ ...ok, nonce: 3, account: "0x52908400098527886E0F7030069857D2E4169EE7" }).success).toBe(true);
  });
  it.each([
    ["sig one byte short", { sig: "0x" + "ab".repeat(2499) }],
    ["sig one byte long", { sig: "0x" + "ab".repeat(2501) }],
    ["sig odd nibble", { sig: "0x" + "ab".repeat(2499) + "a" }],
    ["sig non-hex", { sig: "0x" + "zz".repeat(2500) }],
    ["sig no prefix", { sig: "ab".repeat(2500) }],
    ["leaf 1024", { leaf: 1024 }],
    ["leaf negative", { leaf: -1 }],
    ["leaf fractional", { leaf: 1.5 }],
    ["nonce zero", { nonce: "0" }],
    ["nonce > uint64", { nonce: "18446744073709551616" }],
    ["nonce hex", { nonce: "0x1" }],
    ["bad account", { account: "0x1234" }],
    ["bad checksum", { account: "0x52908400098527886E0F7030069857D2E4169Ee7" }],
    ["extra field", { to: "0x00000000000000000000000000000000000000bb" }],
  ])("rejects %s", (_n, patch) => {
    expect(relayCancelBody.safeParse({ ...ok, ...patch }).success).toBe(false);
  });
  it("accepts uint64 max nonce", () => {
    expect(relayCancelBody.safeParse({ ...ok, nonce: "18446744073709551615" }).success).toBe(true);
  });
});
