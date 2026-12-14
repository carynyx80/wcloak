import { keccak_256, keccakP } from '@noble/hashes/sha3';
import { isLE } from '@noble/hashes/utils';
import { concatBytes } from './bytes';

/** H(x) = Keccak-256 (Ethereum keccak256, not FIPS SHA3-256). */
export function H(...parts: Uint8Array[]): Uint8Array {
  return keccak_256(parts.length === 1 ? parts[0] : concatBytes(...parts));
}

export const keccak256 = (b: Uint8Array): Uint8Array => keccak_256(b);

const RATE = 136; // Keccak-256 rate in bytes

/**
 * Allocation-free Keccak-256 for single-block inputs (< 136 bytes), built on noble's audited
 * Keccak-f[1600] permutation. Inputs are written straight into the sponge state. All WOTS+ hot-path
 * inputs (64, 96 and 128 bytes) fit in one block. Falls back to keccak_256 on big-endian hosts.
 */
export class ShortHasher {
  readonly s32 = new Uint32Array(50);
  readonly s8 = new Uint8Array(this.s32.buffer);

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
    keccakP(this.s32, 24);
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
    const s8 = this.s8;
    const s32 = this.s32;
    // first step: x from caller
    for (let i = 0; i < 32; i++) s8[64 + i] = x[i];
    for (let s = from; s < from + count; s++) {
      if (s !== from) s8.copyWithin(64, 0, 32); // previous output -> x slot
      for (let i = 0; i < 64; i++) s8[i] = prefix[i];
      s8[47] = s;
      s8.fill(0, 96, 200);
      s8[96] = 0x01;
      s8[RATE - 1] = 0x80;
      keccakP(s32, 24);
    }
    for (let i = 0; i < 32; i++) x[i] = s8[i];
  }
}
