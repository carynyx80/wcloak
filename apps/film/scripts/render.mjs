#!/usr/bin/env node
// Deterministic renderer: serves apps/film over localhost, steps T = frame / 30
// in headless Chromium (Playwright), screenshots each frame and pipes PNGs into
// ffmpeg. Frame ranges are split over parallel workers, then concatenated.
//
//   node scripts/render.mjs --mode main|vertical [--workers 4] [--from 0 --to 2160]
//   node scripts/render.mjs --stills --mode main --times 3.5,10,24 --outdir /tmp/x
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = require("/opt/node-tools/node_modules/playwright")); }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FPS = 30, FRAMES = 2160;
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith("--")) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith("--") ? arr[i + 1] : true]); return acc;
}, []));
const mode = args.mode || "main";
const exe = process.env.CHROMIUM_PATH || undefined;

const MIME = { ".html": "text/html", ".js": "text/javascript", ".woff2": "font/woff2", ".png": "image/png" };
function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { rsp.writeHead(404); rsp.end(); return; }
      rsp.writeHead(200, { "content-type": MIME[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(rsp);
    });
    srv.listen(0, "127.0.0.1", () => res(srv));
  });
}

async function openPage(port) {
  const browser = await chromium.launch({ executablePath: exe, args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--force-color-profile=srgb"] });
  const [w, h] = mode === "vertical" ? [1080, 1920] : [1920, 1080];
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => console.error("pageerror", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.error("console", m.text()); });
  await page.goto(`http://127.0.0.1:${port}/src/index.html`);
  await page.evaluate((m) => window.setup(m), mode);
  return { browser, page, w, h };
}

async function shot(page, w, h, t) {
  await page.evaluate((tt) => window.renderAt(tt), t);
  return page.screenshot({ type: "png", clip: { x: 0, y: 0, width: w, height: h }, animations: "disabled", caret: "hide" });
}

async function stills() {
  const srv = await serve(); const { browser, page, w, h } = await openPage(srv.address().port);
  const outdir = args.outdir || path.join(ROOT, "out", "stills"); fs.mkdirSync(outdir, { recursive: true });
  for (const ts of String(args.times).split(",")) {
    const t = Number(ts); const buf = await shot(page, w, h, t);
    const f = path.join(outdir, `${mode}-${t.toFixed(2)}.png`); fs.writeFileSync(f, buf); console.log(f);
  }
  await browser.close(); srv.close();
}

async function worker(port, from, to, segPath) {
  const { browser, page, w, h } = await openPage(port);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-",
    "-c:v", "libx264", "-preset", "medium", "-crf", "12", "-pix_fmt", "yuv420p", "-r", String(FPS), segPath], { stdio: ["pipe", "inherit", "inherit"] });
  const t0 = Date.now();
  for (let f = from; f < to; f++) {
    const buf = await shot(page, w, h, f / FPS);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if ((f - from) % 60 === 0) console.log(`[${mode} ${from}-${to}] frame ${f} ${(((Date.now() - t0) / 1000) / (f - from + 1)).toFixed(2)} s/frame`);
  }
  ff.stdin.end(); await new Promise((r) => ff.on("close", r)); await browser.close();
}

async function render() {
  const nW = Number(args.workers || 4); const from = Number(args.from || 0), to = Number(args.to || FRAMES);
  const srv = await serve(); const port = srv.address().port;
  const tmp = path.join(ROOT, "out", `seg-${mode}`); fs.mkdirSync(tmp, { recursive: true });
  const per = Math.ceil((to - from) / nW); const segs = [];
  const jobs = [];
  for (let i = 0; i < nW; i++) {
    const a = from + i * per, b = Math.min(to, a + per); if (a >= b) continue;
    const seg = path.join(tmp, `seg${i}.mp4`); segs.push(seg); jobs.push(worker(port, a, b, seg));
  }
  await Promise.all(jobs); srv.close();
  const list = path.join(tmp, "list.txt"); fs.writeFileSync(list, segs.map((s) => `file '${s}'`).join("\n"));
  const outFile = path.join(ROOT, "out", args.out || `${mode === "vertical" ? "vertical" : "main"}-silent.mp4`);
  await new Promise((r, j) => spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", outFile], { stdio: "inherit" }).on("close", (c) => (c ? j(new Error("concat")) : r())));
  console.log("wrote", outFile);
}

(args.stills ? stills() : render()).catch((e) => { console.error(e); process.exit(1); });
