#!/usr/bin/env node
/**
 * Source hygiene for apps/web/src (spec §0, §16):
 *  - no TODO / FIXME / mock / dummy / lorem
 *  - no literal product name outside src/config and src/content (use brand.name)
 *  - no banned marketing words
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../src");

function* walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) {
      if (f === "generated") continue;
      yield* walk(p);
    } else if (/\.(tsx?|css|mjs|js)$/.test(f)) yield p;
  }
}

const rules = [
  { re: /\b(TODO|FIXME)\b/, why: "unfinished-work marker" },
  { re: /\b(mock|dummy|lorem)\b/i, why: "placeholder word", skipTests: true },
  { re: /\b(unhackable|military[- ]grade|guaranteed?)\b/i, why: "banned claim" },
  { re: /\b(profit|returns on|yield farming|moon ?shot|to the moon|100x)\b/i, why: "profit language" },
];
const nameRe = /Qcloak/;

const problems = [];
for (const file of walk(src)) {
  const rel = relative(src, file);
  const isTest = /\.test\.tsx?$/.test(file);
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    for (const r of rules) {
      if (r.skipTests && isTest) continue;
      if (r.re.test(line)) problems.push(`${rel}:${i + 1} ${r.why}: ${line.trim().slice(0, 100)}`);
    }
    if (nameRe.test(line) && !rel.startsWith("config/") && !rel.startsWith("content/")) {
      problems.push(`${rel}:${i + 1} literal product name (use brand.name): ${line.trim().slice(0, 100)}`);
    }
  });
}

if (problems.length) {
  console.error(`check-source: ${problems.length} problem(s)\n  ` + problems.join("\n  "));
  process.exit(1);
}
console.log("check-source: clean");
