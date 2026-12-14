import { apiUrl } from "@/env";
import { toSeconds, toWei } from "./units";

/** Error from the alerts / token API. `notConfigured` is set for 503 not_configured. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
  get notConfigured(): boolean {
    return this.status === 503 || this.code === "not_configured";
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  if (!apiUrl) throw new ApiError("not configured", 503, "not_configured");
  let r: Response;
  try {
    r = await fetch(`${apiUrl}${path}`, { ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new ApiError("network", 0, "network");
  }
  const j = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (!r.ok) {
    const code = typeof j?.error === "string" ? j.error : typeof j?.code === "string" ? j.code : undefined;
    const msg = typeof j?.message === "string" ? j.message : code ?? `HTTP ${r.status}`;
    throw new ApiError(msg, r.status, code);
  }
  return j as T;
}

/* ------------------------------------------------------------------ /v1/token */

export type ChannelAvailability = { webhook: boolean; telegram: boolean; email: boolean };
export type Buyback = { txHash: string | null; ethIn: bigint; tokenOut: bigint; time: bigint | null };
export type TokenInfo = {
  configured: boolean;
  prices: Partial<Record<1 | 2 | 3, bigint | null>>;
  totalBurned: bigint | null;
  /** Tokens burned by tip jar buybacks (all time), when the API reports it. */
  burnedViaTipJar: bigint | null;
  tipsWei: bigint | null;
  buybacks: Buyback[];
  channels: ChannelAvailability | null;
  watcher: { ok: boolean } | null;
};

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

/** Tolerant reader for the /v1/token payload. Unknown or missing fields become null. */
export function parseTokenInfo(raw: unknown): TokenInfo {
  const j = obj(raw);
  const p = obj(j.prices);
  const ch = j.channels ?? obj(j.watcher).channels;
  const chObj = ch && typeof ch === "object" ? obj(ch) : null;
  const avail = (v: unknown) => v === true || v === "ok" || v === "available" || obj(v).available === true;
  const w = j.watcher && typeof j.watcher === "object" ? obj(j.watcher) : null;
  return {
    configured: j.configured === true,
    prices: { 1: toWei(p["1"]), 2: toWei(p["2"]), 3: toWei(p["3"]) },
    totalBurned: toWei(j.totalBurned),
    burnedViaTipJar: toWei(j.burnedViaTipJar),
    tipsWei: toWei(j.tipsWei),
    buybacks: Array.isArray(j.buybacks)
      ? j.buybacks.map((b) => {
          const o = obj(b);
          return {
            txHash: typeof o.txHash === "string" ? o.txHash : typeof o.tx_hash === "string" ? o.tx_hash : null,
            ethIn: toWei(o.ethIn ?? o.eth_in) ?? 0n,
            tokenOut: toWei(o.tokenOut ?? o.token_out) ?? 0n,
            time: toSeconds(o.time ?? o.timestamp ?? o.at),
          };
        })
      : [],
    channels: chObj ? { webhook: avail(chObj.webhook), telegram: avail(chObj.telegram), email: avail(chObj.email) } : null,
    watcher: w ? { ok: w.ok === true || w.status === "ok" } : null,
  };
}

export async function getTokenInfo(): Promise<TokenInfo> {
  return parseTokenInfo(await call<unknown>("/v1/token"));
}

/* ------------------------------------------------------------------ /v1/entitlements/:address */

export type Entitlement = { active: boolean; paidUntil: bigint | null };
export type Entitlements = {
  exitWatch: Entitlement;
  relayPriority: Entitlement;
  scanSlots: { count: number; paidUntil: bigint[] };
};

export function parseEntitlements(raw: unknown, now: bigint): Entitlements {
  const j = obj(raw);
  const one = (v: unknown): Entitlement => {
    const o = obj(v);
    const pu = toSeconds(o.paidUntil);
    return { active: o.active === true || (pu !== null && now < pu), paidUntil: pu };
  };
  const s = obj(j.scanSlots);
  const until = Array.isArray(s.paidUntil) ? s.paidUntil.map(toSeconds).filter((x): x is bigint => x !== null) : [];
  const live = until.filter((t) => now < t).length;
  const count = typeof s.count === "number" && Number.isFinite(s.count) ? s.count : live;
  return { exitWatch: one(j.exitWatch), relayPriority: one(j.relayPriority), scanSlots: { count, paidUntil: until } };
}

export async function getEntitlements(account: string, now: bigint): Promise<Entitlements> {
  return parseEntitlements(await call<unknown>(`/v1/entitlements/${account}`), now);
}

/* ------------------------------------------------------------------ /v1/watch */

export type WatchChannel = { id: string | null; kind: string; target: string; pending: boolean };
export type WatchedAddress = { id: string | null; address: string; verdict: string | null };
export type WatchState = { channels: WatchChannel[]; watchlist: WatchedAddress[] };

export function parseWatch(raw: unknown): WatchState {
  const j = Array.isArray(raw) ? { channels: raw } : obj(raw);
  const list = Array.isArray(j.channels) ? j.channels : [];
  const channels = list
    .map((c): WatchChannel | null => {
      if (typeof c === "string") {
        const i = c.indexOf(":");
        return i > 0 ? { id: null, kind: c.slice(0, i), target: c.slice(i + 1), pending: false } : null;
      }
      const o = obj(c);
      const kind = typeof o.kind === "string" ? o.kind : typeof o.type === "string" ? o.type : null;
      if (!kind) return null;
      const target = typeof o.target === "string" ? o.target : typeof o.masked === "string" ? o.masked : "";
      const id = typeof o.id === "string" || typeof o.id === "number" ? String(o.id) : null;
      return { id, kind, target, pending: o.status === "pending" };
    })
    .filter((x): x is WatchChannel => x !== null);
  const wl = Array.isArray(j.watchlist) ? j.watchlist : Array.isArray(j.addresses) ? j.addresses : [];
  const watchlist = wl
    .map((a): WatchedAddress | null => {
      if (typeof a === "string") return { id: null, address: a, verdict: null };
      const o = obj(a);
      if (typeof o.address !== "string") return null;
      const v = o.lastVerdict ?? o.verdict;
      return { id: typeof o.id === "string" ? o.id : null, address: o.address, verdict: typeof v === "string" ? v : null };
    })
    .filter((x): x is WatchedAddress => x !== null);
  return { channels, watchlist };
}

export async function getWatch(account: string): Promise<WatchState> {
  return parseWatch(await call<unknown>(`/v1/watch/${account}`));
}

export type Signed = { message: string; signature: string };

export const watchApi = {
  subscribe: (b: Signed) => call<unknown>("/v1/watch/subscribe", { method: "POST", body: JSON.stringify(b) }),
  unsubscribe: (b: Signed) => call<unknown>("/v1/watch/unsubscribe", { method: "POST", body: JSON.stringify(b) }),
  addAddress: (b: Signed) => call<unknown>("/v1/watchlist", { method: "POST", body: JSON.stringify(b) }),
  removeAddress: (b: Signed) => call<unknown>("/v1/watchlist", { method: "DELETE", body: JSON.stringify(b) }),
  test: (b: Signed) => call<unknown>("/v1/watch/test", { method: "POST", body: JSON.stringify(b) }),
  telegramLink: async (account: string): Promise<{ code: string; url: string | null; bot: string | null }> => {
    const j = obj(await call<unknown>(`/v1/watch/telegram/link?account=${account}`));
    const code = typeof j.code === "string" ? j.code : "";
    if (!code) throw new ApiError("no code", 502);
    const botRaw = typeof j.bot === "string" ? j.bot : typeof j.botUsername === "string" ? j.botUsername : null;
    const bot = botRaw ? botRaw.replace(/^@/, "") : null;
    const given = typeof j.link === "string" && /^https:\/\/t\.me\//.test(j.link) ? j.link : typeof j.url === "string" && /^https:\/\/t\.me\//.test(j.url) ? j.url : typeof j.deepLink === "string" && /^https:\/\/t\.me\//.test(j.deepLink) ? j.deepLink : null;
    const url = given ?? (bot && /^[A-Za-z0-9_]{3,64}$/.test(bot) ? `https://t.me/${bot}?start=${encodeURIComponent(code)}` : null);
    return { code, url, bot };
  },
};
