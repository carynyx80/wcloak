import type { Seeds } from './seeds';
import type { Tree, ProgressFn } from './wots';
import type { WorkerRequest, WorkerResponse } from './worker-protocol';

interface WorkerLike {
  postMessage(msg: unknown, transfer?: Transferable[]): void;
  addEventListener(type: 'message', fn: (ev: MessageEvent) => void): void;
  removeEventListener(type: 'message', fn: (ev: MessageEvent) => void): void;
}

let nextId = 1;

/**
 * Main-thread helper: asks a `@qcloak/wots/worker` Worker to build a tree.
 *   const worker = new Worker(new URL('@qcloak/wots/worker', import.meta.url), { type: 'module' });
 *   const tree = await buildTreeInWorker(worker, seeds, (done, total) => setPct(done / total));
 */
export function buildTreeInWorker(
  worker: WorkerLike,
  req: Seeds | { M: Uint8Array | string; chainId: number; vault: Uint8Array | string; epoch: number },
  onProgress?: ProgressFn,
): Promise<Tree & { ms: number }> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const onMsg = (ev: MessageEvent) => {
      const m = ev.data as WorkerResponse;
      if (!m || m.id !== id) return;
      if (m.type === 'progress') onProgress?.(m.done, m.total);
      else {
        worker.removeEventListener('message', onMsg);
        if (m.type === 'done') resolve({ root: m.root, merkleRoot: m.merkleRoot, pubSeed: m.pubSeed, nodes: m.nodes, ms: m.ms });
        else reject(new Error(m.message));
      }
    };
    worker.addEventListener('message', onMsg);
    const msg: WorkerRequest = { type: 'build', id, ...req } as WorkerRequest;
    worker.postMessage(msg);
  });
}
