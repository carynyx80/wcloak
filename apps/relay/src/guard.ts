import { qcloakVaultAbi } from "@qcloak/abi";
import { decodeFunctionData, encodeFunctionData, toFunctionSelector, type Address, type Hex } from "viem";

export const CANCEL_EXIT_SELECTOR = toFunctionSelector("cancelExit(address,uint64,uint32,bytes)");

export class ForbiddenCallError extends Error {}

/**
 * The relay's single allowed action. Throws unless the transaction is a zero-value
 * call to the vault whose calldata decodes exactly as cancelExit(...).
 */
export function assertCancelExitOnly(tx: { to: Address | null | undefined; data: Hex; value?: bigint }, vault: Address): void {
  if (!tx.to || tx.to.toLowerCase() !== vault.toLowerCase()) throw new ForbiddenCallError("relay may only call the vault");
  if (tx.value && tx.value !== 0n) throw new ForbiddenCallError("relay never sends value");
  if (tx.data.slice(0, 10).toLowerCase() !== CANCEL_EXIT_SELECTOR) throw new ForbiddenCallError("relay may only send cancelExit");
  let decoded;
  try {
    decoded = decodeFunctionData({ abi: qcloakVaultAbi, data: tx.data });
  } catch {
    throw new ForbiddenCallError("calldata does not decode as cancelExit");
  }
  if (decoded.functionName !== "cancelExit") throw new ForbiddenCallError("relay may only send cancelExit");
  // Re-encode to reject trailing bytes or non-canonical encodings.
  const canonical = encodeFunctionData({ abi: qcloakVaultAbi, functionName: "cancelExit", args: decoded.args as readonly [Address, bigint, number, Hex] });
  if (canonical.toLowerCase() !== tx.data.toLowerCase()) throw new ForbiddenCallError("non-canonical cancelExit calldata");
}

export function cancelExitCalldata(account: Address, nonce: bigint, leaf: number, sig: Hex): Hex {
  return encodeFunctionData({ abi: qcloakVaultAbi, functionName: "cancelExit", args: [account, nonce, leaf, sig] });
}
