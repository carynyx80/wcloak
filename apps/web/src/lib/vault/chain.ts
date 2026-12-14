import { createPublicClient, http, type Address, type Hex, type PublicClient } from "viem";
import { qcloakVaultAbi } from "@qcloak/abi";
import { activeChain, securityRpcs } from "@qcloak/config";

let cached: [PublicClient, PublicClient] | null = null;

/** Two independent clients for security reads (root, bitmap, exit state). */
export function securityClients(): [PublicClient, PublicClient] {
  if (!cached) {
    const [a, b] = securityRpcs(activeChain.id);
    cached = [
      createPublicClient({ chain: activeChain, transport: http(a, { retryCount: 1 }) }) as PublicClient,
      createPublicClient({ chain: activeChain, transport: http(b, { retryCount: 1 }) }) as PublicClient,
    ];
  }
  return cached;
}

export type ExitInfo = { to: Address; nonce: bigint; unlockAt: bigint; expiresAt: bigint };
/** 0 NONE, 1 LOCKED, 2 OPEN, 3 EXPIRED */
export type ExitStateCode = 0 | 1 | 2 | 3;

export type SecurityState = {
  block: bigint;
  root: Hex;
  closed: boolean;
  exitState: ExitStateCode;
  exit: ExitInfo;
  exitNonce: bigint;
  bitmap: [bigint, bigint, bigint, bigint];
};

const ZERO_ROOT = ("0x" + "00".repeat(32)) as Hex;

export function hasRoot(s: SecurityState) {
  return s.root !== ZERO_ROOT;
}

async function readOne(client: PublicClient, vault: Address, account: Address): Promise<SecurityState> {
  const block = await client.getBlockNumber();
  const c = { address: vault, abi: qcloakVaultAbi, blockNumber: block } as const;
  const [root, closed, es, exitNonce] = await Promise.all([
    client.readContract({ ...c, functionName: "rootOf", args: [account] }),
    client.readContract({ ...c, functionName: "closed", args: [account] }),
    client.readContract({ ...c, functionName: "exitState", args: [account] }),
    client.readContract({ ...c, functionName: "exitNonce", args: [account] }),
  ]);
  const [state, e] = es as readonly [number, { to: Address; nonce: bigint; unlockAt: bigint; expiresAt: bigint }];
  let bitmap: [bigint, bigint, bigint, bigint] = [0n, 0n, 0n, 0n];
  if (root !== ZERO_ROOT) {
    const words = await Promise.all(
      [0n, 1n, 2n, 3n].map((w) => client.readContract({ ...c, functionName: "usedBitmap", args: [root as Hex, w] })),
    );
    bitmap = words as [bigint, bigint, bigint, bigint];
  }
  return {
    block,
    root: root as Hex,
    closed: closed as boolean,
    exitState: state as ExitStateCode,
    exit: { to: e.to, nonce: BigInt(e.nonce), unlockAt: BigInt(e.unlockAt), expiresAt: BigInt(e.expiresAt) },
    exitNonce: BigInt(exitNonce as bigint),
    bitmap,
  };
}

function same(a: SecurityState, b: SecurityState) {
  return (
    a.root === b.root &&
    a.closed === b.closed &&
    a.exitState === b.exitState &&
    a.exit.nonce === b.exit.nonce &&
    a.exitNonce === b.exitNonce &&
    a.bitmap.every((w, i) => w === b.bitmap[i])
  );
}

export type SecurityRead = { state: SecurityState; agree: boolean; other: SecurityState | null; rpcErrors: number };

/**
 * Reads the account's security state from two RPCs. If they disagree, reads
 * once more (one may simply be a block behind); a persisting disagreement is
 * reported so the UI can block signing.
 */
export async function readSecurity(vault: Address, account: Address): Promise<SecurityRead> {
  const [ca, cb] = securityClients();
  for (let attempt = 0; attempt < 2; attempt++) {
    const [ra, rb] = await Promise.allSettled([readOne(ca, vault, account), readOne(cb, vault, account)]);
    if (ra.status === "rejected" && rb.status === "rejected") throw ra.reason;
    if (ra.status === "rejected" || rb.status === "rejected") {
      const ok = (ra.status === "fulfilled" ? ra.value : (rb as PromiseFulfilledResult<SecurityState>).value);
      return { state: ok, agree: false, other: null, rpcErrors: 1 };
    }
    if (same(ra.value, rb.value)) return { state: ra.value, agree: true, other: rb.value, rpcErrors: 0 };
    if (attempt === 1) return { state: ra.value, agree: false, other: rb.value, rpcErrors: 0 };
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("unreachable");
}

export function bitmapUsed(bitmap: readonly bigint[], leaf: number): boolean {
  return ((bitmap[leaf >> 8] >> BigInt(leaf & 255)) & 1n) === 1n;
}

export function bitmapCount(bitmap: readonly bigint[]): number {
  let n = 0;
  for (let w of bitmap) {
    while (w) {
      w &= w - 1n;
      n++;
    }
  }
  return n;
}

export function usedLeaves(bitmap: readonly bigint[]): number[] {
  const out: number[] = [];
  for (let l = 0; l < 1024; l++) if (bitmapUsed(bitmap, l)) out.push(l);
  return out;
}
