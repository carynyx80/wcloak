/**
 * EIP-191 personal_sign authorisation for alert subscriptions (docs/token/spec.md):
 *
 *   Qcloak alerts
 *   action: <action>
 *   account: <0x…>
 *   channel: <kind>:<target>
 *   nonce: <random>
 *   issued: <ISO time>
 *
 * Valid for 10 minutes after `issued`; each nonce can be used once (stored in watch_nonces).
 */
import { watchNonces, type Db } from "@qcloak/db";
import { lt } from "drizzle-orm";
import { isAddress, verifyMessage, type Hex } from "viem";
import { z } from "zod";

export const MESSAGE_TTL_MS = 10 * 60_000;
/** Tolerated clock skew for an `issued` time in the future. */
export const FUTURE_SKEW_MS = 2 * 60_000;

export const ACTIONS = [
  "subscribe-exit-watch",
  "unsubscribe-exit-watch",
  "add-watch-address",
  "remove-watch-address",
  "send-test-alert",
] as const;
export type Action = (typeof ACTIONS)[number];

export interface AlertMessage {
  action: Action;
  account: `0x${string}`;
  channel: { kind: string; target: string };
  nonce: string;
  issued: number;
}

export const signedBody = z
  .object({
    message: z.string().min(1).max(4096),
    signature: z.string().regex(/^0x[0-9a-fA-F]{2,2000}$/, "signature must be 0x-prefixed hex"),
  })
  .strict();

const KEYS = ["action", "account", "channel", "nonce", "issued"] as const;

/** Strict parser; returns null when the text is not exactly the expected six lines. */
export function parseAlertMessage(text: string): AlertMessage | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.length !== 6 || lines[0] !== "Qcloak alerts") return null;
  const v: Record<string, string> = {};
  for (let i = 0; i < KEYS.length; i++) {
    const prefix = `${KEYS[i]}: `;
    const line = lines[i + 1]!;
    if (!line.startsWith(prefix)) return null;
    v[KEYS[i]!] = line.slice(prefix.length).trim();
  }
  if (!(ACTIONS as readonly string[]).includes(v.action!)) return null;
  if (!isAddress(v.account!, { strict: false })) return null;
  const sep = v.channel!.indexOf(":");
  if (sep <= 0) return null;
  const kind = v.channel!.slice(0, sep).trim().toLowerCase();
  const target = v.channel!.slice(sep + 1).trim();
  if (!/^[a-z]{1,16}$/.test(kind) || target.length > 2048) return null;
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(v.nonce!)) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/.test(v.issued!)) return null;
  const issued = Date.parse(v.issued!);
  if (!Number.isFinite(issued)) return null;
  return { action: v.action as Action, account: v.account!.toLowerCase() as `0x${string}`, channel: { kind, target }, nonce: v.nonce!, issued };
}

export type VerifyResult = { ok: true; msg: AlertMessage } | { ok: false; status: number; error: string; message: string };

/**
 * Parses, checks action + freshness, verifies the signature against `account`, then consumes the nonce.
 * The nonce is consumed only after a valid signature, so garbage cannot burn other people's nonces.
 */
export async function verifySignedRequest(db: Db, body: unknown, allowed: readonly Action[], nowMs: number): Promise<VerifyResult> {
  const b = signedBody.safeParse(body);
  if (!b.success) return { ok: false, status: 400, error: "invalid_body", message: "Expected {message, signature}." };
  const msg = parseAlertMessage(b.data.message);
  if (!msg) return { ok: false, status: 400, error: "invalid_message", message: "The signed message does not have the expected format." };
  if (!allowed.includes(msg.action)) return { ok: false, status: 400, error: "wrong_action", message: `This endpoint expects action ${allowed.join(" or ")}.` };
  if (msg.issued > nowMs + FUTURE_SKEW_MS) return { ok: false, status: 401, error: "invalid_issued", message: "The message was issued in the future; check your clock." };
  if (nowMs - msg.issued > MESSAGE_TTL_MS) return { ok: false, status: 401, error: "expired", message: "The signed message is older than 10 minutes; sign a new one." };
  let valid = false;
  try {
    valid = await verifyMessage({ address: msg.account, message: b.data.message, signature: b.data.signature as Hex });
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, status: 401, error: "bad_signature", message: "The signature does not match the account in the message." };
  const used = await db
    .insert(watchNonces)
    .values({ nonce: msg.nonce, account: msg.account, action: msg.action, usedAt: new Date(nowMs) })
    .onConflictDoNothing()
    .returning({ nonce: watchNonces.nonce });
  if (!used.length) return { ok: false, status: 409, error: "nonce_used", message: "This signed message was already used; sign a new one." };
  return { ok: true, msg };
}

/** Nonces only need to outlive the 10 minute validity window; keep a day. */
export async function pruneNonces(db: Db, nowMs: number): Promise<void> {
  await db.delete(watchNonces).where(lt(watchNonces.usedAt, new Date(nowMs - 24 * 3600_000)));
}
