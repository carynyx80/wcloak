/**
 * Alert texts shared by the api (test alerts) and the watcher (exit + scan alerts).
 * Copy rules: calm, no dashes, no hype. Only for accounts that opted in to a channel.
 */
import type { AlertPayload } from "./schema.js";

export const CANCEL_URL = "https://www.qcloak.xyz/vault";
export const CANCEL_INSTRUCTION = "If this was not you, cancel now with your one time key.";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14 Dec 2026 18:05 UTC" (no dashes). */
export function utc(sec: number): string {
  const d = new Date(sec * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

export function exitAlert(x: { account: string; nonce: number; unlockAt: number; expiresAt: number; txRequest?: string }): AlertPayload {
  const text = [
    "Qcloak exit alert",
    `An exit was requested for vault account ${x.account}.`,
    `Exit nonce: ${x.nonce}`,
    `Unlocks: ${utc(x.unlockAt)}`,
    `Expires: ${utc(x.expiresAt)}`,
    `Cancel: ${CANCEL_URL}`,
    CANCEL_INSTRUCTION,
  ].join("\n");
  return {
    subject: "Qcloak exit alert: an exit was requested",
    text,
    json: {
      type: "exit_requested",
      account: x.account,
      nonce: x.nonce,
      unlockAt: x.unlockAt,
      unlockAtUtc: utc(x.unlockAt),
      expiresAt: x.expiresAt,
      expiresAtUtc: utc(x.expiresAt),
      txHash: x.txRequest ?? null,
      cancelUrl: CANCEL_URL,
      message: CANCEL_INSTRUCTION,
    },
  };
}

export function scanAlert(x: { account: string; address: string; kind: string; from: string; to: string; checkedAt: number }): AlertPayload {
  const text = [
    "Qcloak scan watch",
    `The exposure verdict of a watched ${x.kind === "btc" ? "Bitcoin" : "EVM"} address changed.`,
    `Address: ${x.address}`,
    `Before: ${x.from}`,
    `Now: ${x.to}`,
    `Checked: ${utc(x.checkedAt)}`,
    "Details: https://www.qcloak.xyz/scan",
  ].join("\n");
  return {
    subject: `Qcloak scan watch: verdict is now ${x.to}`,
    text,
    json: { type: "scan_verdict_changed", account: x.account, address: x.address, kind: x.kind, from: x.from, to: x.to, checkedAt: x.checkedAt },
  };
}

export function testAlert(x: { account: string; sentAt: number }): AlertPayload {
  const text = [
    "Qcloak test alert",
    `This channel will receive alerts for vault account ${x.account}.`,
    `Sent: ${utc(x.sentAt)}`,
    "Nothing to do.",
  ].join("\n");
  return { subject: "Qcloak test alert", text, json: { type: "test", account: x.account, sentAt: x.sentAt } };
}
