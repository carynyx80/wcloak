// Qcloak mainnet smoke test (Railway job, JOB=smoke). Exercises every user flow against the live vault:
//   setRoot -> depositNative -> withdraw (wallet + one-time signature) -> requestExit -> cancelExit -> withdraw rest
// then checks that the indexer and API saw it. Leaves the account with zero balance and no pending exit.
// The one-time key seed is derived from the deployer key, so whoever holds that key can rebuild the tree.
// Env: RPC_URL, EXPECTED_CHAIN_ID, DEPLOYER_PRIVATE_KEY, VAULT_ADDRESS, API_URL, SMOKE_WEI (default 0.0002 ETH),
//      CONFIRM_SMOKE=yes to send transactions (otherwise read-only checks).
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  concat,
  stringToHex,
  parseAbi,
  formatEther,
  defineChain,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import * as W from "../../packages/wots/src/index.ts";

const say = (...a: unknown[]) => console.log("[smoke]", ...a);
const env = (k: string, d?: string) => {
  const v = process.env[k] ?? d;
  if (v === undefined || v === "") throw new Error(`missing env ${k}`);
  return v;
};

const abi = parseAbi([
  "function rootOf(address) view returns (bytes32)",
  "function balanceOf(address,address) view returns (uint256)",
  "function isUsed(bytes32,uint32) view returns (bool)",
  "function usedCount(bytes32) view returns (uint256)",
  "function withdrawDigest(address,address,address,uint256,uint32) view returns (bytes32)",
  "function cancelDigest(address,uint64) view returns (bytes32)",
  "function exitState(address) view returns (uint8 state, (address to, uint64 nonce, uint64 unlockAt, uint64 expiresAt) e)",
  "function setRoot(bytes32)",
  "function depositNative() payable",
  "function withdraw(address,address,uint256,uint32,bytes)",
  "function requestExit(address)",
  "function cancelExit(address,uint64,uint32,bytes)",
]);

const results: { step: string; ok: boolean; detail: string }[] = [];
const record = (step: string, ok: boolean, detail = "") => {
  results.push({ step, ok, detail });
  say(ok ? "PASS" : "FAIL", step, detail);
};

async function main() {
  const rpc = env("RPC_URL");
  const chainId = Number(env("EXPECTED_CHAIN_ID"));
  const vault = env("VAULT_ADDRESS") as Address;
  const apiUrl = env("API_URL", "https://qcloak-api-production.up.railway.app");
  const amount = BigInt(env("SMOKE_WEI", "200000000000000"));
  const send = process.env.CONFIRM_SMOKE === "yes";
  const rawKey = env("DEPLOYER_PRIVATE_KEY").trim();
  const pk = (rawKey.startsWith("0x") || rawKey.startsWith("0X") ? `0x${rawKey.slice(2)}` : `0x${rawKey}`) as Hex;
  if (!/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Error("wallet key is not 32 bytes of hex");

  const chain = defineChain({
    id: chainId,
    name: "Robinhood Chain",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpc] } },
  });
  const pub = createPublicClient({ chain, transport: http(rpc) });
  const account = privateKeyToAccount(pk);
  const wallet = createWalletClient({ chain, transport: http(rpc), account });
  const me = account.address;

  const cid = await pub.getChainId();
  record("chain id", cid === chainId, `${cid}`);
  if (cid !== chainId) return;
  const code = await pub.getCode({ address: vault });
  record("vault has code", !!code && code.length > 2, `${vault} ${(code?.length ?? 2) / 2 - 1} bytes`);
  const bal = await pub.getBalance({ address: me });
  say("account", me, "wallet balance", formatEther(bal), "ETH");

  // API + indexer health before
  try {
    const st = await (await fetch(`${apiUrl}/v1/status`)).json();
    record("api /v1/status", true, JSON.stringify(st).slice(0, 400));
  } catch (e) {
    record("api /v1/status", false, String(e));
  }

  // One-time key tree, derived deterministically from the deployer key.
  const master = keccak256(concat([pk, stringToHex("qcloak/mainnet-smoke/v1")]));
  const seeds = W.deriveSeeds(master, chainId, vault, 0);
  say("building one-time key tree (1024 leaves)...");
  const t0 = Date.now();
  const tree = W.buildTree(seeds);
  const root = W.toHex(tree.root) as Hex;
  say("root", root, `built in ${((Date.now() - t0) / 1000).toFixed(1)}s`);

  if (!send) {
    say("READ-ONLY (set CONFIRM_SMOKE=yes to send transactions)");
    return;
  }
  if (bal < amount * 3n) {
    record("wallet funded", false, `need > ${formatEther(amount * 3n)} ETH`);
    return;
  }

  const tx = async (step: string, req: Parameters<typeof wallet.writeContract>[0]) => {
    const { request } = await pub.simulateContract({ ...req, account } as never);
    const hash = await wallet.writeContract(request as never);
    const r = await pub.waitForTransactionReceipt({ hash });
    record(step, r.status === "success", `tx ${hash} block ${r.blockNumber} gas ${r.gasUsed}`);
    if (r.status !== "success") throw new Error(`${step} reverted`);
    return r;
  };

  // 1. root
  const current = await pub.readContract({ address: vault, abi, functionName: "rootOf", args: [me] });
  if (current === `0x${"0".repeat(64)}`) {
    await tx("setRoot", { address: vault, abi, functionName: "setRoot", args: [root] } as never);
  } else if (current.toLowerCase() === root.toLowerCase()) {
    record("setRoot", true, "already registered (rerun)");
  } else {
    record("setRoot", false, `account already has a different root ${current}`);
    return;
  }

  const nextLeaf = async () => {
    for (let l = 0; l < 1024; l++) {
      if (!(await pub.readContract({ address: vault, abi, functionName: "isUsed", args: [root, l] }))) return l;
    }
    throw new Error("no free leaf");
  };
  const signDigest = (leaf: number, digest: Hex) => {
    const sig = W.sign(tree, seeds.skSeed, leaf, digest);
    if (!W.verify(digest, tree.root, leaf, sig)) throw new Error("local verify failed");
    return W.toHex(sig) as Hex;
  };

  // 2. deposit
  const before = await pub.readContract({ address: vault, abi, functionName: "balanceOf", args: [me, W.NATIVE_TOKEN] });
  await tx("depositNative", { address: vault, abi, functionName: "depositNative", value: amount } as never);
  const afterDep = await pub.readContract({ address: vault, abi, functionName: "balanceOf", args: [me, W.NATIVE_TOKEN] });
  record("vault balance credited", afterDep - before === amount, `${formatEther(afterDep)} ETH`);

  // 3. withdraw half with wallet + one-time signature
  const half = amount / 2n;
  let leaf = await nextLeaf();
  const dChain = await pub.readContract({ address: vault, abi, functionName: "withdrawDigest", args: [me, W.NATIVE_TOKEN, me, half, leaf] });
  const dLocal = W.withdrawDigest({ chainId, vault, account: me, root, token: W.NATIVE_TOKEN, to: me, amount: half, leaf });
  record("withdraw digest: chain == TS", dChain === dLocal, dChain);
  await tx(`withdraw (leaf ${leaf})`, {
    address: vault, abi, functionName: "withdraw", args: [W.NATIVE_TOKEN, me, half, leaf, signDigest(leaf, dChain)],
  } as never);

  // 3b. replay of the same leaf must fail
  try {
    await pub.simulateContract({
      address: vault, abi, functionName: "withdraw", args: [W.NATIVE_TOKEN, me, 1n, leaf, signDigest(leaf, dChain)], account,
    });
    record("used leaf rejected", false, "replay simulated successfully");
  } catch (e) {
    record("used leaf rejected", true, String((e as Error).message).split("\n")[0].slice(0, 160));
  }

  // 4. wallet-only exit request
  await tx("requestExit", { address: vault, abi, functionName: "requestExit", args: [me] } as never);
  const [st1, e1] = await pub.readContract({ address: vault, abi, functionName: "exitState", args: [me] });
  record("exit is locked (14 day delay)", st1 === 1, `nonce ${e1.nonce} unlockAt ${new Date(Number(e1.unlockAt) * 1000).toISOString()}`);

  // 5. cancel with a one-time signature
  leaf = await nextLeaf();
  const dCancel = await pub.readContract({ address: vault, abi, functionName: "cancelDigest", args: [me, e1.nonce] });
  const dCancelLocal = W.cancelDigest({ chainId, vault, account: me, root, exitNonce: e1.nonce });
  record("cancel digest: chain == TS", dCancel === dCancelLocal, dCancel);
  await tx(`cancelExit (leaf ${leaf})`, {
    address: vault, abi, functionName: "cancelExit", args: [me, e1.nonce, leaf, signDigest(leaf, dCancel)],
  } as never);
  const [st2] = await pub.readContract({ address: vault, abi, functionName: "exitState", args: [me] });
  record("exit cleared", st2 === 0, `state ${st2}`);

  // 6. withdraw the rest so nothing is left in the vault
  const rest = await pub.readContract({ address: vault, abi, functionName: "balanceOf", args: [me, W.NATIVE_TOKEN] });
  if (rest > 0n) {
    leaf = await nextLeaf();
    const d = await pub.readContract({ address: vault, abi, functionName: "withdrawDigest", args: [me, W.NATIVE_TOKEN, me, rest, leaf] });
    await tx(`withdraw rest (leaf ${leaf})`, {
      address: vault, abi, functionName: "withdraw", args: [W.NATIVE_TOKEN, me, rest, leaf, signDigest(leaf, d)],
    } as never);
  }
  const fin = await pub.readContract({ address: vault, abi, functionName: "balanceOf", args: [me, W.NATIVE_TOKEN] });
  record("vault balance back to zero", fin === 0n, formatEther(fin));
  const used = await pub.readContract({ address: vault, abi, functionName: "usedCount", args: [root] });
  say("one-time keys used on this root:", used.toString());

  // 7. indexer + API saw it
  const want = ["RootSet", "Deposited", "Withdrawn", "ExitRequested", "ExitCancelled"];
  let seen: string[] = [];
  let last: any = null;
  for (let i = 0; i < 24; i++) {
    try {
      last = await (await fetch(`${apiUrl}/v1/accounts/${me}`)).json();
      seen = (last.recentActivity ?? []).map((x: { name: string }) => x.name);
      if (want.every((w) => seen.includes(w) || (w === "RootSet" && last.root))) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 5000));
  }
  const missing = want.filter((w) => !(seen.includes(w) || (w === "RootSet" && last?.root?.toLowerCase() === root.toLowerCase())));
  record("indexer + API saw every event", missing.length === 0, missing.length ? `missing ${missing.join(",")}` : `indexedBlock ${last?.indexedBlock} usedCount ${last?.usedCount}`);
  record("API shows no pending exit", last && last.pendingExit === null, JSON.stringify(last?.pendingExit));
}

main()
  .catch((e) => record("run", false, String(e?.stack ?? e).slice(0, 800)))
  .finally(() => {
    const failed = results.filter((r) => !r.ok);
    say("SMOKE_RESULT_BEGIN");
    console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results }, null, 2));
    say("SMOKE_RESULT_END");
    say(failed.length ? "SMOKE FAILED" : "SMOKE PASSED");
  });
