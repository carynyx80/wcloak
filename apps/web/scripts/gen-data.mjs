#!/usr/bin/env node
/**
 * Copies checked-in verification data into src/generated so the app bundles it:
 * the 28 proof vectors, published build hashes (if any), deployment records (if any)
 * and the SHA-256 of the committed offline verifier file.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..");
const root = join(web, "../..");
const gen = join(web, "src/generated");
mkdirSync(gen, { recursive: true });

const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null);

const vectors = readJson(join(root, "kat/proof-vectors.json"));
if (!vectors || !Array.isArray(vectors.vectors) || vectors.vectors.length !== 28) {
  console.error("gen-data: kat/proof-vectors.json must contain exactly 28 vectors");
  process.exit(1);
}
writeFileSync(join(gen, "proof-vectors.json"), JSON.stringify(vectors) + "\n");

// docs/build-hashes.json is written by packages/contracts/script/BuildHashes.ts:
// { chainId, blockNumber, gitCommit, contracts: { [name]: { address, maskedCodeHash, immutableReferences } } }.
// Normalised here to one list; the page compares only when chainId matches the active chain.
const hashes = readJson(join(root, "docs/build-hashes.json"));
function normaliseHashes(h) {
  if (!h) return { chainId: null, blockNumber: null, gitCommit: null, contracts: [] };
  const entries = Array.isArray(h.contracts) ? h.contracts.map((c) => [c.name, c]) : Object.entries(h.contracts ?? {});
  return {
    chainId: h.chainId ?? null,
    blockNumber: h.blockNumber ?? null,
    gitCommit: h.gitCommit ?? null,
    contracts: entries.map(([name, c]) => ({
      name,
      address: c.address ?? null,
      codeHash: c.maskedCodeHash ?? c.codeHash,
      immutables: c.immutableReferences ?? c.immutables ?? [],
    })),
  };
}
writeFileSync(join(gen, "build-hashes.json"), JSON.stringify(normaliseHashes(hashes), null, 2) + "\n");

const deployments = {};
for (const id of ["4663", "46630"]) {
  const d = readJson(join(root, `deployments/${id}.json`));
  if (d) deployments[id] = d;
}
writeFileSync(join(gen, "deployments.json"), JSON.stringify(deployments, null, 2) + "\n");

const offline = join(web, "public/offline/qcloak-verify.html");
const sha = existsSync(offline) ? createHash("sha256").update(readFileSync(offline)).digest("hex") : null;
const size = existsSync(offline) ? readFileSync(offline).length : 0;
writeFileSync(join(gen, "offline.json"), JSON.stringify({ sha256: sha, bytes: size }, null, 2) + "\n");

console.log(`gen-data: 28 vectors, ${hashes ? "build hashes" : "no build hashes yet"}, ${Object.keys(deployments).length} deployment records, offline sha ${sha ? sha.slice(0, 12) : "missing"}`);
