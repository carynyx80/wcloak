import { bytesToHex as nobleToHex, hexToBytes as nobleFromHex, concatBytes } from '@noble/hashes/utils';

export type Hex = `0x${string}`;
export type BytesLike = Uint8Array | Hex | string;

export { concatBytes };

/** Lowercase 0x-prefixed hex. */
export function toHex(b: Uint8Array): Hex {
  return `0x${nobleToHex(b)}`;
}

/** Accepts Uint8Array or hex (with/without 0x). Returns a Uint8Array (copy for hex input, same object for bytes). */
export function toBytes(x: BytesLike, expectedLength?: number): Uint8Array {
  let b: Uint8Array;
  if (x instanceof Uint8Array) b = x;
  else if (typeof x === 'string') {
    const s = x.startsWith('0x') || x.startsWith('0X') ? x.slice(2) : x;
    if (s.length % 2 !== 0) throw new Error('hex string has odd length');
    b = nobleFromHex(s);
  } else throw new TypeError('expected Uint8Array or hex string');
  if (expectedLength !== undefined && b.length !== expectedLength) {
    throw new Error(`expected ${expectedLength} bytes, got ${b.length}`);
  }
  return b;
}

export function u32be(x: number): Uint8Array {
  if (!Number.isInteger(x) || x < 0 || x > 0xffffffff) throw new RangeError('u32 out of range');
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, x, false);
  return out;
}

export function u256be(x: bigint | number): Uint8Array {
  let v = BigInt(x);
  if (v < 0n || v >= 1n << 256n) throw new RangeError('u256 out of range');
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

const utf8 = new TextEncoder();
export function ascii(s: string): Uint8Array {
  return utf8.encode(s);
}
