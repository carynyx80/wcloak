#!/usr/bin/env node
// Adds deploy transaction hashes and blocks from Foundry's broadcast log to deployments/<chainId>.json.
// Usage: node script/finalize-deployment.mjs <chainId> [deploymentsDir]
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const chainId = process.argv[2];
if (!chainId) {
  console.error("usage: node script/finalize-deployment.mjs <chainId> [deploymentsDir]");
  process.exit(2);
}
const dir = process.argv[3] ?? join(root, "..", "..", "deployments");
const depPath = join(dir, `${chainId}.json`);
const dep = JSON.parse(readFileSync(depPath, "utf8"));
const run = JSON.parse(readFileSync(join(root, "broadcast", "Deploy.s.sol", chainId, "run-latest.json"), "utf8"));

// Match receipts by created contract address: the transaction hashes in Foundry's broadcast log are not always
// paired with the right transaction entry, the receipt's contractAddress is authoritative.
const receipts = new Map(
  run.receipts.filter((r) => r.contractAddress).map((r) => [r.contractAddress.toLowerCase(), r]),
);
const txs = {};
let deployBlock = Infinity;
for (const tx of run.transactions) {
  if (tx.transactionType !== "CREATE") continue;
  const want = dep.addresses[tx.contractName];
  if (!want || want.toLowerCase() !== tx.contractAddress.toLowerCase()) {
    throw new Error(`broadcast ${tx.contractName} at ${tx.contractAddress} does not match ${depPath}`);
  }
  const rc = receipts.get(tx.contractAddress.toLowerCase());
  if (!rc) throw new Error(`no receipt creating ${tx.contractAddress}`);
  if (rc.status !== "0x1" && rc.status !== 1) throw new Error(`deploy tx ${rc.transactionHash} failed`);
  const blockNumber = Number(BigInt(rc.blockNumber));
  deployBlock = Math.min(deployBlock, blockNumber);
  txs[tx.contractName] = { hash: rc.transactionHash, blockNumber, gasUsed: Number(BigInt(rc.gasUsed)) };
}
for (const name of Object.keys(dep.addresses)) {
  if (!txs[name]) throw new Error(`no deploy transaction for ${name} in broadcast log`);
}
dep.transactions = txs;
dep.deployBlock = deployBlock;
writeFileSync(depPath, JSON.stringify(dep, null, 2) + "\n");
console.log(`updated ${depPath} (deployBlock ${deployBlock})`);
