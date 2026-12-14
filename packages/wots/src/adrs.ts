import { ADRS_CHAIN, ADRS_LEAF_PK, ADRS_ROOT, ADRS_SECRET, ADRS_TREE_NODE } from './constants';

export interface AdrsFields {
  type: number;
  leaf?: number;
  chain?: number;
  step?: number;
  height?: number;
  index?: number;
}

function check(v: number): number {
  if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) throw new RangeError('ADRS field out of u32 range');
  return v;
}

/** 32-byte ADRS (§5.2): type|leaf|chain|step|height|index as u32 big-endian, then 8 zero bytes. */
export function adrs(f: AdrsFields): Uint8Array {
  return writeAdrs(new Uint8Array(32), 0, f);
}

/** Writes ADRS into out[off..off+32). */
export function writeAdrs(out: Uint8Array, off: number, f: AdrsFields): Uint8Array {
  const dv = new DataView(out.buffer, out.byteOffset + off, 32);
  dv.setUint32(0, check(f.type), false);
  dv.setUint32(4, check(f.leaf ?? 0), false);
  dv.setUint32(8, check(f.chain ?? 0), false);
  dv.setUint32(12, check(f.step ?? 0), false);
  dv.setUint32(16, check(f.height ?? 0), false);
  dv.setUint32(20, check(f.index ?? 0), false);
  dv.setUint32(24, 0, false);
  dv.setUint32(28, 0, false);
  return out;
}

/** ADRS as uint256: (type<<224)|(leaf<<192)|(chain<<160)|(step<<128)|(height<<96)|(index<<64). */
export function adrsToBigInt(f: AdrsFields): bigint {
  return (
    (BigInt(check(f.type)) << 224n) |
    (BigInt(check(f.leaf ?? 0)) << 192n) |
    (BigInt(check(f.chain ?? 0)) << 160n) |
    (BigInt(check(f.step ?? 0)) << 128n) |
    (BigInt(check(f.height ?? 0)) << 96n) |
    (BigInt(check(f.index ?? 0)) << 64n)
  );
}

export const AdrsType = {
  CHAIN: ADRS_CHAIN,
  LEAF_PK: ADRS_LEAF_PK,
  TREE_NODE: ADRS_TREE_NODE,
  ROOT: ADRS_ROOT,
  SECRET: ADRS_SECRET,
} as const;
