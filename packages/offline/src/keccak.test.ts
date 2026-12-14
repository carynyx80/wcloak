import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keccakHex } from "./keccak";
import { decodeBool, encodeVerify, selector } from "./abi";

const enc = new TextEncoder();

describe("keccak256", () => {
  it("matches known answers", () => {
    expect(keccakHex(new Uint8Array())).toBe("0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
    expect(keccakHex(enc.encode("abc"))).toBe("0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45");
    // multi-block input crosses the 136-byte rate boundary
    // multi-block and exact-rate inputs (answers from viem's keccak256)
    expect(keccakHex(new Uint8Array(200).fill(0x61))).toBe("0x96ea54061def936c4be90b518992fdc6f12f535068a256229aca54267b4d084d");
    expect(keccakHex(new Uint8Array(136).fill(7))).toBe("0xfe7b19f0a766c96fdae42d45fa0de3423bfe68a710492afee13853eb6004d9c4");
  });
  it("computes ERC-20 transfer selector", () => {
    expect(selector("transfer(address,uint256)")).toBe("0xa9059cbb");
  });
});

describe("abi", () => {
  it("encodes verify calldata with dynamic bytes", () => {
    const cd = encodeVerify("0x" + "11".repeat(32), "0x" + "22".repeat(32), 5, "0x" + "ab".repeat(2500));
    // 4 + 4*32 head + 32 length + 2528 padded payload
    expect((cd.length - 2) / 2).toBe(4 + 128 + 32 + 2528);
    expect(cd).toBe(readFileSync(new URL("./fixtures/verify-calldata.txt", import.meta.url), "utf8").trim());
  });
  it("decodes bools strictly", () => {
    expect(decodeBool("0x" + "0".repeat(63) + "1")).toBe(true);
    expect(decodeBool("0x" + "0".repeat(64))).toBe(false);
    expect(() => decodeBool("0x01")).toThrow();
  });
});
