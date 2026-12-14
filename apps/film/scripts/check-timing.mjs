// Checks that every headline in docs/film/storyboard.md first shows within one frame of its cue, in both cuts.
import { createRequire } from "node:module"; import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const require = createRequire(import.meta.url); const { chromium } = require("/opt/node-tools/node_modules/playwright");
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const srv = http.createServer((q, r) => { const p = path.join(ROOT, new URL(q.url, "http://x").pathname); if (!fs.existsSync(p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": p.endsWith(".js") ? "text/javascript" : p.endsWith(".html") ? "text/html" : "application/octet-stream" }); fs.createReadStream(p).pipe(r); });
await new Promise((r) => srv.listen(0, r));
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const cues = [3.5, 6.5, 10.0, 15.0, 18.5, 24.5, 29.0, 34.5, 37.0, 40.5, 44.5, 48.0, 52.5, 55.0, 57.5, 60.5, 63.0];
for (const mode of ["main", "vertical"]) {
  const pg = await b.newPage({ viewport: mode === "main" ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 } });
  await pg.goto(`http://127.0.0.1:${srv.address().port}/src/index.html`); await pg.evaluate((m) => window.setup(m), mode);
  let bad = 0;
  for (const c of cues) {
    const f = Math.round(c * 30);
    const r = await pg.evaluate(([f, c]) => { const out = []; for (const k of [-1, 0, 1]) { window.renderAt((f + k) / 30); out.push(window.FILM.headlines().includes(c)); } return out; }, [f, c]);
    const first = r[0] ? f - 1 : r[1] ? f : r[2] ? f + 1 : null;
    const ok = first !== null && Math.abs(first - f) <= 1 && !r[0];
    if (!ok) bad++;
    console.log(mode, c, "cue frame", f, "first visible frame", first, ok ? "OK" : "FAIL");
  }
  console.log(mode, bad ? `${bad} FAIL` : "all within 1 frame");
}
await b.close(); srv.close();
