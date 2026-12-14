import { brand } from "@qcloak/config";
import { detect } from "@/lib/scan/detect";

/**
 * EIP-191 (personal_sign) messages that authorise alert subscriptions.
 * Format (fixed by the API spec, one field per line):
 *
 *   <brand> alerts
 *   action: <action>
 *   account: <0x…>
 *   channel: <kind>:<target>
 *   nonce: <random>
 *   issued: <ISO time>
 */

export const ALERT_ACTIONS = [
  "subscribe-exit-watch",
  "unsubscribe-exit-watch",
  "add-watch-address",
  "remove-watch-address",
  "send-test-alert",
] as const;
export type AlertAction = (typeof ALERT_ACTIONS)[number];

export const CHANNEL_KINDS = ["webhook", "telegram", "email", "address", "all"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

/** Messages are accepted for 10 minutes after `issued`. */
export const MESSAGE_TTL_MS = 10 * 60 * 1000;

export type AlertMessage = {
  action: AlertAction;
  account: `0x${string}`;
  channel: { kind: ChannelKind; target: string };
  nonce: string;
  issued: string;
};

export const messageHeader = `${brand.name} alerts`;

export function buildAlertMessage(m: AlertMessage): string {
  if (/[\r\n]/.test(m.channel.target) || /[\r\n]/.test(m.nonce)) throw new Error("Line breaks are not allowed in a message field.");
  return [
    messageHeader,
    `action: ${m.action}`,
    `account: ${m.account}`,
    `channel: ${m.channel.kind}:${m.channel.target}`,
    `nonce: ${m.nonce}`,
    `issued: ${m.issued}`,
  ].join("\n");
}

/** Strict parser: exact header, exact field order, known action and kind, valid account and time. */
export function parseAlertMessage(text: string): AlertMessage | null {
  const lines = text.split("\n");
  if (lines.length !== 6 || lines[0] !== messageHeader) return null;
  const keys = ["action", "account", "channel", "nonce", "issued"] as const;
  const v: Record<string, string> = {};
  for (let i = 0; i < keys.length; i++) {
    const prefix = `${keys[i]}: `;
    const line = lines[i + 1];
    if (!line.startsWith(prefix)) return null;
    v[keys[i]] = line.slice(prefix.length);
  }
  if (!(ALERT_ACTIONS as readonly string[]).includes(v.action)) return null;
  if (!/^0x[0-9a-fA-F]{40}$/.test(v.account)) return null;
  const sep = v.channel.indexOf(":");
  if (sep < 1) return null;
  const kind = v.channel.slice(0, sep);
  const target = v.channel.slice(sep + 1);
  if (!(CHANNEL_KINDS as readonly string[]).includes(kind)) return null;
  if (!/^[0-9a-zA-Z]{8,128}$/.test(v.nonce)) return null;
  if (Number.isNaN(Date.parse(v.issued))) return null;
  return {
    action: v.action as AlertAction,
    account: v.account as `0x${string}`,
    channel: { kind: kind as ChannelKind, target },
    nonce: v.nonce,
    issued: v.issued,
  };
}

/** 128 random bits as hex. */
export function newNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function isFresh(issued: string, now: number = Date.now()): boolean {
  const t = Date.parse(issued);
  return !Number.isNaN(t) && t <= now + 60_000 && now - t < MESSAGE_TTL_MS;
}

/** Convenience: a fresh message for the given action, ready to sign. */
export function alertMessage(action: AlertAction, account: `0x${string}`, kind: ChannelKind, target: string, now: Date = new Date()): string {
  return buildAlertMessage({ action, account, channel: { kind, target }, nonce: newNonce(), issued: now.toISOString() });
}

/* ------------------------------------------------------------------ channel target validation */

export function isHttpsUrl(s: string): boolean {
  const t = s.trim();
  if (t.length > 2048 || /\s/.test(t)) return false;
  try {
    const u = new URL(t);
    return u.protocol === "https:" && !!u.hostname && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function isEmail(s: string): boolean {
  const t = s.trim();
  return t.length <= 254 && /^[^\s@:]+@[^\s@:]+\.[^\s@:]{2,}$/.test(t);
}

/** Bitcoin or EVM address suitable for the scan watchlist (raw public keys are not addresses). */
export function watchAddress(s: string): string | null {
  const d = detect(s.trim());
  if (d.kind === "evm") return d.address;
  if (d.kind === "btc" && d.type !== "p2pk") return d.address;
  return null;
}
