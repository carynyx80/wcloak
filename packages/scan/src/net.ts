/**
 * Outbound-request safety for user-supplied webhook URLs (SSRF): https only, no credentials,
 * and every resolved address must be a public unicast IP. The watcher additionally pins the
 * connection to the vetted IP, refuses redirects and times out after 5 s.
 */
import { BlockList, isIP } from "node:net";

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local (incl. cloud metadata 169.254.169.254)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
] as const) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["::", 96], // IPv4-compatible (deprecated)
  ["64:ff9b::", 96], // NAT64 (embeds IPv4)
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64], // discard
  ["2001::", 32], // Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4 (embeds IPv4)
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local (deprecated)
  ["ff00::", 8], // multicast
] as const) blocked.addSubnet(net, prefix, "ipv6");

/** true only for public unicast addresses. Anything unparseable is not public. */
export function isPublicIp(ip: string): boolean {
  const addr = ip.replace(/^\[|\]$/g, "").split("%")[0]!;
  const v = isIP(addr);
  if (v === 4) return !blocked.check(addr, "ipv4");
  if (v === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(addr);
    if (mapped) return isPublicIp(mapped[1]!);
    if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/i.test(addr)) {
      const [hi, lo] = addr.slice(7).split(":").map((h) => parseInt(h, 16)) as [number, number];
      return isPublicIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return !blocked.check(addr, "ipv6");
  }
  return false;
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

/** Static checks (no DNS): https, no userinfo, sane length, host not obviously internal. */
export function checkWebhookUrl(raw: string): UrlCheck {
  if (raw.length > 2048) return { ok: false, reason: "url too long" };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "not a valid url" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "webhook must use https" };
  if (url.username || url.password) return { ok: false, reason: "credentials in the url are not allowed" };
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return { ok: false, reason: "missing host" };
  if (isIP(host)) {
    if (!isPublicIp(host)) return { ok: false, reason: "host is not a public address" };
  } else {
    if (!host.includes(".")) return { ok: false, reason: "host must be a public domain name" };
    if (/(^|\.)(localhost|local|internal|localdomain|home\.arpa|intranet|lan)$/.test(host)) return { ok: false, reason: "host must be a public domain name" };
    if (/\.(in-addr|ip6)\.arpa$/.test(host)) return { ok: false, reason: "host must be a public domain name" };
  }
  return { ok: true, url };
}
