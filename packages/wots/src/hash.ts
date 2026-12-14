import { keccak_256, keccakP } from '@noble/hashes/sha3';
import { isLE } from '@noble/hashes/utils';
import { concatBytes } from './bytes';
import { keccakF1600 } from './keccakf';

/** H(x) = Keccak-256 (Ethereum keccak256, not FIPS SHA3-256). */
export function H(...parts: Uint8Array[]): Uint8Array {
  return keccak_256(parts.length === 1 ? parts[0] : concatBytes(...parts));
}

export const keccak256 = (b: Uint8Array): Uint8Array => keccak_256(b);

const RATE = 136; // Keccak-256 rate in bytes

/**
 * Permutation used on the hot path: the unrolled keccakF1600 (src/keccakf.ts, ~5x faster than noble's
 * loop form) if it agrees with noble's audited keccakP on a self-test state at load time, else noble's.
 */
export const permute: (s: Uint32Array) => void = (() => {
  const a = new Uint32Array(50);
  const b = new Uint32Array(50);
  for (let i = 0; i < 50; i++) a[i] = b[i] = (Math.imul(i + 1, 0x9e3779b1) ^ (i << 7)) >>> 0;
  for (let k = 0; k < 3; k++) {
    keccakP(a, 24);
    keccakF1600(b);
  }
  for (let i = 0; i < 50; i++) if (a[i] !== b[i]) return (s: Uint32Array) => keccakP(s, 24);
  return keccakF1600;
})();

/**
 * Allocation-free Keccak-256 for single-block inputs (< 136 bytes), built on noble's audited
 * Keccak-f[1600] permutation. Inputs are written straight into the sponge state. All WOTS+ hot-path
 * inputs (64, 96 and 128 bytes) fit in one block. Falls back to keccak_256 on big-endian hosts.
 */
export class ShortHasher {
  readonly s32 = new Uint32Array(50);
  readonly s8 = new Uint8Array(this.s32.buffer);
  private readonly p32 = new Uint32Array(16);
  private readonly p8 = new Uint8Array(this.p32.buffer);

  /** keccak256(inp[0..len)) written to out[outOff..outOff+32). */
  hash(inp: Uint8Array, len: number, out: Uint8Array, outOff = 0): void {
    if (!isLE || len >= RATE) {
      out.set(keccak_256(inp.subarray(0, len)), outOff);
      return;
    }
    const s8 = this.s8;
    for (let i = 0; i < len; i++) s8[i] = inp[i];
    s8.fill(0, len, 200);
    s8[len] = 0x01;
    s8[RATE - 1] |= 0x80;
    permute(this.s32);
    for (let i = 0; i < 32; i++) out[outOff + i] = s8[i];
  }

  /**
   * Chain iteration with prefix = pubSeed ‖ ADRS (64 bytes, mutated: step byte at 47) and x (32 bytes):
   * for s = from..from+count-1: x = H(pubSeed ‖ ADRS(step=s) ‖ x). Result written into x.
   * Steps are < 16 so only the lowest byte of the step field (ADRS byte 15 => prefix byte 47) changes.
   */
  chain(prefix: Uint8Array, x: Uint8Array, from: number, count: number): void {
    if (count === 0) return;
    if (!isLE) {
      const buf = new Uint8Array(96);
      buf.set(prefix, 0);
      buf.set(x, 64);
      for (let s = from; s < from + count; s++) {
        buf[47] = s;
        buf.set(keccak_256(buf), 64);
      }
      x.set(buf.subarray(64, 96));
      return;
    }
    // Word-level fast path (little-endian host): state words 0..15 = prefix, 16..23 = x,
    // word 24 = 0x01 pad, word 33 = 0x80 << 24 (byte 135), all other words 0.
    const s8 = this.s8;
    const s32 = this.s32;
    const p32 = this.p32;
    for (let i = 0; i < 64; i++) this.p8[i] = prefix[i];
    for (let i = 0; i < 32; i++) s8[i] = x[i]; // x placed where the output lands, moved below
    for (let s = from; s < from + count; s++) {
      for (let i = 0; i < 8; i++) s32[16 + i] = s32[i];
      for (let i = 0; i < 16; i++) s32[i] = p32[i];
      s32[11] = s << 24; // ADRS step field (bytes 44..47 big-endian, step < 16)
      s32[24] = 1;
      for (let i = 25; i < 50; i++) s32[i] = 0;
      s32[33] = 0x80000000;
      permute(s32);
    }
    for (let i = 0; i < 32; i++) x[i] = s8[i];
  }
}
