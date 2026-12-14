import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  decodeFunctionData,
  fallback,
  http,
  keccak256,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { qcloakVaultAbi } from "@qcloak/abi";
import { assertCancelExitOnly } from "./guard.js";

export interface SendRequest {
  to: Address;
  data: Hex;
  nonce: number;
  gas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
}

export type SimResult = { ok: true } | { ok: false; reason: string; reverted: boolean };

/** What the relay worker needs from the chain. */
export interface RelayChain {
  address: Address;
  getBalance(): Promise<bigint>;
  getPendingNonce(): Promise<number>;
  getBaseFee(): Promise<bigint>;
  estimatePriorityFee(): Promise<bigint>;
  simulate(to: Address, data: Hex): Promise<SimResult>;
  estimateGas(to: Address, data: Hex): Promise<bigint>;
  /** Signs locally; returns the hash before anything is broadcast. Enforces the cancelExit-only guard. */
  sign(req: SendRequest): Promise<{ hash: Hex; raw: Hex }>;
  broadcast(raw: Hex): Promise<void>;
  /** null = not mined yet. */
  getReceiptStatus(hash: Hex): Promise<"success" | "reverted" | null>;
}

export function decodeRevert(err: unknown): SimResult {
  if (err instanceof BaseError) {
    const r = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return { ok: false, reverted: true, reason: r.data?.errorName ?? r.reason ?? "reverted" };
    if (/revert/i.test(err.shortMessage)) return { ok: false, reverted: true, reason: err.shortMessage.slice(0, 200) };
    return { ok: false, reverted: false, reason: err.shortMessage.slice(0, 200) };
  }
  return { ok: false, reverted: false, reason: "rpc_error" };
}

export class ViemRelayChain implements RelayChain {
  readonly client: PublicClient;
  private readonly account: PrivateKeyAccount;
  readonly address: Address;

  constructor(
    urls: string[],
    privateKey: Hex,
    private readonly chainId: number,
    private readonly vault: Address,
  ) {
    const t = urls.map((u) => http(u, { retryCount: 1, timeout: 15_000 }));
    this.client = createPublicClient({ transport: t.length === 1 ? t[0]! : fallback(t) });
    this.account = privateKeyToAccount(privateKey);
    this.address = this.account.address;
  }

  async remoteChainId(): Promise<number> {
    return this.client.getChainId();
  }
  getBalance() {
    return this.client.getBalance({ address: this.address });
  }
  getPendingNonce() {
    return this.client.getTransactionCount({ address: this.address, blockTag: "pending" });
  }
  async getBaseFee() {
    const b = await this.client.getBlock({ blockTag: "latest" });
    return b.baseFeePerGas ?? (await this.client.getGasPrice());
  }
  async estimatePriorityFee() {
    try {
      return await this.client.estimateMaxPriorityFeePerGas();
    } catch {
      return 0n;
    }
  }
  async simulate(to: Address, data: Hex): Promise<SimResult> {
    assertCancelExitOnly({ to, data }, this.vault);
    try {
      await this.client.simulateContract({ address: to, abi: qcloakVaultAbi, functionName: "cancelExit", args: decodeArgs(data), account: this.address });
      return { ok: true };
    } catch (err) {
      return decodeRevert(err);
    }
  }
  estimateGas(to: Address, data: Hex) {
    assertCancelExitOnly({ to, data }, this.vault);
    return this.client.estimateGas({ account: this.address, to, data });
  }
  async sign(req: SendRequest) {
    assertCancelExitOnly({ to: req.to, data: req.data, value: 0n }, this.vault);
    const raw = await this.account.signTransaction({
      type: "eip1559",
      chainId: this.chainId,
      to: req.to,
      data: req.data,
      value: 0n,
      nonce: req.nonce,
      gas: req.gas,
      maxFeePerGas: req.maxFeePerGas,
      maxPriorityFeePerGas: req.maxPriorityFeePerGas,
    });
    return { hash: keccak256(raw), raw };
  }
  async broadcast(raw: Hex) {
    await this.client.sendRawTransaction({ serializedTransaction: raw });
  }
  async getReceiptStatus(hash: Hex) {
    try {
      const r = await this.client.getTransactionReceipt({ hash });
      return r.status;
    } catch {
      return null;
    }
  }
}

function decodeArgs(data: Hex) {
  const d = decodeFunctionData({ abi: qcloakVaultAbi, data });
  return d.args as readonly [Address, bigint, number, Hex];
}
