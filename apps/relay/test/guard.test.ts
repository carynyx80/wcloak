import { describe, expect, it } from "vitest";
import { qcloakVaultAbi } from "@qcloak/abi";
import { encodeFunctionData, type Hex } from "viem";
import { assertCancelExitOnly, cancelExitCalldata, CANCEL_EXIT_SELECTOR, ForbiddenCallError } from "../src/guard.js";

const VAULT = "0x00000000000000000000000000000000000000b1";
const ACC = "0x00000000000000000000000000000000000000aa";
const SIG = ("0x" + "ab".repeat(2500)) as Hex;
const good = cancelExitCalldata(ACC, 1n, 5, SIG);

describe("relay sends only cancelExit", () => {
  it("accepts canonical cancelExit to the vault", () => {
    expect(good.slice(0, 10)).toBe(CANCEL_EXIT_SELECTOR);
    expect(() => assertCancelExitOnly({ to: VAULT, data: good }, VAULT)).not.toThrow();
    expect(() => assertCancelExitOnly({ to: VAULT.toUpperCase().replace("0X", "0x") as `0x${string}`, data: good, value: 0n }, VAULT)).not.toThrow();
  });
  const others: [string, Hex][] = [
    ["withdraw", encodeFunctionData({ abi: qcloakVaultAbi, functionName: "withdraw", args: [ACC, ACC, 1n, 1, SIG] })],
    ["requestExit", encodeFunctionData({ abi: qcloakVaultAbi, functionName: "requestExit", args: [ACC] })],
    ["executeExit", encodeFunctionData({ abi: qcloakVaultAbi, functionName: "executeExit" })],
    ["rotateRoot", encodeFunctionData({ abi: qcloakVaultAbi, functionName: "rotateRoot", args: [("0x" + "11".repeat(32)) as Hex, 1, SIG, 2, SIG] })],
    ["sweepSurplus", encodeFunctionData({ abi: qcloakVaultAbi, functionName: "sweepSurplus", args: [ACC, ACC] })],
    ["ERC-20 transfer", "0xa9059cbb00000000000000000000000000000000000000000000000000000000000000aa0000000000000000000000000000000000000000000000000000000000000001"],
    ["empty", "0x"],
    ["selector only", CANCEL_EXIT_SELECTOR],
    ["truncated cancelExit", good.slice(0, 200) as Hex],
    ["cancelExit + trailing bytes", (good + "00") as Hex],
  ];
  it.each(others)("rejects %s calldata", (_n, data) => {
    expect(() => assertCancelExitOnly({ to: VAULT, data }, VAULT)).toThrow(ForbiddenCallError);
  });
  it("rejects a different target or non-zero value", () => {
    expect(() => assertCancelExitOnly({ to: ACC, data: good }, VAULT)).toThrow(/only call the vault/);
    expect(() => assertCancelExitOnly({ to: null, data: good }, VAULT)).toThrow(ForbiddenCallError);
    expect(() => assertCancelExitOnly({ to: VAULT, data: good, value: 1n }, VAULT)).toThrow(/value/);
  });
});
