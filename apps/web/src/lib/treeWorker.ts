"use client";

import { buildTreeInWorker, type Seeds, type Tree } from "@qcloak/wots";

export type BuildRequest = Seeds | { M: Uint8Array; chainId: number; vault: Uint8Array | string; epoch: number };

/** Builds a tree in a fresh Web Worker; the worker is terminated afterwards. */
export async function buildInWorker(req: BuildRequest, onProgress?: (done: number, total: number) => void): Promise<Tree & { ms: number }> {
  const worker = new Worker(new URL("../workers/tree.worker.ts", import.meta.url), { type: "module" });
  try {
    return await buildTreeInWorker(worker, req, onProgress);
  } finally {
    worker.terminate();
  }
}
