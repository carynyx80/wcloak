import { describe, expect, it, vi } from "vitest";
import { isPermanent } from "../src/errors.js";
import { postWebhook, WEBHOOK_TIMEOUT_MS, type Resolver, type Sender } from "../src/webhook.js";

const resolveTo = (...ips: string[]): Resolver => async () => ips.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));

describe("webhook SSRF protection", () => {
  it.each([
    ["loopback", "127.0.0.1"],
    ["private 10/8", "10.0.0.7"],
    ["private 192.168", "192.168.1.10"],
    ["link-local / metadata", "169.254.169.254"],
    ["ipv6 loopback", "::1"],
    ["ipv6 ula", "fd12::1"],
    ["ipv4-mapped loopback", "::ffff:127.0.0.1"],
  ])("refuses a host resolving to %s without connecting", async (_n, ip) => {
    const send = vi.fn<Sender>();
    const err = await postWebhook("https://hooks.example.com/x", { a: 1 }, { resolve: resolveTo(ip), send }).catch((e) => e);
    expect(isPermanent(err)).toBe(true);
    expect(String(err.message)).toMatch(/non-public/);
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses when any resolved address is private (rebinding-style mixed answers)", async () => {
    const send = vi.fn<Sender>();
    await expect(postWebhook("https://hooks.example.com/x", {}, { resolve: resolveTo("93.184.216.34", "10.0.0.1"), send })).rejects.toThrow(/non-public/);
    expect(send).not.toHaveBeenCalled();
  });

  it.each(["http://hooks.example.com/x", "https://localhost/x", "https://127.0.0.1/x", "https://[::1]/x", "https://u:p@hooks.example.com/"])(
    "refuses %s before resolving",
    async (url) => {
      const resolve = vi.fn<Resolver>();
      const err = await postWebhook(url, {}, { resolve, send: vi.fn() }).catch((e) => e);
      expect(isPermanent(err)).toBe(true);
      expect(resolve).not.toHaveBeenCalled();
    },
  );

  it("pins the connection to the vetted public address with a 5 s timeout", async () => {
    const send = vi.fn<Sender>(async () => 204);
    await postWebhook("https://hooks.example.com/x?y=1", { type: "test" }, { resolve: resolveTo("93.184.216.34"), send });
    expect(send).toHaveBeenCalledTimes(1);
    const [url, pinned, body, timeout] = send.mock.calls[0]!;
    expect(url.hostname).toBe("hooks.example.com");
    expect(pinned).toEqual({ address: "93.184.216.34", family: 4 });
    expect(JSON.parse(body)).toEqual({ type: "test" });
    expect(timeout).toBe(WEBHOOK_TIMEOUT_MS);
    expect(WEBHOOK_TIMEOUT_MS).toBe(5000);
  });

  it("does not follow redirects (3xx is a permanent failure)", async () => {
    const err = await postWebhook("https://hooks.example.com/x", {}, { resolve: resolveTo("93.184.216.34"), send: async () => 302 }).catch((e) => e);
    expect(isPermanent(err)).toBe(true);
    expect(err.message).toMatch(/redirects are not followed/);
  });

  it("retries 5xx / 429, gives up on other 4xx", async () => {
    const r = resolveTo("93.184.216.34");
    expect(isPermanent(await postWebhook("https://h.example.com/", {}, { resolve: r, send: async () => 503 }).catch((e) => e))).toBe(false);
    expect(isPermanent(await postWebhook("https://h.example.com/", {}, { resolve: r, send: async () => 429 }).catch((e) => e))).toBe(false);
    expect(isPermanent(await postWebhook("https://h.example.com/", {}, { resolve: r, send: async () => 404 }).catch((e) => e))).toBe(true);
  });

  it("transport errors never echo the host", async () => {
    const send: Sender = async () => {
      throw Object.assign(new Error("Hostname/IP does not match certificate's altnames: Host: secret-hook.example.com"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" });
    };
    const err = await postWebhook("https://secret-hook.example.com/", {}, { resolve: resolveTo("93.184.216.34"), send }).catch((e) => e);
    expect(err.message).not.toContain("secret-hook");
    expect(err.message).toContain("ERR_TLS_CERT_ALTNAME_INVALID");
  });

  it("the real https sender refuses to connect anywhere private even via DNS (system resolver: localhost)", async () => {
    const err = await postWebhook("https://localhost.example.invalid/", {}, { resolve: resolveTo("127.0.0.1") }).catch((e) => e);
    expect(isPermanent(err)).toBe(true);
  });
});
