import { formatUnits } from "viem";
import { PRODUCT_UNIT_SECONDS } from "@qcloak/config";

/** One unit of any product: 30 days, in seconds (the credits contract UNIT). */
export const UNIT = BigInt(PRODUCT_UNIT_SECONDS);
export const MIN_UNITS = 1;
export const MAX_UNITS = 12;

/** Whole number of units in [1, 12]; anything else is pulled to the nearest bound. */
export function clampUnits(n: number): number {
  if (!Number.isFinite(n)) return MIN_UNITS;
  return Math.min(MAX_UNITS, Math.max(MIN_UNITS, Math.round(n)));
}

/** Exact token amount `buy` pulls: price per unit times units. This is also the exact approval. */
export function totalCost(pricePerUnit: bigint, units: number): bigint {
  if (pricePerUnit < 0n) throw new Error("negative price");
  return pricePerUnit * BigInt(clampUnits(units));
}

/** Mirror of the contract's extension rule: validFrom = max(now, paidUntil); paidUntil = validFrom + units * UNIT. */
export function extendPaidUntil(paidUntil: bigint, now: bigint, units: number): { validFrom: bigint; validUntil: bigint } {
  const validFrom = paidUntil > now ? paidUntil : now;
  return { validFrom, validUntil: validFrom + BigInt(clampUnits(units)) * UNIT };
}

/** Entitlement is active iff now < paidUntil. */
export function isActive(paidUntil: bigint | number | null | undefined, now: bigint | number): boolean {
  if (paidUntil === null || paidUntil === undefined) return false;
  return BigInt(now) < BigInt(paidUntil);
}

/** Whole days left, rounded up; 0 once ended. */
export function daysLeft(paidUntil: bigint, now: bigint): number {
  if (paidUntil <= now) return 0;
  return Number((paidUntil - now + 86_399n) / 86_400n);
}

export function nowSeconds(): bigint {
  return BigInt(Math.floor(Date.now() / 1000));
}

/**
 * Read a timestamp the API may send as unix seconds, unix milliseconds,
 * a numeric string or an ISO string. Returns unix seconds, or null.
 */
export function toSeconds(v: unknown): bigint | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "bigint") return v;
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v < 0) return null;
    return BigInt(Math.floor(v > 1e12 ? v / 1000 : v));
  }
  if (typeof v === "string") {
    const t = v.trim();
    if (/^\d+$/.test(t)) {
      const n = BigInt(t);
      return n > 1_000_000_000_000n ? n / 1000n : n;
    }
    const ms = Date.parse(t);
    return Number.isNaN(ms) ? null : BigInt(Math.floor(ms / 1000));
  }
  return null;
}

/** Parse a wei amount sent as a decimal string or number; null when absent or malformed. */
export function toWei(v: unknown): bigint | null {
  if (typeof v === "bigint") return v >= 0n ? v : null;
  if (typeof v === "number") return Number.isSafeInteger(v) && v >= 0 ? BigInt(v) : null;
  if (typeof v === "string" && /^\d+$/.test(v.trim())) return BigInt(v.trim());
  return null;
}

/** Thousands separated amount with at most `max` decimals, exact (no float rounding of the integer part). */
export function formatAmount(v: bigint, decimals: number, max = 4): string {
  const s = formatUnits(v, decimals);
  const [i, f = ""] = s.split(".");
  const neg = i.startsWith("-");
  const digits = neg ? i.slice(1) : i;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = f.slice(0, max).replace(/0+$/, "");
  return `${neg ? "-" : ""}${grouped}${frac ? `.${frac}` : ""}`;
}

export function formatDate(seconds: bigint): string {
  return new Date(Number(seconds) * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
