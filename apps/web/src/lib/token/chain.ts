import { erc20Abi, type Address } from "viem";
import { qcloakCreditsAbi } from "@qcloak/abi";
import { deployments, PRODUCT_IDS, type ProductId } from "@qcloak/config";
import { securityClients } from "@/lib/vault/chain";

export type Prices = Record<ProductId, bigint>;

/** priceOf(product) for every product, straight from the credits contract. */
export async function readPrices(credits: Address = deployments.credits!): Promise<Prices> {
  const [c] = securityClients();
  const r = await Promise.all(PRODUCT_IDS.map((p) => c.readContract({ address: credits, abi: qcloakCreditsAbi, functionName: "priceOf", args: [p] })));
  return { 1: r[0] as bigint, 2: r[1] as bigint, 3: r[2] as bigint };
}

export async function readPaidUntil(account: Address, credits: Address = deployments.credits!): Promise<Record<ProductId, bigint>> {
  const [c] = securityClients();
  const r = await Promise.all(
    PRODUCT_IDS.map((p) => c.readContract({ address: credits, abi: qcloakCreditsAbi, functionName: "paidUntil", args: [account, p] })),
  );
  return { 1: BigInt(r[0] as bigint), 2: BigInt(r[1] as bigint), 3: BigInt(r[2] as bigint) };
}

export type TokenFigures = {
  symbol: string;
  decimals: number;
  supply: bigint;
  creditsBurned: bigint | null;
  prices: Prices | null;
};

export async function readTokenFigures(token: Address, credits: Address | null): Promise<TokenFigures> {
  const [c] = securityClients();
  const [supply, decimals, symbol] = await Promise.all([
    c.readContract({ address: token, abi: erc20Abi, functionName: "totalSupply" }),
    c.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }),
    c.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }).catch(() => ""),
  ]);
  let creditsBurned: bigint | null = null;
  let prices: Prices | null = null;
  if (credits) {
    [creditsBurned, prices] = await Promise.all([
      c.readContract({ address: credits, abi: qcloakCreditsAbi, functionName: "totalBurned" }).then((v) => v as bigint),
      readPrices(credits),
    ]);
  }
  return { symbol: symbol as string, decimals: Number(decimals), supply: supply as bigint, creditsBurned, prices };
}

export async function readWalletToken(token: Address, owner: Address, spender: Address) {
  const [c] = securityClients();
  const [balance, allowance, decimals] = await Promise.all([
    c.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] }),
    c.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [owner, spender] }),
    c.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }),
  ]);
  return { balance: balance as bigint, allowance: allowance as bigint, decimals: Number(decimals) };
}
