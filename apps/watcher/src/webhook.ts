/**
 * Webhook delivery with SSRF protection: https only, the host is resolved here and every
 * address must be public (no private, loopback, link-local, ...), the TCP connection is pinned
 * to the vetted address (no DNS rebinding), redirects are never followed and the whole request
 * is limited to 5 seconds.
 */
import { lookup as dnsLookup } from "node:dns/promises";
import { request } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { checkWebhookUrl, isPublicIp } from "@qcloak/scan";
import { PermanentError } from "./errors.js";

export const WEBHOOK_TIMEOUT_MS = 5000;

export type Resolver = (host: string) => Promise<{ address: string; family: number }[]>;
export type Sender = (url: URL, pinned: { address: string; family: number }, body: string, timeoutMs: number) => Promise<number>;

export const systemResolver: Resolver = (host) => dnsLookup(host, { all: true, verbatim: true });

/** POSTs over https to `pinned`, validating the certificate for url.hostname. Resolves with the status code. */
export const httpsSender: Sender = (url, pinned, body, timeoutMs) =>
  new Promise((resolve, reject) => {
    const lookup: LookupFunction = (_host, opts, cb) => {
      if ((opts as { all?: boolean }).all) (cb as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [pinned]);
      else cb(null, pinned.address, pinned.family);
    };
    const req = request(
      url,
      {
        method: "POST",
        lookup,
        headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), "user-agent": "Qcloak-Watcher/1" },
        timeout: timeoutMs,
        signal: AbortSignal.timeout(timeoutMs),
      },
      (res) => {
        res.resume(); // discard the body
        resolve(res.statusCode ?? 0);
      },
    );
    req.on("timeout", () => req.destroy(new Error("webhook timed out")));
    req.on("error", reject);
    req.end(body);
  });

export async function postWebhook(
  raw: string,
  payload: unknown,
  opts: { resolve?: Resolver; send?: Sender; timeoutMs?: number } = {},
): Promise<void> {
  const c = checkWebhookUrl(raw);
  if (!c.ok) throw new PermanentError(`webhook refused: ${c.reason}`);
  const url = c.url;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addrs: { address: string; family: number }[];
  if (isIP(host)) addrs = [{ address: host, family: isIP(host) }];
  else {
    try {
      addrs = await (opts.resolve ?? systemResolver)(host);
    } catch {
      throw new Error("webhook host did not resolve");
    }
  }
  if (!addrs.length) throw new Error("webhook host did not resolve");
  if (addrs.some((a) => !isPublicIp(a.address))) throw new PermanentError("webhook refused: host resolves to a non-public address");
  let status: number;
  try {
    status = await (opts.send ?? httpsSender)(url, addrs[0]!, JSON.stringify(payload), opts.timeoutMs ?? WEBHOOK_TIMEOUT_MS);
  } catch (err) {
    // transport errors can name the host (TLS, DNS); report only a code so targets never reach logs
    const code = (err as { code?: string; name?: string })?.code ?? (err as { name?: string })?.name ?? "error";
    throw new Error(`webhook request failed (${String(code).slice(0, 40)})`);
  }
  if (status >= 200 && status < 300) return;
  if (status >= 300 && status < 400) throw new PermanentError(`webhook answered ${status}; redirects are not followed`);
  if (status === 429 || status >= 500 || status === 0) throw new Error(`webhook answered ${status}`);
  throw new PermanentError(`webhook answered ${status}`);
}
