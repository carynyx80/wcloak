// Gas measurement on a LOCAL EVM (anvil) against contracts deployed by script/Deploy.s.sol, combined with the
// forge execution-gas snapshot (snapshots/GasTest.json). Writes docs/measurements.json.
//
// Numbers here exclude Arbitrum's L1 data component (Robinhood Chain is an Arbitrum Orbit chain); those must be
// measured with eth_estimateGas on testnet / a mainnet fork (spec V12) and added as separate entries.
//
// Usage (from packages/contracts):
//   anvil &   # fresh chain 31337
//   ROUTER_ADMIN=.. VAULT_OWNER=.. forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --broadcast \
//     --private-key <anvil test key 0>
//   forge test --match-contract GasTest     # writes snapshots/GasTest.json
//   RPC_URL=http://127.0.0.1:8545 pnpm tsx script/measure-gas.ts [--out ../../docs/measurements.json]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  http,
  keccak256,
  parseEther,
  toBytes,
  type Address,
  type Hex,
} from "viem";
import { foundry } from "viem/chains";
import { qcloakVaultAbi, wotsVerifierAbi } from "../../abi/src/index.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const repo = join(root, "..", "..");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type Tree = { skSeed: Hex; pubSeed: Hex; root: Hex };
const tree = (i: number): Tree => JSON.parse(readFileSync(join(root, "test", "fixtures", `tree${i}.json`), "utf8"));

function sign(t: Tree, leaf: number, digest: Hex): Hex {
  const out = execFileSync(
    "python3",
    [join(repo, "packages", "wots-ref", "sign_cli.py"), "--sk-seed", t.skSeed, "--pub-seed", t.pubSeed,
      "--leaf", String(leaf), "--digest", digest, "--format", "sig"],
    { encoding: "utf8" },
  ).trim();
  if (!/^0x[0-9a-f]{5000}$/.test(out)) throw new Error("unexpected signer output");
  return out as Hex;
}

async function main() {
  const rpcUrl = process.env.RPC_URL ?? "http://127.0.0.1:8545";
  const outPath = resolve(arg("out") ?? join(repo, "docs", "measurements.json"));
  const pc = createPublicClient({ chain: foundry, transport: http(rpcUrl) });
  const chainId = await pc.getChainId();
  if (chainId !== 31337) throw new Error(`refusing to run against chain ${chainId}: local anvil (31337) only`);
  const dep = JSON.parse(readFileSync(join(repo, "deployments", `${chainId}.json`), "utf8"));
  const vault = dep.addresses.QcloakVault as Address;
  const wots = dep.addresses.WotsVerifier as Address;

  // anvil's default unlocked accounts #5 (user) and #6 (relayer)
  const [, , , , , user, relayer] = (await pc.request({ method: "eth_accounts" } as never)) as Address[];
  const wc = createWalletClient({ chain: foundry, transport: http(rpcUrl) });
  const t0 = tree(0);
  const t2 = tree(2);

  async function send(from: Address, functionName: string, args: readonly unknown[], value?: bigint) {
    const data = encodeFunctionData({ abi: qcloakVaultAbi, functionName: functionName as never, args: args as never });
    const estimate = await pc.estimateGas({ account: from, to: vault, data, value });
    const hash = await wc.sendTransaction({ account: from, to: vault, data, value, chain: foundry });
    const rc = await pc.waitForTransactionReceipt({ hash });
    if (rc.status !== "success") throw new Error(`${functionName} failed`);
    return { estimate: Number(estimate), gasUsed: Number(rc.gasUsed), calldataBytes: (data.length - 2) / 2 };
  }

  const existing = (await pc.readContract({ address: vault, abi: qcloakVaultAbi, functionName: "rootOf", args: [user] })) as Hex;
  if (BigInt(existing) !== 0n) throw new Error("account already has a root: run against a fresh anvil + deploy");

  const tx: Record<string, unknown> = {};
  tx.setRoot = await send(user, "setRoot", [t0.root]);
  tx.depositNative = await send(user, "depositNative", [], parseEther("5"));

  // verify(): eth_estimateGas of a plain call (21000 intrinsic + calldata + execution)
  const digests: Record<string, Hex> = {
    all0_worst: `0x${"00".repeat(32)}`,
    allF_best: `0x${"ff".repeat(32)}`,
    pattern_mixed: `0x${"0123456789abcdef".repeat(4)}`,
    keccak_typical: keccak256(toBytes("qcloak gas digest")),
  };
  const verify: Record<string, unknown> = {};
  let leaf = 100;
  for (const [label, digest] of Object.entries(digests)) {
    const sig = sign(t0, leaf, digest);
    const data = encodeFunctionData({ abi: wotsVerifierAbi, functionName: "verify", args: [digest, t0.root, leaf, sig] });
    const ok = await pc.call({ to: wots, data });
    if (BigInt(ok.data ?? "0x0") !== 1n) throw new Error(`verify ${label} returned false`);
    // send it as a real transaction too, so the number is the receipt's gasUsed rather than an estimate
    const estimate = Number(await pc.estimateGas({ account: relayer, to: wots, data }));
    const hash = await wc.sendTransaction({ account: relayer, to: wots, data, chain: foundry });
    const rc = await pc.waitForTransactionReceipt({ hash });
    verify[label] = { digest, estimate, gasUsed: Number(rc.gasUsed), calldataBytes: (data.length - 2) / 2 };
    leaf++;
  }

  // withdraw (native, partial)
  const to = "0x000000000000000000000000000000000000dEaD" as Address;
  const wd = (await pc.readContract({
    address: vault, abi: qcloakVaultAbi, functionName: "withdrawDigest", args: [user, "0x0000000000000000000000000000000000000000", to, parseEther("1"), 10],
  })) as Hex;
  tx.withdraw_native = await send(user, "withdraw", ["0x0000000000000000000000000000000000000000", to, parseEther("1"), 10, sign(t0, 10, wd)]);

  // requestExit, then cancelExit submitted by a relayer (anyone)
  tx.requestExit = await send(user, "requestExit", [to]);
  const cd = (await pc.readContract({ address: vault, abi: qcloakVaultAbi, functionName: "cancelDigest", args: [user, 1n] })) as Hex;
  tx.cancelExit_pending_byRelayer = await send(relayer, "cancelExit", [user, 1n, 11, sign(t0, 11, cd)]);

  // rotateRoot (old tree leaf 12, new tree leaf 0)
  const rd = (await pc.readContract({ address: vault, abi: qcloakVaultAbi, functionName: "rotateDigest", args: [user, t0.root, t2.root] })) as Hex;
  tx.rotateRoot = await send(user, "rotateRoot", [t2.root, 12, sign(t0, 12, rd), 0, sign(t2, 0, rd)]);

  const snapshot = JSON.parse(readFileSync(join(root, "snapshots", "GasTest.json"), "utf8"));
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
  const dirty = execFileSync("git", ["status", "--porcelain", "--", "packages/contracts/src"], { cwd: repo, encoding: "utf8" }).trim() !== "";

  const out = {
    version: 1,
    generatedBy: "packages/contracts/script/measure-gas.ts",
    measuredAt: new Date().toISOString(),
    commit,
    contractsSourceUncommitted: dirty,
    environment:
      "local EVM (anvil --hardfork shanghai, chain 31337; contracts compiled for evm_version shanghai), excludes Arbitrum L1 data component",
    compiler: dep.compiler,
    note:
      "local EVM, excludes Arbitrum L1 data component. Robinhood Chain (Arbitrum Orbit) adds an L1 data fee that depends on calldata size and L1 prices; testnet/fork numbers (spec V12) are pending because the Robinhood Chain RPC is not reachable from the build container. Measured under Shanghai gas rules; under Prague's EIP-7623 calldata floor (anvil's default hardfork) a ~2.7 kB signature call has a higher minimum cost, so the best-case verify figure would rise.",
    units: "gas",
    tx: {
      description: "full transaction gas on anvil: receipt gasUsed (includes 21000 intrinsic + calldata + execution) and eth_estimateGas",
      ...tx,
    },
    verifyCall: {
      description:
        "WotsVerifier.verify sent as a standalone transaction: receipt gasUsed and eth_estimateGas (includes 21000 intrinsic + calldata with the 2500-byte signature + execution)",
      ...verify,
    },
    execution: {
      description: "forge test execution gas of the call frame only (no intrinsic or calldata cost), from snapshots/GasTest.json",
      ...Object.fromEntries(Object.entries(snapshot).map(([k, v]) => [k, Number(v)])),
    },
    pending: ["V12: eth_estimateGas on Robinhood Chain testnet 46630 and a mainnet fork (L1 data component)"],
  };
  writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n");
  console.log(JSON.stringify({ tx, verify }, null, 2));
  console.log(`wrote ${outPath}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
