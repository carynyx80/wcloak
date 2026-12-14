/**
 * Pure derivation of per-account state from that account's ordered vault events.
 * Rollback = delete events above the fork point, then fold again.
 */

export interface StoredEvent {
  name: string;
  txHash: string;
  logIndex: number;
  blockNumber: number;
  args: Record<string, string | number | boolean>;
}

export type ExitRowState = "pending" | "cancelled" | "superseded" | "executed";

export interface ExitRow {
  nonce: number;
  to: string;
  unlockAt: number;
  expiresAt: number;
  state: ExitRowState;
  txRequest: string;
  txFinal: string | null;
  cancelLeaf: number | null;
  requestBlock: number;
}

export interface AccountState {
  root: string | null;
  closed: boolean;
  updatedBlock: number;
  exits: ExitRow[];
}

const str = (v: unknown): string => String(v).toLowerCase();
const num = (v: unknown): number => Number(v);

export function foldAccount(events: StoredEvent[]): AccountState {
  const ordered = [...events].sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
  let root: string | null = null;
  let closed = false;
  let updatedBlock = 0;
  const exits = new Map<number, ExitRow>();

  for (const e of ordered) {
    const a = e.args;
    switch (e.name) {
      case "RootSet":
        root = str(a.root);
        break;
      case "RootRotated":
        root = str(a.newRoot);
        break;
      case "RootRetired":
        if (root !== null && root === str(a.root)) root = null;
        break;
      case "ExitRequested": {
        for (const x of exits.values()) if (x.state === "pending") x.state = "superseded";
        const nonce = num(a.nonce);
        exits.set(nonce, {
          nonce,
          to: str(a.to),
          unlockAt: num(a.unlockAt),
          expiresAt: num(a.expiresAt),
          state: "pending",
          txRequest: e.txHash,
          txFinal: null,
          cancelLeaf: null,
          requestBlock: e.blockNumber,
        });
        break;
      }
      case "ExitCancelled": {
        const x = exits.get(num(a.nonce));
        if (x && (a.wasPending === true || a.wasPending === "true")) {
          x.state = "cancelled";
          x.txFinal = e.txHash;
          x.cancelLeaf = num(a.leaf);
        }
        break;
      }
      case "ExitExecuted": {
        const x = exits.get(num(a.nonce));
        if (x) {
          x.state = "executed";
          x.txFinal = e.txHash;
        }
        closed = true;
        root = null;
        break;
      }
      default:
        continue; // Deposited, Withdrawn, transfers, announcements: no account-state effect
    }
    updatedBlock = Math.max(updatedBlock, e.blockNumber);
  }
  if (updatedBlock === 0 && ordered.length) updatedBlock = ordered[ordered.length - 1]!.blockNumber;
  return { root, closed, updatedBlock, exits: [...exits.values()].sort((x, y) => x.nonce - y.nonce) };
}

/** Time-dependent exit state as the contract reports it (exitState): 0 NONE, 1 LOCKED, 2 OPEN, 3 EXPIRED. */
export function liveExitState(x: Pick<ExitRow, "state" | "unlockAt" | "expiresAt">, nowSec: number): "none" | "locked" | "open" | "expired" {
  if (x.state !== "pending") return "none";
  if (nowSec < x.unlockAt) return "locked";
  if (nowSec < x.expiresAt) return "open";
  return "expired";
}

/** Rows for the append-only derived tables. */
export type DerivedRow =
  | { table: "keys_used"; root: string; leaf: number; action: number }
  | { table: "transfers"; kind: string; account: string | null; token: string; to: string | null; amount: string; ok: boolean }
  | { table: "router_events" }
  | { table: "key_announcements"; account: string; root: string }
  | {
      table: "credits_purchases";
      buyer: string;
      beneficiary: string;
      product: number;
      units: number;
      amount: string;
      validFrom: number;
      validUntil: number;
    }
  | { table: "tips"; sender: string; forAccount: string; amount: string }
  | { table: "buybacks"; ethIn: string; tokenOut: string; minOut: string };

export function derive(source: string, name: string, a: Record<string, string | number | boolean>): DerivedRow | null {
  if (source === "router") return { table: "router_events" };
  if (source === "credits") {
    // PriceSet / ownership events are kept in `events` only (prices are read from chain).
    if (name !== "CreditsPurchased") return null;
    return {
      table: "credits_purchases",
      buyer: str(a.buyer),
      beneficiary: str(a.beneficiary),
      product: num(a.product),
      units: num(a.units),
      amount: String(a.amount),
      validFrom: num(a.validFrom),
      validUntil: num(a.validUntil),
    };
  }
  if (source === "tipjar") {
    if (name === "Tipped") return { table: "tips", sender: str(a.from), forAccount: str(a.forAccount), amount: String(a.amount) };
    if (name === "BuybackBurned") return { table: "buybacks", ethIn: String(a.ethIn), tokenOut: String(a.tokenOut), minOut: String(a.minOut) };
    return null;
  }
  if (source === "keys") {
    return name === "RootAnnounced" ? { table: "key_announcements", account: str(a.account), root: str(a.root) } : null;
  }
  switch (name) {
    case "KeyUsed":
      return { table: "keys_used", root: str(a.root), leaf: num(a.leaf), action: num(a.action) };
    case "Deposited":
      return { table: "transfers", kind: "deposit", account: str(a.account), token: str(a.token), to: null, amount: String(a.amount), ok: true };
    case "Withdrawn":
      return { table: "transfers", kind: "withdraw", account: str(a.account), token: str(a.token), to: str(a.to), amount: String(a.amount), ok: true };
    case "ExitTransfer":
      return {
        table: "transfers",
        kind: "exit_transfer",
        account: str(a.account),
        token: str(a.token),
        to: str(a.to),
        amount: String(a.amount),
        ok: a.ok === true || a.ok === "true",
      };
    case "ClosedClaim":
      return { table: "transfers", kind: "closed_claim", account: str(a.account), token: str(a.token), to: str(a.to), amount: String(a.amount), ok: true };
    case "SurplusSwept":
      return { table: "transfers", kind: "surplus_swept", account: null, token: str(a.token), to: str(a.to), amount: String(a.amount), ok: true };
    default:
      return null;
  }
}

/** The account an event belongs to (vault + keys events carrying `account`). */
export function accountOf(args: Record<string, string | number | boolean>): string | null {
  return typeof args.account === "string" ? args.account.toLowerCase() : null;
}
