import { ascii, concatBytes, toBytes, u256be, u32be, type BytesLike } from './bytes';
import { H } from './hash';

export interface Seeds {
  skSeed: Uint8Array;
  pubSeed: Uint8Array;
}

const SK_TAG = ascii('qcloak/v1/sk-seed');
const PUB_TAG = ascii('qcloak/v1/pub-seed');

/** ctx = u256(chainId) ‖ vault (20 bytes) ‖ u32(epoch) — 56 bytes (§5.3). */
export function ctxBytes(chainId: number | bigint, vault: BytesLike, epoch: number): Uint8Array {
  return concatBytes(u256be(chainId), toBytes(vault, 20), u32be(epoch));
}

/** skSeed = H("qcloak/v1/sk-seed" ‖ M ‖ ctx), pubSeed = H("qcloak/v1/pub-seed" ‖ M ‖ ctx). */
export function deriveSeeds(M: BytesLike, chainId: number | bigint, vault: BytesLike, epoch: number): Seeds {
  const m = toBytes(M, 32);
  const ctx = ctxBytes(chainId, vault, epoch);
  return { skSeed: H(SK_TAG, m, ctx), pubSeed: H(PUB_TAG, m, ctx) };
}
