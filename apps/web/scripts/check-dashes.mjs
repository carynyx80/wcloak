#!/usr/bin/env node
/**
 * Copy style: no em dash (U+2014) or en dash (U+2013) anywhere in the web
 * source, the shared config copy or the offline verifier source. Rewrite the
 * sentence instead (period, comma, colon or parentheses). Generated files are
 * skipped; their inputs are checked here or upstream.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../..");
const dirs = ["apps/web/src", "packages/config/src", "packages/offline/src"].map((d) => join(root, d));
const banned = /[–—]/;

function* walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) {
      if (f === "generated" || f === "node_modules") continue;
      yield* walk(p);
    } else if (/\.(tsx?|css|mjs|js|html|json|md)$/.test(f)) yield p;
  }
}

const problems = [];
for (const dir of dirs) {
  if (!existsSync(dir)) continue;
  for (const file of walk(dir)) {
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (banned.test(line)) problems.push(`${relative(root, file)}:${i + 1} ${line.trim().slice(0, 100)}`);
      });
  }
}

if (problems.length) {
  console.error(`check-dashes: ${problems.length} em/en dash(es) found. Rewrite the sentence without them.\n  ` + problems.join("\n  "));
  process.exit(1);
}
console.log("check-dashes: clean");
