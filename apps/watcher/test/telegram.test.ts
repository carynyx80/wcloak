import { describe, expect, it } from "vitest";
import { parseCommand, TelegramApi } from "../src/telegram.js";
import { isPermanent } from "../src/errors.js";

describe("telegram", () => {
  it("parses /start <code>, bare /start and /stop", () => {
    expect(parseCommand("/start abcd2345")).toEqual({ kind: "start", code: "ABCD2345" });
    expect(parseCommand("/start@QcloakBot ABCD2345 ")).toEqual({ kind: "start", code: "ABCD2345" });
    expect(parseCommand("/start")).toEqual({ kind: "start_bare" });
    expect(parseCommand("/start ../../etc")).toEqual({ kind: "start_bare" });
    expect(parseCommand("/stop")).toEqual({ kind: "stop" });
    expect(parseCommand("hello")).toBeNull();
    expect(parseCommand(undefined)).toBeNull();
  });

  it("errors never include the bot token", async () => {
    const api = new TelegramApi("123:SECRETTOKEN", (async () => new Response(JSON.stringify({ ok: false }), { status: 403 })) as typeof fetch);
    const err = await api.sendMessage("1", "x").catch((e) => e);
    expect(isPermanent(err)).toBe(true);
    expect(err.message).not.toContain("SECRET");
    const api2 = new TelegramApi("123:SECRETTOKEN", (async () => {
      throw new TypeError("fetch failed https://api.telegram.org/bot123:SECRETTOKEN/sendMessage");
    }) as typeof fetch);
    const err2 = await api2.sendMessage("1", "x").catch((e) => e);
    expect(err2.message).not.toContain("SECRET");
  });
});
