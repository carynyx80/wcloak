import { keccak_256 } from '@noble/hashes/sha3';
import {
  ADRS_CHAIN,
  ADRS_LEAF_PK,
  ADRS_ROOT,
  ADRS_SECRET,
  ADRS_TREE_NODE,
  H_TREE,
  LEAVES,
  LEN,
  NODE_COUNT,
  OFF_AUTH,
  OFF_CHAINS,
  OFF_PUBSEED,
  SIG_BYTES,
  STEPS,
} from './constants';
import { bytesEqual, toBytes, type BytesLike } from './bytes';
import { digits } from './digits';
import { ShortHasher } from './hash';
import type { Seeds } from './seeds';

/**
 * A built key tree. `nodes` holds all 2047 tree nodes, 32 bytes each, contiguous:
 * level 0 (the 1024 leaf public keys pkLeaf(0..1023)), then level 1 (512 nodes), …, level 10 (merkleRoot).
 */
export interface Tree {
  /** Account root H(pubSeed ‖ ADRS(3) ‖ merkleRoot) — what the vault stores. */
  root: Uint8Array;
  merkleRoot: Uint8Array;
  pubSeed: Uint8Array;
  /** 2047 × 32 bytes. */
  nodes: Uint8Array;
}

export type ProgressFn = (done: number, total: number) => void;

function putU32(b: Uint8Array, off: number, v: number): void {
  b[off] = v >>> 24;
  b[off + 1] = (v >>> 16) & 0xff;
  b[off + 2] = (v >>> 8) & 0xff;
  b[off + 3] = v & 0xff;
}

/** Byte offset of node(h, i) inside Tree.nodes. */
export function nodeOffset(h: number, i: number): number {
  if (h < 0 || h > H_TREE || i < 0 || i >= LEAVES >> h) throw new RangeError('node out of range');
  return (2 * LEAVES - (2 * LEAVES >> h) + i) * 32;
}

/** node(h, i) (copy). node(0, i) = pkLeaf(i); node(10, 0) = merkleRoot. */
export function getNode(tree: Pick<Tree, 'nodes'>, h: number, i: number): Uint8Array {
  const o = nodeOffset(h, i);
  return tree.nodes.slice(o, o + 32);
}

/** Auth path for a leaf: auth[h] = node(h, (leaf >> h) ^ 1), h = 0..9. */
export function authPath(tree: Pick<Tree, 'nodes'>, leaf: number): Uint8Array[] {
  checkLeaf(leaf);
  const out: Uint8Array[] = [];
  for (let h = 0; h < H_TREE; h++) out.push(getNode(tree, h, (leaf >> h) ^ 1));
  return out;
}

function checkLeaf(leaf: number): void {
  if (!Number.isInteger(leaf) || leaf < 0 || leaf >= LEAVES) throw new RangeError('leaf out of range 0..1023');
}

/** Reusable scratch state; one per thread. */
class Ctx {
  readonly h = new ShortHasher();
  readonly sec = new Uint8Array(64); // skSeed ‖ ADRS(type=4, leaf, chain)
  readonly pre = new Uint8Array(64); // pubSeed ‖ ADRS(type=0, leaf, chain, step)
  readonly x = new Uint8Array(32);
  readonly leafBuf = new Uint8Array(64 + LEN * 32); // pubSeed ‖ ADRS(1, leaf) ‖ e_0..e_66 (2208)
  readonly nodeBuf = new Uint8Array(128); // pubSeed ‖ ADRS(2,h,i) ‖ L ‖ R

  constructor(skSeed: Uint8Array | null, pubSeed: Uint8Array) {
    if (skSeed) this.sec.set(skSeed, 0);
    this.pre.set(pubSeed, 0);
    this.leafBuf.set(pubSeed, 0);
    this.nodeBuf.set(pubSeed, 0);
    // fixed ADRS type bytes
    putU32(this.sec, 32, ADRS_SECRET);
    putU32(this.pre, 32, ADRS_CHAIN);
    putU32(this.leafBuf, 32, ADRS_LEAF_PK);
    putU32(this.nodeBuf, 32, ADRS_TREE_NODE);
  }

  /** x := sk(leaf, c) */
  secret(leaf: number, c: number): void {
    putU32(this.sec, 36, leaf);
    putU32(this.sec, 40, c);
    this.h.hash(this.sec, 64, this.x, 0);
  }

  /** x := chain(x, leaf, c, from, count) */
  chain(leaf: number, c: number, from: number, count: number): void {
    putU32(this.pre, 36, leaf);
    putU32(this.pre, 40, c);
    this.h.chain(this.pre, this.x, from, count);
  }

  /** pkLeaf from the chain ends already placed in leafBuf. */
  leafPk(leaf: number, out: Uint8Array, outOff: number): void {
    putU32(this.leafBuf, 36, leaf);
    out.set(keccak_256(this.leafBuf), outOff);
  }

  /** out[outOff..] := H(pubSeed ‖ ADRS(2, height=h, index=i) ‖ L ‖ R) with L, R taken from src. */
  node(h: number, i: number, src: Uint8Array, lOff: number, rOff: number, out: Uint8Array, outOff: number): void {
    const b = this.nodeBuf;
    putU32(b, 48, h);
    putU32(b, 52, i);
    for (let k = 0; k < 32; k++) {
      b[64 + k] = src[lOff + k];
      b[96 + k] = src[rOff + k];
    }
    this.h.hash(b, 128, out, outOff);
  }

  /** H(pubSeed ‖ ADRS(3) ‖ merkleRoot) */
  accountRoot(pubSeed: Uint8Array, merkleRoot: Uint8Array): Uint8Array {
    const b = new Uint8Array(96);
    b.set(pubSeed, 0);
    putU32(b, 32, ADRS_ROOT);
    b.set(merkleRoot, 64);
    const out = new Uint8Array(32);
    this.h.hash(b, 96, out, 0);
    return out;
  }
}

/** Account root from pubSeed and merkleRoot. */
export function accountRoot(pubSeed: BytesLike, merkleRoot: BytesLike): Uint8Array {
  const ps = toBytes(pubSeed, 32);
  return new Ctx(null, ps).accountRoot(ps, toBytes(merkleRoot, 32));
}

/** pkLeaf(leaf) computed from scratch (67 × 16 hashes + 1). */
export function pkLeaf(seeds: Seeds, leaf: number): Uint8Array {
  checkLeaf(leaf);
  const c = new Ctx(seeds.skSeed, seeds.pubSeed);
  const out = new Uint8Array(32);
  computeLeaf(c, leaf, out, 0);
  return out;
}

function computeLeaf(c: Ctx, leaf: number, out: Uint8Array, outOff: number): void {
  for (let ch = 0; ch < LEN; ch++) {
    c.secret(leaf, ch);
    c.chain(leaf, ch, 0, STEPS);
    c.leafBuf.set(c.x, 64 + ch * 32);
  }
  c.leafPk(leaf, out, outOff);
}

/**
 * Builds the full tree (§5.4): 1,024 leaves × 67 chains × 15 steps + secrets + leaf compressions + 1,023 nodes.
 * Synchronous; run it in a Web Worker in the browser (see `@qcloak/wots/worker`).
 * onProgress(done, total) is called after every `progressEvery` leaves (total = 1024) and once at the end.
 */
export function buildTree(seeds: Seeds, onProgress?: ProgressFn, progressEvery = 8): Tree {
  const skSeed = toBytes(seeds.skSeed, 32);
  const pubSeed = toBytes(seeds.pubSeed, 32);
  const c = new Ctx(skSeed, pubSeed);
  const nodes = new Uint8Array(NODE_COUNT * 32);
  for (let leaf = 0; leaf < LEAVES; leaf++) {
    computeLeaf(c, leaf, nodes, leaf * 32);
    if (onProgress && ((leaf + 1) % progressEvery === 0) && leaf + 1 < LEAVES) onProgress(leaf + 1, LEAVES);
  }
  let prev = 0; // byte offset of level h-1
  for (let h = 1; h <= H_TREE; h++) {
    const cur = nodeOffset(h, 0);
    const width = LEAVES >> h;
    for (let i = 0; i < width; i++) {
      c.node(h, i, nodes, prev + 64 * i, prev + 64 * i + 32, nodes, cur + 32 * i);
    }
    prev = cur;
  }
  const merkleRoot = nodes.slice(nodeOffset(H_TREE, 0), nodeOffset(H_TREE, 0) + 32);
  const root = c.accountRoot(pubSeed, merkleRoot);
  onProgress?.(LEAVES, LEAVES);
  return { root, merkleRoot, pubSeed: pubSeed.slice(), nodes };
}

/** Rebuilds a Tree object from persisted nodes (2047×32 bytes) and pubSeed, re-deriving merkleRoot and root. */
export function treeFromNodes(pubSeed: BytesLike, nodes: Uint8Array): Tree {
  const ps = toBytes(pubSeed, 32);
  if (nodes.length !== NODE_COUNT * 32) throw new Error('nodes must be 2047 × 32 bytes');
  const merkleRoot = nodes.slice(nodeOffset(H_TREE, 0), nodeOffset(H_TREE, 0) + 32);
  return { root: accountRoot(ps, merkleRoot), merkleRoot, pubSeed: ps.slice(), nodes };
}

/**
 * Pure WOTS+ signing (§5.6). Does NOT enforce one-time use — use createSigner() for that.
 * Needs only the persisted tree nodes (for the auth path) and skSeed (for this leaf's chains).
 */
export function sign(tree: Pick<Tree, 'nodes' | 'pubSeed'>, skSeed: BytesLike, leaf: number, m: BytesLike): Uint8Array {
  checkLeaf(leaf);
  const d = digits(m);
  const c = new Ctx(toBytes(skSeed, 32), toBytes(tree.pubSeed, 32));
  const sig = new Uint8Array(SIG_BYTES);
  putU32(sig, 0, leaf);
  sig.set(tree.pubSeed, OFF_PUBSEED);
  for (let ch = 0; ch < LEN; ch++) {
    c.secret(leaf, ch);
    c.chain(leaf, ch, 0, d[ch]);
    sig.set(c.x, OFF_CHAINS + 32 * ch);
  }
  for (let h = 0; h < H_TREE; h++) {
    const o = nodeOffset(h, (leaf >> h) ^ 1);
    sig.set(tree.nodes.subarray(o, o + 32), OFF_AUTH + 32 * h);
  }
  return sig;
}

/** WOTS+ verification (§5.7). Never throws: malformed input returns false. */
export function verify(m: BytesLike, root: BytesLike, leaf: number, sig: BytesLike): boolean {
  try {
    const s = toBytes(sig);
    const mb = toBytes(m);
    const rb = toBytes(root);
    if (s.length !== SIG_BYTES || mb.length !== 32 || rb.length !== 32) return false;
    if (!Number.isInteger(leaf) || leaf < 0 || leaf >= LEAVES) return false;
    const hdr = ((s[0] << 24) | (s[1] << 16) | (s[2] << 8) | s[3]) >>> 0;
    if (hdr !== leaf) return false;
    const pubSeed = s.slice(OFF_PUBSEED, OFF_PUBSEED + 32);
    const d = digits(mb);
    const c = new Ctx(null, pubSeed);
    for (let ch = 0; ch < LEN; ch++) {
      c.x.set(s.subarray(OFF_CHAINS + 32 * ch, OFF_CHAINS + 32 * ch + 32));
      c.chain(leaf, ch, d[ch], STEPS - d[ch]);
      c.leafBuf.set(c.x, 64 + ch * 32);
    }
    const x = new Uint8Array(32);
    c.leafPk(leaf, x, 0);
    // scratch: [x | auth] arranged per side
    const pair = new Uint8Array(64);
    let idx = leaf;
    for (let h = 0; h < H_TREE; h++) {
      const a = s.subarray(OFF_AUTH + 32 * h, OFF_AUTH + 32 * h + 32);
      if ((idx & 1) === 0) {
        pair.set(x, 0);
        pair.set(a, 32);
      } else {
        pair.set(a, 0);
        pair.set(x, 32);
      }
      c.node(h + 1, idx >> 1, pair, 0, 32, x, 0);
      idx >>>= 1;
    }
    return bytesEqual(c.accountRoot(pubSeed, x), rb);
  } catch {
    return false;
  }
}
