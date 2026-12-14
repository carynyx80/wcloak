// Spec 7.6: reads eth_getCode for every deployed contract at a recorded block, computes keccak256, masks immutable
// references (from the forge artifact's deployedBytecode.immutableReferences) in both the on-chain code and the
// artifact, compares them and writes docs/build-hashes.json.
//
// Usage (from packages/contracts, after `forge build` with the same settings as the deployment):
//   RPC_URL=<rpc> pnpm tsx script/BuildHashes.ts --chain-id 46630 [--block <n>] [--out ../../docs/build-hashes.json]
//            [--deployments ../../deployments]
// Exits 1 if any contract does not match.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, http, keccak256, hexToBytes, bytesToHex, getAddress, type Hex } from "viem";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

type ImmutableRef = { start: number; length: number };
type Deployment = {
  chainId: number;
  gitCommit?: string;
  deployBlock?: number;
  addresses: Record<string, string>;
  compiler?: Record<string, unknown>;
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

export function maskImmutables(code: Uint8Array, refs: ImmutableRef[]): Uint8Array {
  const out = new Uint8Array(code);
  for (const { start, length } of refs) {
    if (start + length > out.length) throw new Error(`immutable range ${start}+${length} beyond code length ${out.length}`);
    out.fill(0, start, start + length);
  }
  return out;
}

function loadArtifact(name: string): { deployed: Hex; refs: ImmutableRef[] } {
  const a = JSON.parse(readFileSync(join(root, "out", `${name}.sol`, `${name}.json`), "utf8"));
  const refs: ImmutableRef[] = Object.values(a.deployedBytecode.immutableReferences ?? {}).flat() as ImmutableRef[];
  refs.sort((x, y) => x.start - y.start);
  return { deployed: a.deployedBytecode.object as Hex, refs };
}

async function main() {
  const rpcUrl = process.env.RPC_URL;
  if (!rpcUrl) throw new Error("RPC_URL is required");
  const chainIdArg = arg("chain-id");
  if (!chainIdArg) throw new Error("--chain-id is required");
  const depDir = resolve(arg("deployments") ?? join(root, "..", "..", "deployments"));
  const outPath = resolve(arg("out") ?? join(root, "..", "..", "docs", "build-hashes.json"));
  const dep: Deployment = JSON.parse(readFileSync(join(depDir, `${chainIdArg}.json`), "utf8"));

  const client = createPublicClient({ transport: http(rpcUrl) });
  const liveChainId = await client.getChainId();
  if (liveChainId !== Number(chainIdArg) || dep.chainId !== liveChainId) {
    throw new Error(`chain id mismatch: rpc ${liveChainId}, arg ${chainIdArg}, deployment ${dep.chainId}`);
  }
  const blockNumber = arg("block") ? BigInt(arg("block")!) : await client.getBlockNumber();
  const block = await client.getBlock({ blockNumber });

  const contracts: Record<string, unknown> = {};
  let allMatch = true;
  for (const [name, address] of Object.entries(dep.addresses)) {
    const { deployed, refs } = loadArtifact(name);
    const code = await client.getCode({ address: getAddress(address), blockNumber });
    if (!code || code === "0x") throw new Error(`${name} at ${address} has no code at block ${blockNumber}`);
    const onchain = hexToBytes(code);
    const artifact = hexToBytes(deployed);
    const maskedOnchain = maskImmutables(onchain, refs);
    const maskedArtifact = maskImmutables(artifact, refs);
    const maskedCodeHash = keccak256(maskedOnchain);
    const artifactMaskedHash = keccak256(maskedArtifact);
    const match = onchain.length === artifact.length && maskedCodeHash === artifactMaskedHash;
    allMatch &&= match;
    contracts[name] = {
      address: getAddress(address),
      codeHash: keccak256(onchain),
      codeSize: onchain.length,
      maskedCodeHash,
      artifactMaskedHash,
      immutableReferences: refs,
      immutableValues: refs.map((r) => bytesToHex(onchain.slice(r.start, r.start + r.length))),
      match,
    };
    console.log(`${match ? "MATCH   " : "MISMATCH"} ${name} ${address} ${maskedCodeHash}`);
  }

  const out = {
    version: 1,
    chainId: liveChainId,
    blockNumber: Number(blockNumber),
    blockHash: block.hash,
    gitCommit: dep.gitCommit ?? null,
    compiler: dep.compiler ?? null,
    masking:
      "immutable reference byte ranges (forge artifact deployedBytecode.immutableReferences) are set to 0x00 in both the on-chain code and the artifact before keccak256",
    contracts,
  };
  writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n");
  console.log(`wrote ${outPath}`);
  if (!allMatch) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
