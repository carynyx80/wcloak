import { describe, expect, it } from "vitest";
import { brand } from "@qcloak/config";
import { alertMessage, buildAlertMessage, isEmail, isFresh, isHttpsUrl, MESSAGE_TTL_MS, newNonce, parseAlertMessage, watchAddress } from "./message";

const account = "0x1111111111111111111111111111111111111111" as const;

describe("alert message", () => {
  it("builds the exact spec format", () => {
    const m = buildAlertMessage({
      action: "subscribe-exit-watch",
      account,
      channel: { kind: "webhook", target: "https://example.org/hook?a=1" },
      nonce: "0123456789abcdef",
      issued: "2026-12-14T10:00:00.000Z",
    });
    expect(m).toBe(
      `${brand.name} alerts\naction: subscribe-exit-watch\naccount: ${account}\nchannel: webhook:https://example.org/hook?a=1\nnonce: 0123456789abcdef\nissued: 2026-12-14T10:00:00.000Z`,
    );
  });

  it("round-trips through the parser, keeping colons in the target", () => {
    const text = alertMessage("add-watch-address", account, "address", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq");
    const p = parseAlertMessage(text)!;
    expect(p.action).toBe("add-watch-address");
    expect(p.account).toBe(account);
    expect(p.channel).toEqual({ kind: "address", target: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" });
    expect(buildAlertMessage(p)).toBe(text);
    const w = parseAlertMessage(alertMessage("subscribe-exit-watch", account, "webhook", "https://h.example:8443/x"))!;
    expect(w.channel.target).toBe("https://h.example:8443/x");
  });

  it("rejects malformed messages", () => {
    const good = alertMessage("send-test-alert", account, "all", "*");
    expect(parseAlertMessage(good)).not.toBeNull();
    expect(parseAlertMessage(good.replace(`${brand.name} alerts`, "Other alerts"))).toBeNull();
    expect(parseAlertMessage(good.replace("send-test-alert", "drain-vault"))).toBeNull();
    expect(parseAlertMessage(good.replace(account, "0x1234"))).toBeNull();
    expect(parseAlertMessage(good.replace("channel: all", "channel: sms"))).toBeNull();
    expect(parseAlertMessage(good + "\nextra: 1")).toBeNull();
    expect(parseAlertMessage(good.split("\n").reverse().join("\n"))).toBeNull();
  });

  it("refuses line breaks in fields", () => {
    expect(() =>
      buildAlertMessage({ action: "subscribe-exit-watch", account, channel: { kind: "email", target: "a@b.co\naction: x" }, nonce: "0123456789abcdef", issued: new Date().toISOString() }),
    ).toThrow();
  });

  it("makes unique 128 bit nonces", () => {
    const a = newNonce();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(newNonce()).not.toBe(a);
  });

  it("expires after 10 minutes", () => {
    const now = Date.parse("2026-12-14T10:00:00Z");
    expect(isFresh("2026-12-14T09:55:00Z", now)).toBe(true);
    expect(isFresh(new Date(now - MESSAGE_TTL_MS).toISOString(), now)).toBe(false);
    expect(isFresh("2026-12-14T10:30:00Z", now)).toBe(false);
    expect(isFresh("not a date", now)).toBe(false);
  });
});

describe("channel targets", () => {
  it("accepts only https webhooks without credentials", () => {
    expect(isHttpsUrl("https://hooks.example.org/x")).toBe(true);
    expect(isHttpsUrl("http://hooks.example.org/x")).toBe(false);
    expect(isHttpsUrl("https://user:pw@example.org")).toBe(false);
    expect(isHttpsUrl("not a url")).toBe(false);
  });
  it("checks email shape", () => {
    expect(isEmail("me@example.org")).toBe(true);
    expect(isEmail("me@example")).toBe(false);
    expect(isEmail("a b@example.org")).toBe(false);
  });
  it("takes Bitcoin and EVM addresses for the watchlist, not raw keys", () => {
    expect(watchAddress("0x52908400098527886e0f7030069857d2e4169ee7")).toBe("0x52908400098527886E0F7030069857D2E4169EE7");
    expect(watchAddress("1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2")).toBe("1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2");
    expect(watchAddress("02" + "11".repeat(32))).toBeNull();
    expect(watchAddress("hello")).toBeNull();
  });
});
