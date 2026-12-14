/// <reference lib="webworker" />
/**
 * Builds a one-time key tree off the main thread and reports real progress.
 * Speaks the same message protocol as the shared library's worker helper.
 */
import { buildTree, deriveSeeds, type WorkerRequest, type WorkerResponse } from "@qcloak/wots";

const ctx = self as unknown as {
  postMessage(msg: WorkerResponse, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
};

ctx.onmessage = (ev) => {
  const msg = ev.data;
  const id = msg?.id;
  try {
    if (!msg || msg.type !== "build") throw new Error("unknown request");
    const seeds = "M" in msg ? deriveSeeds(msg.M, msg.chainId, msg.vault, msg.epoch) : { skSeed: msg.skSeed, pubSeed: msg.pubSeed };
    const t0 = performance.now();
    const tree = buildTree(seeds, (done, total) => ctx.postMessage({ type: "progress", id, done, total }), 8);
    const ms = performance.now() - t0;
    ctx.postMessage(
      { type: "done", id, root: tree.root, merkleRoot: tree.merkleRoot, pubSeed: tree.pubSeed, nodes: tree.nodes, ms },
      [tree.nodes.buffer as ArrayBuffer],
    );
  } catch (e) {
    ctx.postMessage({ type: "error", id, message: e instanceof Error ? e.message : String(e) });
  }
};
