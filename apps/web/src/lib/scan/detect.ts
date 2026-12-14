import { sha256 } from "@noble/hashes/sha2";
import { getAddress } from "viem";

export type BtcType = "p2pkh" | "p2sh" | "p2wpkh" | "p2wsh" | "p2tr" | "p2pk";
export type Detected =
  | { kind: "evm"; address: `0x${string}` }
  | { kind: "btc"; type: BtcType; address: string }
  | { kind: "invalid"; reason: string };

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58check(s: string): Uint8Array | null {
  let n = 0n;
  for (const c of s) {
    const v = B58.indexOf(c);
    if (v < 0) return null;
    n = n * 58n + BigInt(v);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 255n));
    n >>= 8n;
  }
  for (const c of s) {
    if (c !== "1") break;
    bytes.unshift(0);
  }
  const b = Uint8Array.from(bytes);
  if (b.length < 5) return null;
  const payload = b.slice(0, -4);
  const sum = sha256(sha256(payload)).slice(0, 4);
  return sum.every((x, i) => x === b[b.length - 4 + i]) ? payload : null;
}

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function polymod(values: number[]) {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= G[i];
  }
  return chk >>> 0;
}

/** Returns the witness version and program length if `s` is a valid mainnet segwit address. */
function segwit(s: string): { version: number; length: number } | null {
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return null;
  const a = s.toLowerCase();
  const pos = a.lastIndexOf("1");
  if (a.slice(0, pos) !== "bc" || a.length - pos - 1 < 7) return null;
  const data: number[] = [];
  for (const c of a.slice(pos + 1)) {
    const v = CHARSET.indexOf(c);
    if (v < 0) return null;
    data.push(v);
  }
  const hrp = [...a.slice(0, pos)].map((c) => c.charCodeAt(0));
  const expanded = [...hrp.map((c) => c >> 5), 0, ...hrp.map((c) => c & 31)];
  const pm = polymod([...expanded, ...data]);
  const version = data[0];
  const want = version === 0 ? 1 : 0x2bc830a3; // bech32 for v0, bech32m for v1+
  if (pm !== want) return null;
  // convert 5-bit groups (excluding version and checksum) to bytes
  let acc = 0,
    bits = 0,
    len = 0;
  for (const v of data.slice(1, -6)) {
    acc = (acc << 5) | v;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      len++;
    }
  }
  if (bits >= 5 || (acc & ((1 << bits) - 1)) !== 0) return null;
  return { version, length: len };
}

export function detect(input: string): Detected {
  const s = input.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(s)) {
    const mixed = s.slice(2) !== s.slice(2).toLowerCase() && s.slice(2) !== s.slice(2).toUpperCase();
    try {
      const cs = getAddress(s);
      if (mixed && cs !== s) return { kind: "invalid", reason: "checksum" };
      return { kind: "evm", address: cs };
    } catch {
      return { kind: "invalid", reason: "checksum" };
    }
  }
  if (/^(02|03)[0-9a-fA-F]{64}$/.test(s) || /^04[0-9a-fA-F]{128}$/.test(s)) return { kind: "btc", type: "p2pk", address: s.toLowerCase() };
  if (/^bc1/i.test(s)) {
    const w = segwit(s);
    if (!w) return { kind: "invalid", reason: "bech32 checksum" };
    const a = s.toLowerCase();
    if (w.version === 0 && w.length === 20) return { kind: "btc", type: "p2wpkh", address: a };
    if (w.version === 0 && w.length === 32) return { kind: "btc", type: "p2wsh", address: a };
    if (w.version === 1 && w.length === 32) return { kind: "btc", type: "p2tr", address: a };
    return { kind: "invalid", reason: "unsupported witness program" };
  }
  if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(s)) {
    const p = base58check(s);
    if (!p || p.length !== 21) return { kind: "invalid", reason: "base58 checksum" };
    if (p[0] === 0x00) return { kind: "btc", type: "p2pkh", address: s };
    if (p[0] === 0x05) return { kind: "btc", type: "p2sh", address: s };
    return { kind: "invalid", reason: "not a mainnet address" };
  }
  return { kind: "invalid", reason: "format" };
}
