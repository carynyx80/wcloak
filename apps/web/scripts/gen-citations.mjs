#!/usr/bin/env node
/**
 * Resolves every { type: "cite", file, symbol } block in src/content to a line
 * number in packages/contracts/src/<file>, so citations never drift. Fails the
 * build if a symbol cannot be found exactly once-first.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..");
const contracts = join(web, "../../packages/contracts/src");
const contentDir = join(web, "src/content");
const out = join(web, "src/generated/citations.json");

const re = /type:\s*"cite"\s*,\s*file:\s*"([^"]+)"\s*,\s*symbol:\s*"((?:[^"\\]|\\.)*)"/g;
const pairs = new Map();
for (const f of readdirSync(contentDir).filter((f) => f.endsWith(".ts"))) {
  const src = readFileSync(join(contentDir, f), "utf8");
  for (const m of src.matchAll(re)) pairs.set(`${m[1]}:${JSON.parse(`"${m[2]}"`)}`, { file: m[1], symbol: JSON.parse(`"${m[2]}"`) });
}

const result = {};
const missing = [];
for (const [key, { file, symbol }] of pairs) {
  const path = join(contracts, file);
  if (!existsSync(path)) {
    missing.push(`${key} (file not found)`);
    continue;
  }
  const lines = readFileSync(path, "utf8").split("\n");
  const idx = lines.findIndex((l) => l.includes(symbol));
  if (idx < 0) missing.push(key);
  else result[key] = idx + 1;
}

if (missing.length) {
  console.error(`gen-citations: could not resolve:\n  ${missing.join("\n  ")}`);
  process.exit(1);
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(result, null, 2) + "\n");
console.log(`gen-citations: ${Object.keys(result).length} citations resolved`);
