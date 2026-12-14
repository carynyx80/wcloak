#!/usr/bin/env node
// Copies the built single file into the web app's public folder and prints its SHA-256.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const built = join(here, "../dist/index.html");
const dest = join(here, "../../../apps/web/public/offline/qcloak-verify.html");
const html = readFileSync(built, "utf8");
if (/<(script|link)[^>]+(src|href)=["']https?:/i.test(html)) {
  console.error("offline: built file references an external resource");
  process.exit(1);
}
mkdirSync(dirname(dest), { recursive: true });
copyFileSync(built, dest);
const sha = createHash("sha256").update(readFileSync(dest)).digest("hex");
console.log(`offline: wrote ${dest} (${readFileSync(dest).length} bytes) sha256 ${sha}`);
