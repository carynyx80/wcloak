/** Messages for `@qcloak/wots/worker`. */
export type WorkerRequest =
  | { type: 'build'; id?: number; skSeed: Uint8Array; pubSeed: Uint8Array }
  | { type: 'build'; id?: number; M: Uint8Array | string; chainId: number; vault: Uint8Array | string; epoch: number };

export type WorkerResponse =
  | { type: 'progress'; id?: number; done: number; total: number }
  | {
      type: 'done';
      id?: number;
      root: Uint8Array;
      merkleRoot: Uint8Array;
      pubSeed: Uint8Array;
      /** 2047 × 32 bytes; buffer is transferred */
      nodes: Uint8Array;
      ms: number;
    }
  | { type: 'error'; id?: number; message: string };
