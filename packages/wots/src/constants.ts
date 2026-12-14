/** WOTS+ parameters (spec §5.1). Frozen at qcloak/v1. */
export const N = 32;
export const W = 16;
export const LEN1 = 64;
export const LEN2 = 3;
export const LEN = 67;
export const STEPS = 15;
export const H_TREE = 10;
export const LEAVES = 1024;
export const SIG_BYTES = 2500;
export const NODE_COUNT = 2 * LEAVES - 1; // 2047

/** ADRS types (§5.2). */
export const ADRS_CHAIN = 0;
export const ADRS_LEAF_PK = 1;
export const ADRS_TREE_NODE = 2;
export const ADRS_ROOT = 3;
export const ADRS_SECRET = 4;

/** Signature layout offsets (§5.6). */
export const OFF_LEAF = 0;
export const OFF_PUBSEED = 4;
export const OFF_CHAINS = 36;
export const OFF_AUTH = OFF_CHAINS + LEN * 32; // 2180
