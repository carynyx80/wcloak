import { LEN, LEN1 } from './constants';
import { toBytes, type BytesLike } from './bytes';

/** Base-16 digits of a 32-byte digest plus the 3 checksum digits (§5.5). Returns 67 values in 0..15. */
export function digits(m: BytesLike): number[] {
  const b = toBytes(m, 32);
  const d = new Array<number>(LEN);
  let C = 0;
  for (let j = 0; j < 32; j++) {
    d[2 * j] = b[j] >> 4;
    d[2 * j + 1] = b[j] & 0x0f;
    C += 30 - d[2 * j] - d[2 * j + 1];
  }
  d[LEN1] = (C >> 8) & 0xf;
  d[LEN1 + 1] = (C >> 4) & 0xf;
  d[LEN1 + 2] = C & 0xf;
  return d;
}

/** C = Σ (15 − d[i]) over the 64 message digits (0..960). */
export function checksum(m: BytesLike): number {
  const d = digits(m);
  let C = 0;
  for (let i = 0; i < LEN1; i++) C += 15 - d[i];
  return C;
}
