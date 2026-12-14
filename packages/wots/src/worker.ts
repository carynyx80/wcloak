/**
 * Web Worker entry: builds a WOTS+ tree off the main thread.
 *   const w = new Worker(new URL('@qcloak/wots/worker', import.meta.url), { type: 'module' });
 *   w.postMessage({ type: 'build', skSeed, pubSeed });   // or { type: 'build', M, chainId, vault, epoch }
 * Posts {type:'progress', done, total} (total = 1024 leaves) and finally {type:'done', root, merkleRoot, pubSeed, nodes, ms}.
 * See buildTreeInWorker() in the main entry for a promise wrapper.
 */
import { deriveSeeds } from './seeds';
import { buildTree } from './wots';
import type { WorkerRequest, WorkerResponse } from './worker-protocol';

const ctx = self as unknown as {
  postMessage(msg: WorkerResponse, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
};

ctx.onmessage = (ev) => {
  const msg = ev.data;
  const id = msg?.id;
  try {
    if (!msg || msg.type !== 'build') throw new Error('unknown request');
    const seeds = 'M' in msg ? deriveSeeds(msg.M, msg.chainId, msg.vault, msg.epoch) : { skSeed: msg.skSeed, pubSeed: msg.pubSeed };
    const t0 = performance.now();
    const tree = buildTree(seeds, (done, total) => ctx.postMessage({ type: 'progress', id, done, total }), 8);
    const ms = performance.now() - t0;
    ctx.postMessage(
      { type: 'done', id, root: tree.root, merkleRoot: tree.merkleRoot, pubSeed: tree.pubSeed, nodes: tree.nodes, ms },
      [tree.nodes.buffer as ArrayBuffer],
    );
  } catch (e) {
    ctx.postMessage({ type: 'error', id, message: e instanceof Error ? e.message : String(e) });
  }
};
