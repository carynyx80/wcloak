import { describe, expect, it } from "vitest";
import { checkWebhookUrl, isPublicIp } from "../src/index.js";

describe("isPublicIp", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "224.0.0.1", "255.255.255.255", "::1", "::", "fe80::1", "fd00::1", "fc00::1", "::ffff:127.0.0.1", "::ffff:7f00:1",
    "::ffff:a9fe:a9fe", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "ff02::1", "not-an-ip", "[::1]",
  ])("refuses %s", (ip) => expect(isPublicIp(ip)).toBe(false));
  it.each(["1.1.1.1", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"])("accepts %s", (ip) => expect(isPublicIp(ip)).toBe(true));
});

describe("checkWebhookUrl", () => {
  it.each([
    "http://example.com/hook",
    "ftp://example.com",
    "https://user:pw@example.com/",
    "https://localhost/hook",
    "https://foo.localhost/",
    "https://127.0.0.1/",
    "https://[::1]/",
    "https://169.254.169.254/latest/meta-data",
    "https://10.0.0.5:8443/x",
    "https://intranet/",
    "https://printer.local/",
    "not a url",
  ])("refuses %s", (u) => expect(checkWebhookUrl(u).ok).toBe(false));
  it("accepts public https urls", () => {
    expect(checkWebhookUrl("https://hooks.example.com/abc?x=1").ok).toBe(true);
    expect(checkWebhookUrl("https://8.8.8.8/x").ok).toBe(true);
  });
});
