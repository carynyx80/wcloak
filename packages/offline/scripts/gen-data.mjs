#!/usr/bin/env node
// Collects the data embedded in the offline file: the 28 proof vectors, the published build
// hashes and the deployment records for Robinhood Chain mainnet and testnet (when they exist).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const out = join(here, "../src/generated");
mkdirSync(out, { recursive: true });
const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null);

const vectors = readJson(join(root, "kat/proof-vectors.json"));
if (!vectors || vectors.vectors?.length !== 28) {
  console.error("offline: kat/proof-vectors.json must contain exactly 28 vectors");
  process.exit(1);
}

const h = readJson(join(root, "docs/build-hashes.json"));
const entries = h ? (Array.isArray(h.contracts) ? h.contracts.map((c) => [c.name, c]) : Object.entries(h.contracts ?? {})) : [];
const hashes = {
  chainId: h?.chainId ?? null,
  blockNumber: h?.blockNumber ?? null,
  gitCommit: h?.gitCommit ?? null,
  contracts: entries.map(([name, c]) => ({
    name,
    address: c.address ?? null,
    codeHash: c.maskedCodeHash ?? c.codeHash,
    immutables: c.immutableReferences ?? c.immutables ?? [],
  })),
};

const deployments = {};
for (const id of ["4663", "46630"]) {
  const d = readJson(join(root, `deployments/${id}.json`));
  if (d?.addresses) deployments[id] = { addresses: d.addresses, blockNumber: d.blockNumber ?? null, gitCommit: d.gitCommit ?? null };
}

writeFileSync(
  join(out, "data.json"),
  JSON.stringify({ vectors: vectors.vectors.map(({ no, corruption, expected, digest, root, leaf, sig }) => ({ no, corruption, expected, digest, root, leaf, sig })), notice: vectors.notice, hashes, deployments }) + "\n",
);
console.log(`offline: 28 vectors, ${hashes.contracts.length} build hashes, ${Object.keys(deployments).length} deployment records`);
