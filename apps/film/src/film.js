/*
 * Qcloak film. Every frame is a pure function of the global time T (seconds).
 * Layers: Canvas 2D content (type, lattice, cards, particles) composited in a
 * WebGL pass over a fabric/fog/thread shader, with bloom, chromatic
 * aberration (scene 3 only), glitch, flash, vignette and grain.
 * Timing contract: docs/film/storyboard.md
 */
(function () {
  "use strict";

  const P = {
    ink: "#07080c", weave: "#0f1118", mist: "#ece9f3", shade: "#8e8a9f",
    moon: "#6ff0d2", ember: "#ff5a6e", lamp: "#f3c56b", seam: "#1d2130",
  };
  const RGB = (h) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
  const rgba = (h, a) => { const [r, g, b] = RGB(h); return `rgba(${r},${g},${b},${a})`; };
  const MONO = '"IBM Plex Mono"';

  // ---------- math ----------
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const pr = (t, a, b) => clamp((t - a) / (b - a));
  const eo3 = (k) => 1 - (1 - k) ** 3;
  const eo4 = (k) => 1 - (1 - k) ** 4;
  const eo5 = (k) => 1 - (1 - k) ** 5;
  const ei3 = (k) => k * k * k;
  const ei2 = (k) => k * k;
  const eio3 = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
  const eio5 = (k) => (k < 0.5 ? 16 * k ** 5 : 1 - (-2 * k + 2) ** 5 / 2);
  const eoX = (k) => (k >= 1 ? 1 : 1 - 2 ** (-10 * k));
  const eiX = (k) => (k <= 0 ? 0 : 2 ** (10 * k - 10));
  const eoB = (k, c1 = 1.70158) => { const c3 = c1 + 1; return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2; };
  const decay = (t, t0, rate) => (t < t0 ? 0 : Math.exp(-(t - t0) * rate));
  function hash(n) {
    n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0; n ^= n >>> 4;
    n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296;
  }
  const R = (i, s = 0) => hash((i * 7919 + s * 104729 + 13) | 0);
  const HEX = "0123456789abcdef";
  const genHex = (n, seed) => { let s = ""; for (let i = 0; i < n; i++) s += HEX[Math.floor(R(i, seed) * 16)]; return s; };
  const wob = (t, f = 1) => Math.sin(t * 93.1 * f) * 0.6 + Math.sin(t * 57.7 * f + 1.3) * 0.4;

  // ---------- content data ----------
  const PUB = "04" + genHex(128, 11); // 130 chars, example key
  const SIG = genHex(64, 12) + genHex(64, 13) + "1c"; // r + s + v = 130 chars
  const PRIV = genHex(64, 14);
  const ROOT = "0x" + genHex(64, 15);
  const ADDRS = [
    ["QcloakVault", "0x50a9B0dbd75C5b0c680710dd75A8EB408E59D059"],
    ["WotsVerifier", "0x7b01198C83Bc5790510489413Fa134B3Abfe40dB"],
    ["QcloakVerifierRouter", "0xe442D649352D11BBf8C0487FeE670C85A48012DC"],
    ["EcdsaVerifier", "0x09170D6364644b6ac024747a999a5932d8e4e60b"],
    ["QcloakKeys", "0x5E1Fa075Bf399BBAaAEB6D1743acd2B43Ce27e5D"],
  ];
  // the 28 known answer vectors of kat/proof-vectors.json
  const KAT = [
    [1, "none", 0], [2, "none", 1], [3, "none", 511], [4, "none", 512], [5, "none", 1022], [6, "none", 1023],
    [7, "none", 0], [8, "none", 1], [9, "none", 511], [10, "none", 512], [11, "none", 1022], [12, "none", 1023],
    [13, "none", 0], [14, "none", 1], [15, "leaf header byte 3", 0], [16, "pubSeed byte 0", 1],
    [17, "pubSeed byte 31", 511], [18, "chain 0 byte 0", 512], [19, "chain 10 byte 17", 1022],
    [20, "chain 33 byte 5", 1023], [21, "chain 63 byte 31", 0], [22, "checksum chain 64 byte 0", 1],
    [23, "checksum chain 66 byte 31", 511], [24, "auth level 0 byte 0", 512], [25, "auth level 4 byte 9", 1022],
    [26, "auth level 9 byte 31", 1023], [27, "digest byte 0", 0], [28, "expected root byte 31", 1],
  ];

  // ---------- state ----------
  let W, H, V, T = 0;
  let out, gl, U, c2, x, cb, xb, logo, tex = {};
  const sprite = {};

  // ---------- 2D helpers ----------
  function font(px, w = 400, fam = "Manrope", it = false) { x.font = `${it ? "italic " : ""}${w} ${px}px ${fam}`; }
  function rr(px, py, w, h, r) { x.beginPath(); x.roundRect(px, py, w, h, r); }
  function makeSprite(col) {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, rgba(col, 1)); gr.addColorStop(0.18, rgba(col, 0.55)); gr.addColorStop(0.5, rgba(col, 0.12)); gr.addColorStop(1, rgba(col, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return c;
  }
  function glow(col, px, py, r, a) {
    if (a <= 0.002) return; x.globalAlpha = Math.min(1, a); x.drawImage(sprite[col], px - r, py - r, r * 2, r * 2); x.globalAlpha = 1;
  }
  function line(x1, y1, x2, y2, col, a, w = 1) {
    x.globalAlpha = a; x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke(); x.globalAlpha = 1;
  }
  // crisp 1px horizontal/vertical seam
  function seamH(x1, x2, y, col, a) { x.globalAlpha = a; x.fillStyle = col; x.fillRect(Math.round(x1), Math.round(y), Math.round(x2 - x1), 1); x.globalAlpha = 1; }
  function seamV(xx, y1, y2, col, a) { x.globalAlpha = a; x.fillStyle = col; x.fillRect(Math.round(xx), Math.round(y1), 1, Math.round(y2 - y1)); x.globalAlpha = 1; }

  function label(txt, px, py, o = {}) {
    const size = o.size || (V ? 22 : 17);
    x.save(); font(size, o.w || 600, o.mono ? MONO : "Manrope"); x.letterSpacing = o.ls ?? `${size * 0.2}px`;
    x.textAlign = o.align || "left"; x.textBaseline = o.base || "alphabetic"; x.fillStyle = o.col || P.shade; x.globalAlpha = o.a ?? 1;
    x.fillText(o.upper === false ? txt : txt.toUpperCase(), px, py); x.restore();
  }
  function text(txt, px, py, o = {}) {
    x.save(); font(o.size || 24, o.w || 400, o.fam || "Manrope", o.it); x.textAlign = o.align || "left";
    x.textBaseline = o.base || "alphabetic"; x.fillStyle = o.col || P.mist; x.globalAlpha = o.a ?? 1;
    if (o.ls) x.letterSpacing = o.ls; if (o.tab) x.fontVariantNumeric = "tabular-nums";
    x.fillText(txt, px, py); const w = x.measureText(txt).width; x.restore(); return w;
  }
  function measure(txt, size, w = 400, fam = "Manrope", it = false) { font(size, w, fam, it); return x.measureText(txt).width; }

  // small chip "simulation" / "example"
  function chip(txt, px, py, col, a = 1, align = "left") {
    const size = V ? 19 : 15; font(size, 500, MONO); x.letterSpacing = "1px";
    const w = x.measureText(txt).width + size * 1.4, h = size * 1.75;
    const x0 = align === "center" ? px - w / 2 : align === "right" ? px - w : px;
    x.save(); x.globalAlpha = a; rr(x0, py - h / 2, w, h, h / 2); x.fillStyle = rgba(col, 0.08); x.fill();
    x.strokeStyle = rgba(col, 0.55); x.lineWidth = 1; x.stroke(); x.fillStyle = col; x.textBaseline = "middle"; x.textAlign = "left";
    x.fillText(txt, x0 + size * 0.7, py + 1); x.restore(); x.letterSpacing = "0px"; return w;
  }

  // ---------- kinetic headline ----------
  function parseRich(s) {
    const segs = []; let em = false, buf = "";
    for (const ch of s) { if (ch === "*") { if (buf) segs.push({ t: buf, em }); buf = ""; em = !em; } else buf += ch; }
    if (buf) segs.push({ t: buf, em }); return segs;
  }
  /** lines appear letter by letter at exactly t0 (first glyph moves on the next frame), leave from t1 */
  const HL = []; // debug: headlines with visible glyphs this frame
  function headline(lines, t0, t1, o = {}) {
    if (T < t0 || (t1 != null && T > t1 + 1.4)) return;
    const size = o.size || (V ? 84 : 76), lh = size * 1.16, accent = o.accent || P.moon;
    const cx = o.x ?? W / 2, cy = o.y ?? (V ? 360 : 200), n = lines.length, top = cy - (n * lh) / 2;
    const st = o.stagger ?? 0.02;
    let idx = 0;
    x.save(); x.textBaseline = "alphabetic"; x.textAlign = "left";
    lines.forEach((ln, li) => {
      const segs = parseRich(ln); const chars = []; let xx = 0;
      for (const sg of segs) {
        const f = sg.em ? `italic 380 ${size}px Fraunces` : `340 ${size}px Fraunces`; x.font = f;
        for (let i = 0; i < sg.t.length; i++) chars.push({ ch: sg.t[i], x: xx + x.measureText(sg.t.slice(0, i)).width, f, col: sg.em ? accent : P.mist });
        xx += x.measureText(sg.t).width;
      }
      const x0 = o.align === "left" ? cx : cx - xx / 2, base = top + lh * (li + 0.8);
      x.save(); x.beginPath(); x.rect(x0 - size, base - size * 1.08, xx + size * 2, size * 1.42); x.clip();
      for (const c of chars) {
        if (c.ch === " ") { idx++; continue; }
        const s0 = t0 + idx * st; const k = eo4(pr(T, s0, s0 + 0.8));
        let ko = 0; if (t1 != null) { const e0 = t1 + idx * 0.008; ko = ei3(pr(T, e0, e0 + 0.42)); }
        const a = Math.min(1, k * 1.4) * (1 - ko);
        idx++; if (a <= 0.003) continue;
        if (!HL.includes(t0)) HL.push(t0);
        x.globalAlpha = a; x.font = c.f; x.fillStyle = c.col;
        x.fillText(c.ch, x0 + c.x, base + (1 - k) * size * 0.95 - ko * size * 0.9);
      }
      x.restore();
    });
    x.restore(); x.globalAlpha = 1;
  }

  // ---------- hex block ----------
  const hexCache = {};
  function hexLayout(key, str, cx, cy, size, cols, group = 4) {
    const k = `${key}|${cx}|${cy}|${size}|${cols}`; if (hexCache[k]) return hexCache[k];
    font(size, 400, MONO); const cw = x.measureText("0").width, gap = cw * 0.65, lh = size * 1.6;
    const rows = Math.ceil(str.length / cols), lineW = cols * cw + (Math.ceil(cols / group) - 1) * gap;
    const pos = [];
    for (let i = 0; i < str.length; i++) {
      const r = Math.floor(i / cols), c = i % cols;
      pos.push({ x: cx - lineW / 2 + c * cw + Math.floor(c / group) * gap + cw / 2, y: cy - ((rows - 1) * lh) / 2 + r * lh });
    }
    return (hexCache[k] = { pos, cw, lh, lineW, rows, size, h: rows * lh, str });
  }
  /** fn(i) -> {a, col, glow, dx, dy, rot} or null */
  function drawHex(L, fn) {
    font(L.size, 400, MONO); x.textAlign = "center"; x.textBaseline = "middle";
    for (let i = 0; i < L.str.length; i++) {
      const s = fn(i); if (!s || s.a <= 0.003) continue; const p = L.pos[i];
      if (s.glow) glow(s.gcol || s.col, p.x + (s.dx || 0), p.y + (s.dy || 0), L.size * 1.3, s.glow);
      x.globalAlpha = s.a; x.fillStyle = s.col;
      if (s.rot) { x.save(); x.translate(p.x + s.dx, p.y + s.dy); x.rotate(s.rot); x.fillText(L.str[i], 0, 0); x.restore(); }
      else x.fillText(L.str[i], p.x + (s.dx || 0), p.y + (s.dy || 0));
    }
    x.globalAlpha = 1;
  }

  // ---------- camera ----------
  function shake(t0, amp, rate) { const d = decay(T, t0, rate); return d ? [amp * d * wob(T), amp * d * wob(T + 3.7, 1.13)] : [0, 0]; }
  function cam(s, ox = 0, oy = 0, rot = 0, fx = W / 2, fy = H / 2) {
    x.translate(W / 2 + ox, H / 2 + oy); x.rotate(rot); x.scale(s, s); x.translate(-fx, -fy);
  }

  // ---------- lattice ----------
  /** 32x32 woven lattice. o.fill(r,c,i)->0..1 , o.flash(i)->0..1 */
  function lattice(cx, cy, size, o) {
    const n = 32, cs = size / n, x0 = cx - size / 2, y0 = cy - size / 2;
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      const i = r * n + c; const f = o.fill ? o.fill(r, c, i) : 1; if (f <= 0.003) continue;
      const fl = o.flash ? o.flash(i) : 0; const col = o.col ? o.col(i) : null;
      const chk = (r + c) & 1; const px = x0 + c * cs, py = y0 + r * cs;
      const a = (0.2 + 0.2 * (R(i, 5) > 0.5 ? 1 : 0.6)) * f + fl * 0.8;
      x.globalAlpha = Math.min(1, a) * (o.a ?? 1);
      x.fillStyle = col || (fl > 0.5 ? P.mist : P.moon);
      const inset = cs * (0.5 - 0.5 * f);
      if (chk) x.fillRect(px + cs * 0.1 + inset, py + cs * 0.32, (cs * 0.8 - inset * 2), cs * 0.36);
      else x.fillRect(px + cs * 0.32, py + cs * 0.1 + inset, cs * 0.36, (cs * 0.8 - inset * 2));
    }
    x.globalAlpha = 1;
    if (o.grid !== false) {
      const ga = (o.gridA ?? 0.22) * (o.a ?? 1);
      for (let i = 0; i <= n; i++) {
        seamH(x0, x0 + size, y0 + i * cs, P.mist, ga * (i % 8 === 0 ? 1.6 : 1));
        seamV(x0 + i * cs, y0, y0 + size, P.mist, ga * (i % 8 === 0 ? 1.6 : 1));
      }
    }
    return { x0, y0, cs };
  }

  // ---------- particles ----------
  /** closed form particle: burst from (px,py) at t0 */
  function burst(seed, count, px, py, t0, o) {
    const tt = T - t0; if (tt < 0 || tt > (o.life || 1.4) + 0.4) return;
    const drag = o.drag ?? 3, g = o.g ?? 0;
    for (let i = 0; i < count; i++) {
      const ang = (o.ang ?? 0) + (R(i, seed) - 0.5) * (o.spread ?? Math.PI * 2);
      const sp = (o.speed || 900) * (0.25 + 0.75 * R(i, seed + 1) ** 0.7);
      const life = (o.life || 1.4) * (0.4 + 0.6 * R(i, seed + 2));
      if (tt > life) continue;
      const pos = (q) => { const m = (1 - Math.exp(-drag * q)) / drag; return [px + Math.cos(ang) * sp * m, py + Math.sin(ang) * sp * m + 0.5 * g * q * q]; };
      const [ax, ay] = pos(tt), [bx, by] = pos(Math.max(0, tt - 0.035));
      const fade = 1 - tt / life; const col = o.cols[i % o.cols.length];
      line(bx, by, ax, ay, col, fade * 0.9, (o.w || 2) * (0.5 + R(i, seed + 3)));
      if (i % 3 === 0) glow(col, ax, ay, 14, fade * 0.5);
    }
  }

  // ---------- icons ----------
  function padlock(px, py, s, open, col, a) {
    x.save(); x.globalAlpha = a; x.strokeStyle = col; x.lineWidth = Math.max(2, s * 0.06); x.lineCap = "round";
    const lift = open * s * 0.22, sw = s * 0.34;
    x.beginPath(); x.moveTo(px - sw, py - s * 0.05); x.lineTo(px - sw, py - s * 0.3 - lift);
    x.arc(px, py - s * 0.3 - lift, sw, Math.PI, 0); x.lineTo(px + sw, py - s * 0.3 - lift + s * 0.18 + (1 - open) * s * 0.07); x.stroke();
    rr(px - s * 0.5, py - s * 0.08, s, s * 0.72, s * 0.12); x.fillStyle = rgba(col === P.moon ? P.moon : P.weave, col === P.moon ? 0.16 : 0.9); x.fill(); x.stroke();
    x.fillStyle = col; x.beginPath(); x.arc(px, py + s * 0.22, s * 0.08, 0, Math.PI * 2); x.fill();
    x.fillRect(px - s * 0.03, py + s * 0.24, s * 0.06, s * 0.18);
    x.restore();
  }
  function wallet(px, py, s, col, a) {
    x.save(); x.globalAlpha = a; x.strokeStyle = col; x.lineWidth = Math.max(2, s * 0.045);
    rr(px - s * 0.6, py - s * 0.4, s * 1.2, s * 0.8, s * 0.12); x.fillStyle = rgba(P.weave, 0.9); x.fill(); x.stroke();
    rr(px + s * 0.18, py - s * 0.14, s * 0.48, s * 0.28, s * 0.08); x.stroke();
    x.fillStyle = col; x.beginPath(); x.arc(px + s * 0.32, py, s * 0.05, 0, Math.PI * 2); x.fill();
    x.restore();
  }
  function check(px, py, s, col, a, k = 1) {
    x.save(); x.globalAlpha = a; x.strokeStyle = col; x.lineWidth = Math.max(2, s * 0.14); x.lineCap = "round"; x.lineJoin = "round";
    const pts = [[-0.45, 0.02], [-0.12, 0.34], [0.5, -0.36]];
    const L1 = Math.hypot(0.33, 0.32), L2 = Math.hypot(0.62, 0.7), tot = (L1 + L2) * k;
    x.beginPath(); x.moveTo(px + pts[0][0] * s, py + pts[0][1] * s);
    if (tot <= L1) { const q = tot / L1; x.lineTo(px + lerp(pts[0][0], pts[1][0], q) * s, py + lerp(pts[0][1], pts[1][1], q) * s); }
    else { x.lineTo(px + pts[1][0] * s, py + pts[1][1] * s); const q = (tot - L1) / L2; x.lineTo(px + lerp(pts[1][0], pts[2][0], q) * s, py + lerp(pts[1][1], pts[2][1], q) * s); }
    x.stroke(); x.restore();
  }

  // ---------- HUD ----------
  const SCENES = [
    [0, "The key"], [6, "Exposure"], [14, "The threat"], [22, "Qcloak"], [24, "The cloak"],
    [34, "Two keys"], [44, "Forward only"], [52, "Safety exit"], [60, "Verify"], [66, "Live"],
  ];
  function hud() {
    if (T >= 21.75 && T < 24) return;
    const a = pr(T, 0.4, 1.4) * (1 - pr(T, 70.6, 71.4)) * 0.75; if (a <= 0) return;
    let si = 0; for (let i = 0; i < SCENES.length; i++) if (T >= SCENES[i][0]) si = i;
    const m = V ? 64 : 60, size = V ? 18 : 14;
    // corner marks
    x.save(); x.globalAlpha = a * 0.5; x.fillStyle = P.mist; const L = V ? 26 : 22;
    for (const [cx, cy, sx, sy] of [[m, m, 1, 1], [W - m, m, -1, 1], [m, H - m, 1, -1], [W - m, H - m, -1, -1]]) {
      x.fillRect(cx - (sx < 0 ? 1 : 0), cy - (sy < 0 ? 1 : 0), sx * L, sy); x.fillRect(cx - (sx < 0 ? 1 : 0), cy - (sy < 0 ? 1 : 0), sx, sy * L);
    }
    x.restore();
    label("Qcloak", m + 36, m + 22, { size, a, col: P.mist, ls: `${size * 0.35}px` });
    const num = String(si + 1).padStart(2, "0");
    const k = eo4(pr(T, SCENES[si][0], SCENES[si][0] + 0.6));
    label(`${num} / 10   ${SCENES[si][1]}`, W - m - 36, m + 22, { size, a: a * k, align: "right", ls: `${size * 0.25}px` });
    const sec = Math.floor(T), fr = Math.floor((T - sec) * 30 + 1e-6);
    label(`${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}:${String(fr).padStart(2, "0")}`, m + 36, H - m - 12, { size, a: a * 0.8, mono: true, w: 400, ls: "1px" });
    label("Robinhood Chain", W - m - 36, H - m - 12, { size, a: a * 0.8, align: "right" });
  }

  // =====================================================================
  // SCENES
  // =====================================================================
  const L1 = () => (V ? hexLayout("pub1", PUB, W / 2, 1010, 36, 24) : hexLayout("pub1", PUB, W / 2, 600, 31, 44));

  // ---- 1: the key (0 to 6) ----
  function scene1() {
    if (T > 6.2) return;
    const L = L1(), n = PUB.length;
    const out = eiX(pr(T, 5.5, 6.0));
    x.save(); cam(1 + 0.07 * eio3(pr(T, 0, 6)) + out * 0.05, 0, 0);
    const typed = clamp((T - 0.3) / 2.7) * n; const swell = eo3(pr(T, 2.0, 4.0));
    // backdrop glow behind key
    glow("moon", W / 2, L.pos[0].y + L.h / 2 - L.lh / 2, L.lineW * 0.7, 0.05 + 0.1 * swell);
    drawHex(L, (i) => {
      if (i >= typed) return null;
      const age = T - (0.3 + (i / n) * 2.7); const hot = Math.exp(-Math.max(0, age) * 7);
      const a = (0.55 + 0.35 * swell) * (1 - out);
      return { a: Math.min(1, a + hot * 0.5), col: i < 2 ? P.shade : hot > 0.3 ? P.mist : P.moon, glow: hot * 0.6 + 0.05 * swell, gcol: "moon" };
    });
    // cursor
    if (T < 3.4) {
      const ci = Math.min(n - 1, Math.floor(typed)); const p = L.pos[ci];
      const blink = T > 3.0 ? (Math.floor(T * 4) % 2 ? 0 : 1) : 1;
      x.globalAlpha = blink * pr(T, 0.1, 0.3); x.fillStyle = P.moon; x.fillRect(p.x - L.cw / 2 + (typed >= n ? L.cw : 0), p.y - L.size * 0.62, L.cw * 0.9, L.size * 1.24); x.globalAlpha = 1;
    }
    const top = L.pos[0].y - L.lh * 1.4, left = W / 2 - L.lineW / 2;
    const la = eo3(pr(T, 0.2, 1.0)) * (1 - out);
    label(V ? "Public key" : "Public key  ·  secp256k1  ·  65 bytes", left, top, { a: la * 0.9 });
    chip("example key", left + L.lineW, top - 6, P.shade, la, "right");
    seamH(left, left + L.lineW * eo4(pr(T, 0.2, 1.4)), top + 18, P.mist, 0.16 * (1 - out));
    x.restore();
    headline(V ? ["Your wallet key", "is *showing.*"] : ["Your wallet key is *showing.*"], 3.5, 5.55, V ? {} : { y: 250 });
  }

  // ---- 2: exposure (6 to 14) ----
  function L2() {
    if (V) return { card: { x: 540, y: 930, w: 880, h: 720 }, key: hexLayout("pub2", PUB, 540, 1580, 30, 26, 2) };
    return { card: { x: 560, y: 650, w: 600, h: 560 }, key: hexLayout("pub2", PUB, 1370, 650, 26, 26, 2) };
  }
  function sigLayout(cd) {
    const size = V ? 21 : 16; const cols = 32;
    font(size, 400, MONO); const cw = x.measureText("0").width; const lw = cols * cw + 3 * cw * 0.65;
    const pad = V ? 40 : 34; return hexLayout("sig" + (V ? "v" : "h"), SIG, cd.x - cd.w / 2 + pad + lw / 2, cd.y + cd.h / 2 - (V ? 120 : 112), size, cols, 8);
  }
  function card(cd, t, o) {
    // transaction card. o: press, sent, sigK, dim
    const { x: cx, y: cy, w, h } = cd; const x0 = cx - w / 2, y0 = cy - h / 2; const pad = V ? 40 : 34;
    x.save(); x.globalAlpha = o.a;
    rr(x0, y0, w, h, 22); x.fillStyle = "rgba(15,17,24,0.92)"; x.fill();
    x.strokeStyle = rgba(P.mist, 0.12); x.lineWidth = 1; x.stroke();
    if (o.sentFlash > 0) { x.strokeStyle = rgba(P.moon, o.sentFlash); x.lineWidth = 2; x.stroke(); }
    x.restore();
    const A = o.a; const fs = V ? 26 : 20;
    label("Transaction", x0 + pad, y0 + pad + 8, { a: A });
    chip("example", x0 + w - pad, y0 + pad + 2, P.shade, A, "right");
    const rows = [["From", "0x9f2c…41d7"], ["To", "0x3b71…e08a"], ["Amount", "0.25 ETH"], ["Network", "Robinhood Chain"]];
    rows.forEach(([k, v], i) => {
      const yy = y0 + pad + (V ? 78 : 64) + i * (V ? 46 : 38);
      text(k, x0 + pad, yy, { size: fs, col: P.shade, a: A });
      text(v, x0 + w - pad, yy, { size: fs, col: P.mist, a: A, align: "right", fam: v.startsWith("0x") ? MONO : "Manrope" });
      seamH(x0 + pad, x0 + w - pad, yy + (V ? 16 : 13), P.mist, 0.07 * A);
    });
    // button
    const by = y0 + pad + (V ? 260 : 218), bh = V ? 64 : 50, bw = V ? 260 : 200;
    const bs = 1 - 0.05 * Math.sin(Math.PI * pr(T, 6.75, 7.0));
    x.save(); x.translate(x0 + w - pad - bw / 2, by + bh / 2); x.scale(bs, bs); x.globalAlpha = A;
    rr(-bw / 2, -bh / 2, bw, bh, bh / 2);
    x.fillStyle = o.sent > 0 ? rgba(P.moon, 0.15 + 0.85 * (1 - o.sent * 0.85)) : P.mist; x.fill();
    if (o.sent > 0) { x.strokeStyle = P.moon; x.lineWidth = 1.5; x.stroke(); }
    x.restore();
    text(o.sent > 0.5 ? "Sent" : "Sign and send", x0 + w - pad - bw / 2 + (o.sent > 0.5 ? 12 : 0), by + bh / 2 + 1, { size: V ? 24 : 18, w: 700, col: o.sent > 0.5 ? P.moon : P.ink, a: A, align: "center", base: "middle" });
    if (o.sent > 0.5) check(x0 + w - pad - bw / 2 - 40, by + bh / 2, V ? 22 : 18, P.moon, A, eo3(pr(T, 7.0, 7.35)));
    text("Gas paid. Signature attached.", x0 + pad, by + bh / 2 + 1, { size: V ? 22 : 16, col: P.shade, a: A * eo3(pr(T, 7.1, 7.6)), base: "middle" });
    // signature header
    const L = sigLayout(cd);
    label("Signature  r · s · v", x0 + pad, L.pos[0].y - (V ? 44 : 34), { a: A * o.sigK });
  }
  function sigPath(i, L, K) {
    const a = L.pos[i], b = K.pos[i];
    const bend = (R(i, 21) - 0.5) * (V ? 500 : 420);
    const c1 = V ? [a.x + bend, a.y + 200] : [a.x + 220, a.y + bend];
    const c2p = V ? [b.x - bend * 0.6, b.y - 260] : [b.x - 260, b.y - bend * 0.6];
    return (u) => {
      const v = 1 - u;
      return [v * v * v * a.x + 3 * v * v * u * c1[0] + 3 * v * u * u * c2p[0] + u * u * u * b.x,
        v * v * v * a.y + 3 * v * v * u * c1[1] + 3 * v * u * u * c2p[1] + u * u * u * b.y];
    };
  }
  const sigT = (i) => 8.0 + (i / 130) * 0.95 + R(i, 22) * 0.25; // departure
  const SIGD = 0.6;
  function scene2() {
    if (T < 5.8 || T > 14.25) return;
    const { card: cd, key: K } = L2(); const S = sigLayout(cd);
    const out = eiX(pr(T, 13.6, 14.1)); const inK = eo5(pr(T, 6.0, 6.8));
    const cardY = (1 - inK) * (V ? 700 : 600);
    const send = 7.0; const kick = T >= send ? Math.sin(Math.PI * pr(T, send, send + 0.45)) * -26 : 0;
    const [sx, sy] = shake(send, 6, 9);
    x.save(); cam(1 + 0.03 * eio3(pr(T, 6, 14)) - out * 0.04, sx, sy);
    // card
    x.save(); x.translate(0, cardY + kick);
    card(cd, T, { a: inK * (1 - out), press: 0, sent: pr(T, send, send + 0.25), sentFlash: decay(T, send, 4) * 0.9, sigK: eo3(pr(T, 7.1, 7.6)) });
    // signature chars on card
    const typed = clamp((T - 7.15) / 0.75) * 130;
    drawHex(S, (i) => {
      if (i >= typed) return null; const dep = sigT(i); const left = pr(T, dep, dep + 0.15);
      return { a: (1 - out) * (0.85 - 0.6 * left), col: i >= 128 ? P.lamp : P.mist };
    });
    x.restore();
    // comet on send
    if (T >= send && T < send + 0.8) {
      const u = eo3(pr(T, send, send + 0.7)); const bx = cd.x + cd.w / 2 - 120, by = cd.y - cd.h / 2 + (V ? 310 : 260) + cardY + kick;
      const ex = V ? W + 200 : W + 300, ey = -200;
      for (let k = 0; k < 10; k++) { const q = Math.max(0, u - k * 0.025); const px = lerp(bx, ex, q), py = lerp(by, ey, q * q); glow("moon", px, py, 40 - k * 3, (1 - u) * (1 - k / 10) * 0.8); }
    }
    // key ghost slot
    const slotA = eo3(pr(T, 6.4, 7.4)) * (1 - out);
    const kx0 = K.pos[0].x - K.cw / 2 - 24, ky0 = K.pos[0].y - K.lh / 2 - 24, kw = K.lineW + 48, kh = K.h + 48;
    x.save(); x.globalAlpha = slotA; x.setLineDash([4, 6]); x.strokeStyle = rgba(P.mist, 0.25); rr(kx0, ky0, kw, kh, 16); x.stroke(); x.setLineDash([]); x.restore();
    label("Your public key", kx0, ky0 - 20, { a: slotA });
    const rec = eo3(pr(T, 9.4, 10.2));
    if (rec > 0) chip("now public", kx0 + kw, ky0 - 26, P.ember, rec * (1 - out), "right");
    // ghost glyphs
    drawHex(K, (i) => ({ a: 0.08 * slotA, col: P.shade }));
    // glowing connector from 10.0
    const lk = eo4(pr(T, 10.0, 10.8));
    const S0 = S.pos[64]; const A0 = V ? [cd.x, cd.y + cd.h / 2 + cardY] : [cd.x + cd.w / 2, S0.y];
    const B0 = V ? [W / 2, ky0] : [kx0, ky0 + kh / 2];
    if (lk > 0) {
      const ctrl = V ? [[A0[0] - 160, A0[1] + 60], [B0[0] + 160, B0[1] - 60]] : [[A0[0] + 120, A0[1]], [B0[0] - 120, B0[1]]];
      const bez = (u) => { const v = 1 - u; return [v ** 3 * A0[0] + 3 * v * v * u * ctrl[0][0] + 3 * v * u * u * ctrl[1][0] + u ** 3 * B0[0], v ** 3 * A0[1] + 3 * v * v * u * ctrl[0][1] + 3 * v * u * u * ctrl[1][1] + u ** 3 * B0[1]]; };
      x.save(); x.globalAlpha = (1 - out); x.strokeStyle = P.moon; x.lineWidth = 2; x.beginPath();
      for (let s = 0; s <= 40; s++) { const u = (s / 40) * lk; const [px, py] = bez(u); s ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.stroke(); x.restore();
      glow("moon", A0[0], A0[1], 30, lk * (1 - out)); glow("moon", B0[0], B0[1], 30 * lk, lk * (1 - out));
      for (let b = 0; b < 3; b++) { const u = ((T - 10.4) * 0.5 + b / 3) % 1; if (T > 10.4) { const [px, py] = bez(u); glow("moon", px, py, 26, 0.9 * (1 - out)); } }
      text("recoverable from any signature", V ? W / 2 + 40 : (A0[0] + B0[0]) / 2, V ? (A0[1] + B0[1]) / 2 - 24 : Math.max(A0[1], B0[1]) + 46, { size: V ? 22 : 16, fam: MONO, col: P.moon, a: lk * (1 - out) * 0.85, align: V ? "left" : "center", base: V ? "middle" : "alphabetic" });
    }
    // flying threads
    for (let i = 0; i < 130; i++) {
      const d = sigT(i), u = pr(T, d, d + SIGD); if (u <= 0 || u >= 1) continue;
      const path = sigPath(i, S, K); x.save(); x.lineCap = "round";
      const e = eio3(u); let [px, py] = path(Math.max(0, e - 0.0));
      for (let k = 1; k <= 7; k++) { const e2 = eio3(Math.max(0, u - k * 0.03)); const [qx, qy] = path(e2); line(px, py, qx, qy, i >= 128 ? P.lamp : P.moon, (1 - k / 8) * 0.8, 2.2 - k * 0.2); px = qx; py = qy; }
      x.restore(); const [hx, hy] = path(e); glow("moon", hx, hy, 16, 0.8);
    }
    // landed key glyphs
    drawHex(K, (i) => {
      const land = sigT(i) + SIGD; if (T < land) return null; const hot = decay(T, land, 4);
      return { a: (0.85) * (1 - out), col: hot > 0.4 ? P.mist : P.moon, glow: hot * 0.8 + 0.05, gcol: "moon" };
    });
    x.restore();
    headline(["Send one transaction."], 6.5, 9.55);
    headline(V ? ["Your public key", "is now public.", "*Forever.*"] : ["Your public key is now public.", "*Forever.*"], 10.0, 13.55, { accent: P.ember, y: V ? 400 : 200 });
  }

  // ---- 3: threat (14 to 21.75) ----
  const STABS = [19.0, 20.0, 21.0, 21.5];
  function L3() {
    if (V) return { grid: { x: 540, y: 960, s: 640 }, key: hexLayout("pub3", PUB, 540, 1560, 30, 26, 2), priv: hexLayout("priv3", PRIV, 540, 1560, 34, 16) };
    return { grid: { x: 560, y: 650, s: 540 }, key: hexLayout("pub3", PUB, 1370, 650, 26, 26, 2), priv: hexLayout("priv3", PRIV, 1370, 650, 32, 16) };
  }
  const qStep = (t) => clamp(Math.floor((t - 14.5) / 0.5) + 1, 0, 10); // 1 qubit -> 10 qubits at 19.0
  function crackSegs(si, cx, cy, sz) {
    const segs = []; const N = 5 + si * 2;
    for (let b = 0; b < N; b++) {
      let ang = R(b, 40 + si) * Math.PI * 2, px = cx, py = cy; const len = sz * (0.35 + 0.6 * R(b, 50 + si));
      const pts = [[px, py]]; const steps = 6;
      for (let k = 0; k < steps; k++) { ang += (R(b * 7 + k, 60 + si) - 0.5) * 0.9; px += Math.cos(ang) * len / steps; py += Math.sin(ang) * len / steps * 0.7; pts.push([px, py]); }
      segs.push(pts);
    }
    return segs;
  }
  function scene3() {
    if (T < 14 || T >= 21.75) return;
    const { grid: G, key: K, priv: PK } = L3();
    const tens = pr(T, 14, 21.75);
    const [sx, sy] = STABS.reduce((acc, s) => { const v = shake(s, 14, 10); return [acc[0] + v[0], acc[1] + v[1]]; }, [0, 0]);
    x.save(); cam(1.0 + 0.06 * eio3(tens), sx, sy);
    // --- qubit grid ---
    const ga = eo3(pr(T, 14.0, 14.6));
    const q = qStep(T); const tq = 14.5 + (q - 1) * 0.5; const split = q > 0 ? eo4(pr(T, tq, tq + 0.35)) : 1;
    const cols = 2 ** Math.ceil(q / 2), rows = 2 ** Math.floor(q / 2);
    const pcols = 2 ** Math.ceil(Math.max(0, q - 1) / 2), prows = 2 ** Math.floor(Math.max(0, q - 1) / 2);
    const gx0 = G.x - G.s / 2, gy0 = G.y - G.s / 2;
    x.save(); x.globalAlpha = ga; x.strokeStyle = rgba(P.mist, 0.18); x.lineWidth = 1; x.strokeRect(gx0 - 0.5, gy0 - 0.5, G.s + 1, G.s + 1); x.restore();
    const n = cols * rows; const waveOn = eo3(pr(T, 16.0, 17.0));
    for (let i = 0; i < n; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      // previous position (parent cell) for split animation
      const pc = Math.floor(c * pcols / cols), prr = Math.floor(r * prows / rows);
      const cw = lerp(G.s / pcols, G.s / cols, split), ch = lerp(G.s / prows, G.s / rows, split);
      const px = lerp(gx0 + pc * G.s / pcols, gx0 + c * G.s / cols, split), py = lerp(gy0 + prr * G.s / prows, gy0 + r * G.s / rows, split);
      const cxp = px + cw / 2, cyp = py + ch / 2;
      const amp = 0.5 + 0.5 * Math.sin((cxp - gx0) / G.s * Math.PI * 6 - T * 5.0 + (cyp - gy0) / G.s * 2.0);
      const per = waveOn * amp; const rad = Math.min(cw, ch) * 0.3;
      x.globalAlpha = ga * (0.3 + 0.55 * per);
      x.fillStyle = per > 0.93 ? P.mist : P.moon;
      x.beginPath(); x.arc(cxp, cyp, Math.max(1.2, rad * (0.5 + 0.5 * per)), 0, Math.PI * 2); x.fill();
      if (n <= 64) { // phase needle
        x.strokeStyle = rgba(P.ink, 0.9); x.lineWidth = Math.max(1, rad * 0.12); const ang = T * 2 + i;
        x.beginPath(); x.moveTo(cxp, cyp); x.lineTo(cxp + Math.cos(ang) * rad * 0.7, cyp + Math.sin(ang) * rad * 0.7); x.stroke();
      }
    }
    x.globalAlpha = 1;
    // period wave line sweeping
    if (waveOn > 0) {
      x.save(); x.beginPath(); x.rect(gx0, gy0, G.s, G.s); x.clip();
      const sweep = gx0 + ((T - 16.0) * 0.45 % 1) * G.s;
      const gr = x.createLinearGradient(sweep - 120, 0, sweep + 20, 0); gr.addColorStop(0, rgba(P.lamp, 0)); gr.addColorStop(1, rgba(P.lamp, 0.35 * waveOn));
      x.fillStyle = gr; x.fillRect(sweep - 120, gy0, 140, G.s); seamV(sweep + 20, gy0, gy0 + G.s, P.lamp, 0.9 * waveOn);
      x.strokeStyle = rgba(P.lamp, 0.8 * waveOn); x.lineWidth = 2; x.beginPath();
      for (let s = 0; s <= 120; s++) { const px = gx0 + (s / 120) * G.s; const py = G.y + Math.sin((px - gx0) / G.s * Math.PI * 6 - T * 5) * G.s * 0.18; s ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.stroke(); x.restore();
    }
    const states = 2 ** q;
    label(`${q} ${q === 1 ? "qubit" : "qubits"}`, gx0, gy0 - 22, { a: ga, col: P.mist });
    text(`${states.toLocaleString("en-US")} states`, gx0 + G.s, gy0 - 22, { size: V ? 24 : 18, fam: MONO, col: P.moon, a: ga, align: "right", tab: true });
    chip("simulation", gx0, gy0 + G.s + 30, P.lamp, ga);
    if (waveOn > 0) text("period found", gx0 + G.s, gy0 + G.s + 36, { size: V ? 22 : 16, fam: MONO, col: P.lamp, a: waveOn * pr(T, 17.5, 18.0), align: "right" });
    // --- the key cracks ---
    const kc = { x: K.pos[0].x - K.cw / 2 + K.lineW / 2, y: K.pos[0].y - K.lh / 2 + K.h / 2 };
    const ka = eo3(pr(T, 14.0, 14.6));
    const crackR = (T < 20 ? 0 : eo3(pr(T, 20.0, 21.6))) * K.lineW * 0.75;
    // private key underneath
    const pa = pr(T, 20.0, 21.2);
    if (pa > 0) {
      x.save(); x.beginPath(); x.arc(kc.x, kc.y, crackR + 2, 0, Math.PI * 2); x.clip();
      glow("ember", kc.x, kc.y, K.lineW * 0.7, 0.35 * pa);
      drawHex(PK, (i) => ({ a: 0.95, col: P.ember, glow: 0.25 + 0.5 * decay(T, 21.5, 3), gcol: "ember" }));
      x.restore();
    }
    drawHex(K, (i) => {
      const p = K.pos[i]; const d = Math.hypot(p.x - kc.x, p.y - kc.y);
      const fall = d < crackR ? pr(T, 20.0 + d / (K.lineW * 0.75) * 1.6, 20.0 + d / (K.lineW * 0.75) * 1.6 + 0.6) : 0;
      if (fall >= 1) return null;
      const ang = Math.atan2(p.y - kc.y, p.x - kc.x); const f2 = eo3(fall);
      return { a: ka * 0.85 * (1 - fall), col: P.mist, dx: Math.cos(ang) * 60 * f2, dy: Math.sin(ang) * 60 * f2 + 140 * fall * fall, rot: (R(i, 70) - 0.5) * 2 * f2 };
    });
    // crack lines
    STABS.forEach((s, si) => {
      const g = eo4(pr(T, s, s + 0.14)); if (g <= 0) return;
      const segs = crackSegs(si, kc.x + (R(si, 80) - 0.5) * 120, kc.y + (R(si, 81) - 0.5) * 50, K.lineW * 0.7);
      x.save(); x.strokeStyle = P.mist; x.lineWidth = 1.5; x.globalAlpha = 0.85 * (1 - 0.4 * pr(T, s + 0.5, s + 1.5));
      for (const pts of segs) { x.beginPath(); const m = Math.max(1, Math.floor(pts.length * g)); x.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < m; k++) x.lineTo(pts[k][0], pts[k][1]); x.stroke(); }
      x.restore(); glow("mist", kc.x, kc.y, 120, decay(T, s, 8) * 0.8);
    });
    const kx0 = K.pos[0].x - K.cw / 2 - 24, ky0 = K.pos[0].y - K.lh / 2 - 24, kh = K.h + 48;
    label(T < 20.4 ? "Your public key" : "Private key", kx0, ky0 - 20, { a: ka, col: T < 20.4 ? P.shade : P.ember });
    if (T > 20.4) chip("derived", kx0 + K.lineW + 48, ky0 - 26, P.ember, eo3(pr(T, 20.4, 20.8)), "right");
    x.restore();
    headline(V ? ["A large quantum", "computer could turn it", "into your *private key.*"] : ["A large quantum computer could", "turn it into your *private key.*"], 15.0, 18.05, { accent: P.ember, y: V ? 400 : 200 });
    headline(V ? ["*Shor’s algorithm.*", "Same math,", "faster machine."] : ["*Shor’s algorithm.*", "Same math, faster machine."], 18.5, null, { accent: P.lamp, y: V ? 400 : 200 });
  }

  // ---- 4 + logo (22.9 to 24.5) ----
  function logoBlock(cx, cy, size, a, reveal = 1, seamY = null) {
    const lw = size * (638 / 638);
    x.save();
    if (reveal < 1 && seamY != null) { x.beginPath(); x.rect(cx - lw, seamY - size * 1.2 * reveal, lw * 2, size * 1.2 * reveal + 1); x.clip(); }
    glow("moon", cx, cy, size * 0.9, 0.08 * a);
    x.globalAlpha = a; x.drawImage(logo, cx - lw / 2, cy - size / 2, lw, size); x.restore();
  }
  function wordmark(cx, base, size, t0, a = 1) {
    const s = "Qcloak"; font(size, 360, "Fraunces"); x.textBaseline = "alphabetic";
    const k = eo5(pr(T, t0, t0 + 0.9)); const track = lerp(size * 0.42, size * -0.01, k);
    const ws = [...s].map((c) => x.measureText(c).width); const tw = ws.reduce((p, c) => p + c, 0) + track * (s.length - 1);
    let px = cx - tw / 2;
    for (let i = 0; i < s.length; i++) {
      const ki = eo4(pr(T, t0 + i * 0.05, t0 + i * 0.05 + 0.7));
      x.globalAlpha = a * ki; x.fillStyle = P.mist; x.fillText(s[i], px, base + (1 - ki) * size * 0.25); px += ws[i] + track;
    }
    x.globalAlpha = 1;
  }
  function L4() { return V ? { lx: 540, ly: 820, ls: 300, seam: 1010, wm: 1160, ws: 150 } : { lx: 960, ly: 440, ls: 250, seam: 600, wm: 740, ws: 128 }; }
  function scene4() {
    if (T < 22.95 || T > 24.6) return;
    const L = L4(); const pre = eiX(pr(T, 23.4, 24.0)); const blast = eo3(pr(T, 24.0, 24.45));
    x.save(); cam(1 + 0.05 * pre + blast * 0.7, 0, 0);
    const a = (1 - blast);
    const sk = eo5(pr(T, 23.0, 23.5)); const sw = (V ? 900 : 1300) * sk;
    // seam of light
    x.save(); const gr = x.createLinearGradient(L.lx - sw / 2, 0, L.lx + sw / 2, 0);
    gr.addColorStop(0, rgba(P.moon, 0)); gr.addColorStop(0.5, rgba(P.moon, 1)); gr.addColorStop(1, rgba(P.moon, 0));
    x.fillStyle = gr; x.globalAlpha = a * (0.8 + 0.2 * pre); x.fillRect(L.lx - sw / 2, L.seam, sw, 1.5 + pre * 2); x.restore();
    glow("moon", L.lx, L.seam, sw * 0.25, a * 0.25 * sk);
    const rv = eo4(pr(T, 23.05, 23.8));
    logoBlock(L.lx, L.ly, L.ls * (1 + 0.04 * pre), a * Math.min(1, rv * 1.5), rv, L.seam);
    wordmark(L.lx, L.wm, L.ws, 23.0, a);
    x.restore();
  }

  // ---- 5: the drop (24 to 34) ----
  function L5() {
    if (V) return { lat: { x: 540, y: 1080, s: 840 }, ctr: { x: 540, y: 1640 }, root: { x: 540, y: 1745 }, key: hexLayout("pub5", PUB, 540, 1080, 44, 14, 2) };
    return { lat: { x: 960, y: 655, s: 560 }, ctr: { x: 400, y: 860 }, root: { x: 1520, y: 860 }, key: hexLayout("pub5", PUB, 960, 560, 40, 52, 4) };
  }
  const rowT = (r) => 24.5 + r * 0.125;
  const counterAt = (t) => (t < 24.5 ? 0 : Math.min(1024, 32 * (Math.floor((t - 24.5) / 0.125) + 1)));
  function veilEdge(uvy, t, v) { return v * 1.35 - 0.18 + 0.07 * Math.sin(uvy * 7 + t * 0.8); }
  function veilState(t) {
    if (t >= 29.95 && t < 34.6) return eio3(pr(t, 30.0, 31.7));
    if (t >= 70.3) return eio3(pr(t, 70.4, 71.5));
    return 0;
  }
  function clipUncovered(v) { // clip to the part of the frame not yet covered by the veil
    if (v <= 0) return; x.beginPath(); x.moveTo(W + 10, -10);
    for (let s = 0; s <= 40; s++) { const y = (s / 40) * H; const e = veilEdge(1 - y / H, T, v); x.lineTo(Math.max(-10, e * W), y); }
    x.lineTo(W + 10, H + 10); x.closePath(); x.clip();
  }
  function hem(v, a = 1) {
    if (v <= 0 || v >= 1) return; x.save(); x.strokeStyle = P.moon; x.globalAlpha = a; x.lineWidth = 2; x.beginPath();
    for (let s = 0; s <= 60; s++) { const y = (s / 60) * H; const e = veilEdge(1 - y / H, T, v) * W - 0.03 * W * 0; s ? x.lineTo(e, y) : x.moveTo(e, y); }
    x.stroke(); x.globalAlpha = a * 0.5; x.lineWidth = 8; x.filter = "blur(6px)"; x.stroke(); x.restore();
  }
  function scene5() {
    if (T < 24 || T > 34.5) return;
    const L = L5(); const LA = L.lat; const out = eiX(pr(T, 33.55, 34.1));
    const punch = decay(T, 24.0, 4.5); const [sx, sy] = shake(24.0, 22, 6);
    const v = veilState(T);
    x.save(); cam(1 + 0.14 * punch + 0.03 * eio3(pr(T, 25, 34)) - out * 0.1, sx, sy, 0.012 * punch * wob(T));
    // exposed key in the background, covered by the veil
    x.save(); clipUncovered(v);
    drawHex(L.key, (i) => ({ a: (V ? 0.2 : 0.17) * eo3(pr(T, 24.05, 24.6)) * (1 - out), col: P.mist }));
    if (T < 30.5) label("exposed public key", W / 2, L.key.pos[0].y - L.key.lh, { a: 0.5 * eo3(pr(T, 24.3, 25)) * (1 - pr(T, 29.8, 30.4)), align: "center", col: P.ember });
    x.restore();
    hem(v);
    // lattice backing panel
    const pk = eo4(pr(T, 24.0, 24.9));
    x.save(); x.globalAlpha = 0.85 * pk * (1 - out); x.fillStyle = P.ink; x.fillRect(LA.x - LA.s / 2 - 10, LA.y - LA.s / 2 - 10, LA.s + 20, LA.s + 20); x.restore();
    // threads streaming in from the edges
    const n = 32, cs = LA.s / n, x0 = LA.x - LA.s / 2, y0 = LA.y - LA.s / 2;
    for (let i = 0; i <= n; i++) for (const dir of [0, 1]) {
      const ts = 24.0 + R(i, 90 + dir) * 0.35 + (dir ? 0.08 : 0); const u = pr(T, ts, ts + 0.9); if (u <= 0) continue;
      const e = eo5(u), e2 = eo5(pr(T - 1 / 30, ts, ts + 0.9)); const sgn = (i + dir) % 2 ? 1 : -1;
      const far = (dir ? H : W) * 1.1; const off = (1 - e) * far * sgn, offPrev = (1 - e2) * far * sgn;
      const stretch = Math.abs(off - offPrev) * 2.2; const a = (1 - out) * (0.26 + 0.75 * decay(T, ts + 0.9, 3)) * (i % 8 === 0 ? 1.4 : 1);
      if (dir === 0) {
        const yy = Math.round(y0 + i * cs); const xa = x0 + off - (sgn > 0 ? 0 : 0), xb2 = x0 + LA.s + off;
        seamH(xa, xb2, yy, u < 1 ? P.moon : P.mist, Math.min(1, a));
        if (stretch > 1) { const g = x.createLinearGradient(sgn > 0 ? xa : xb2, 0, sgn > 0 ? xa - stretch * -1 + 0 : xb2 + stretch, 0); }
        if (stretch > 1) seamH(sgn < 0 ? xb2 : xa - stretch, sgn < 0 ? xb2 + stretch : xa, yy, P.moon, a * 0.5);
      } else {
        const xx = Math.round(x0 + i * cs); const ya = y0 + off, yb = y0 + LA.s + off;
        seamV(xx, ya, yb, u < 1 ? P.moon : P.mist, Math.min(1, a));
        if (stretch > 1) seamV(xx, sgn < 0 ? yb : ya - stretch, sgn < 0 ? yb + stretch : ya, P.moon, a * 0.5);
      }
    }
    // woven cells, one row per 16th note
    lattice(LA.x, LA.y, LA.s, {
      grid: false, a: 1 - out,
      fill: (r, c) => eo4(pr(T, rowT(r) + c * 0.0025, rowT(r) + c * 0.0025 + 0.3)),
      flash: (i) => { const r = Math.floor(i / 32), c = i % 32; return decay(T, rowT(r) + c * 0.0025, 6) * 0.9; },
    });
    // scan line on the active row
    if (T >= 24.5 && T < 28.6) { const r = Math.min(31, Math.floor((T - 24.5) / 0.125)); seamH(x0 - 30, x0 + LA.s + 30, y0 + (r + 1) * cs, P.moon, 0.9); glow("moon", x0 + LA.s + 30, y0 + (r + 1) * cs, 30, 0.6); }
    // root of the tree at 29.0
    const rk = eo4(pr(T, 29.0, 29.8)) * (1 - out);
    if (rk > 0) {
      x.save(); x.globalAlpha = rk * 0.6; x.strokeStyle = P.moon; x.lineWidth = 1;
      const tx = V ? L.root.x : L.root.x - 150, ty = V ? L.root.y - 40 : L.root.y;
      for (let k = 0; k < 16; k++) {
        const u = eo3(pr(T, 29.0 + k * 0.02, 29.6 + k * 0.02)); const sxp = V ? x0 + (k + 0.5) * LA.s / 16 : x0 + LA.s, syp = V ? y0 + LA.s : y0 + (k + 0.5) * LA.s / 16;
        x.beginPath(); x.moveTo(sxp, syp);
        const ex = lerp(sxp, tx, u), ey = lerp(syp, ty, u);
        if (V) x.bezierCurveTo(sxp, syp + 60 * u, ex, ey - 40 * u, ex, ey); else x.bezierCurveTo(sxp + 60 * u, syp, ex - 60 * u, ey, ex, ey);
        x.stroke();
      }
      x.restore();
      glow("moon", tx, ty, 50, rk);
      const rw = V ? 600 : 300, rh = V ? 86 : 110, rx0 = V ? L.root.x - rw / 2 : tx, ry0 = (V ? L.root.y - 30 : L.root.y - rh / 2);
      x.save(); x.globalAlpha = rk; rr(rx0, ry0, rw, rh, 14); x.fillStyle = "rgba(15,17,24,0.95)"; x.fill(); x.strokeStyle = rgba(P.moon, 0.6); x.lineWidth = 1; x.stroke(); x.restore();
      label("Root on chain  ·  32 bytes", rx0 + 18, ry0 + (V ? 30 : 30), { a: rk, col: P.moon, size: V ? 18 : 14 });
      const rs = ROOT.slice(0, V ? 42 : 18) + "…";
      text(V ? ROOT.slice(0, 34) + "…" : ROOT.slice(0, 14), rx0 + 18, ry0 + (V ? 66 : 64), { size: V ? 24 : 18, fam: MONO, a: rk });
      if (!V) text(ROOT.slice(14, 28) + "…", rx0 + 18, ry0 + 92, { size: 18, fam: MONO, a: rk });
    }
    x.restore();
    // drop explosion sparks
    burst(300, 140, LA.x, LA.y, 24.0, { cols: [P.moon, P.mist, P.moon], speed: 1700, drag: 2.6, life: 1.3, w: 2 });
    // counter
    const ck = eo4(pr(T, 24.2, 24.8)) * (1 - out);
    const cval = counterAt(T); const cp = decay(T, 24.5 + (Math.floor(Math.max(0, T - 24.5) / 0.125)) * 0.125, 10);
    text(String(cval).padStart(4, "0"), L.ctr.x, L.ctr.y + (V ? 10 : 20), { size: V ? 120 : 108, fam: MONO, w: 500, col: cval >= 1024 ? P.moon : P.mist, a: ck, align: "center", tab: true });
    if (T >= 24.5 && T < 28.6) glow("moon", L.ctr.x, L.ctr.y - 20, 120, cp * 0.25 * ck);
    if (!V || T < 28.9) label("one time keys", L.ctr.x, L.ctr.y + (V ? 70 : 76), { a: ck * (V ? 1 - pr(T, 28.6, 28.9) : 1), align: "center", col: P.shade });
    headline(V ? ["Pull a *cloak*", "over your keys."] : ["Pull a *cloak* over your keys."], 24.5, 28.55);
    headline(V ? ["1,024 one time keys.", "One root on chain."] : ["1,024 one time keys.", "One root on chain."], 29.0, 33.55, { y: V ? 380 : 190 });
  }

  // ---- 6: two keys (34 to 44) ----
  function L6() {
    if (V) return { split: "h", a: { x: 540, y: 830 }, b: { x: 540, y: 1250 }, card: { x: 540, y: 1620, w: 900, h: 190 }, lat: { x: 540, y: 1150, s: 820 }, burn: [12, 19] };
    return { split: "v", a: { x: 520, y: 560 }, b: { x: 1400, y: 560 }, card: { x: 960, y: 860, w: 820, h: 160 }, lat: { x: 960, y: 640, s: 560 }, burn: [12, 19] };
  }
  function scene6() {
    if (T < 34 || T > 44.3) return;
    const L = L6(); const out = eiX(pr(T, 43.6, 44.1));
    const ph1 = eo4(pr(T, 34.0, 34.8)) * (1 - eio3(pr(T, 40.0, 40.7)));
    const [sx, sy] = shake(41.0, 12, 7);
    x.save(); cam(1, sx, sy);
    if (ph1 > 0) {
      const slide = (1 - ph1) * (V ? 300 : 400);
      // split seam
      const sk = eo5(pr(T, 34.0, 34.6)) * ph1;
      if (L.split === "v") { seamV(W / 2, H / 2 - 260 * sk, H / 2 - 260 * sk + 520 * sk - 0, P.mist, 0.25 * sk); }
      else seamH(W / 2 - 420 * sk, W / 2 + 420 * sk, 1040, P.mist, 0.25 * sk);
      // A: wallet
      x.save(); x.translate(V ? 0 : -slide, V ? -slide : 0);
      const aK = eo4(pr(T, 34.3, 35.0)) * ph1; const aY = L.a.y;
      wallet(L.a.x, aY - (V ? 80 : 90), V ? 120 : 110, T > 37.5 ? P.moon : P.mist, aK);
      text("Your wallet", L.a.x, aY + (V ? 40 : 50), { size: V ? 56 : 48, fam: "Fraunces", w: 340, a: aK, align: "center" });
      text("secp256k1  ·  sends the transaction", L.a.x, aY + (V ? 86 : 92), { size: V ? 22 : 17, fam: MONO, col: P.shade, a: aK, align: "center" });
      x.restore();
      // B: one time signature, 67 chains of 16 steps
      x.save(); x.translate(V ? 0 : slide, V ? slide : 0);
      const bK = eo4(pr(T, 34.5, 35.2)) * ph1; const sp = V ? 12 : 10.5, dot = V ? 3.2 : 2.8;
      const bx0 = L.b.x - (66 * sp) / 2, by0 = L.b.y - (V ? 100 : 105);
      for (let c = 0; c < 67; c++) {
        const d = Math.floor(R(c, 120) * 16); const cr = eo4(pr(T, 34.6 + c * 0.012, 35.3 + c * 0.012));
        for (let s = 0; s < 16; s++) {
          const lit = s <= d; const pulse = T > 37.5 ? decay(T, 38.0 + c * 0.004, 3) : 0;
          x.globalAlpha = bK * cr * (lit ? 0.85 : 0.18); x.fillStyle = lit ? (pulse > 0.2 ? P.mist : P.moon) : P.mist;
          x.fillRect(bx0 + c * sp - dot / 2, by0 + (15 - s) * (dot + 3.2) - dot / 2, dot, dot);
        }
      }
      x.globalAlpha = 1;
      text("One time signature", L.b.x, L.b.y + (V ? 40 : 50), { size: V ? 56 : 48, fam: "Fraunces", w: 340, it: true, col: P.moon, a: bK, align: "center" });
      text("2,500 bytes  ·  67 chains  ·  WOTS+", L.b.x, L.b.y + (V ? 86 : 92), { size: V ? 22 : 17, fam: MONO, col: P.shade, a: bK, align: "center" });
      x.restore();
      // withdraw card with two locks
      const cK = eo4(pr(T, 35.2, 36.0)) * ph1; const C = L.card; const cy = C.y + (1 - cK) * 80;
      const ok = eo3(pr(T, 38.5, 38.9));
      x.save(); x.globalAlpha = cK; rr(C.x - C.w / 2, cy - C.h / 2, C.w, C.h, 20); x.fillStyle = "rgba(15,17,24,0.95)"; x.fill();
      x.strokeStyle = ok > 0 ? rgba(P.moon, 0.3 + 0.6 * ok) : rgba(P.mist, 0.14); x.lineWidth = ok > 0 ? 1.5 : 1; x.stroke(); x.restore();
      glow("moon", C.x, cy, C.w * 0.5, decay(T, 38.5, 2.5) * 0.5 * cK);
      const lx = C.w / 2 - (V ? 90 : 80), ls = V ? 64 : 56;
      const o1 = eoB(pr(T, 37.5, 37.8)), o2 = eoB(pr(T, 38.0, 38.3));
      padlock(C.x - lx, cy + 4, ls, o1, o1 > 0.05 ? P.moon : P.mist, cK);
      padlock(C.x + lx, cy + 4, ls, o2, o2 > 0.05 ? P.moon : P.mist, cK);
      glow("moon", C.x - lx, cy, 60, decay(T, 37.5, 5) * cK); glow("moon", C.x + lx, cy, 60, decay(T, 38.0, 5) * cK);
      text("Withdraw 0.25 ETH", C.x, cy - (V ? 8 : 6), { size: V ? 36 : 30, w: 600, a: cK, align: "center" });
      text(ok > 0.5 ? "approved" : "to 0x3b71…e08a", C.x, cy + (V ? 38 : 32), { size: V ? 22 : 17, fam: MONO, col: ok > 0.5 ? P.moon : P.shade, a: cK, align: "center" });
      burst(400, 50, C.x, cy, 38.5, { cols: [P.moon, P.mist], speed: 700, drag: 3.5, life: 0.9, w: 1.6 });
    }
    // burn: the lattice returns, one cell burns
    const lk = eo4(pr(T, 40.3, 41.0)) * (1 - out);
    if (lk > 0) {
      const LA = L.lat; const [br, bc] = L.burn; const cs = LA.s / 32;
      const cellX = LA.x - LA.s / 2 + (bc + 0.5) * cs, cellY = LA.y - LA.s / 2 + (br + 0.5) * cs;
      const z = eio3(pr(T, 40.4, 41.0)) * (1 - eio3(pr(T, 42.6, 43.6)));
      const ZM = V ? 1.15 : 1.28;
      x.save(); cam((0.85 + 0.15 * lk) * (1 + (ZM - 1) * z), 0, z * (V ? 40 : 90), 0, lerp(W / 2, cellX, z), lerp(H / 2, cellY, z));
      const idx = br * 32 + bc; const burnK = pr(T, 41.0, 41.25); const stitch = eo3(pr(T, 41.6, 42.3));
      lattice(LA.x, LA.y, LA.s, {
        a: lk, gridA: 0.12,
        fill: (r, c, i) => (i === idx ? 1 - 0.7 * burnK : 1),
        col: (i) => (i === idx && T >= 41.0 ? P.ember : null),
        flash: (i) => (i === idx ? decay(T, 41.0, 3) : 0),
      });
      if (T >= 41.0) {
        glow("ember", cellX, cellY, cs * 6, decay(T, 41.0, 2) * 0.9 + 0.15);
        x.save(); x.strokeStyle = P.ember; x.lineWidth = Math.max(1.5, cs * 0.12); x.lineCap = "round"; const h = cs * 0.42;
        x.beginPath(); x.moveTo(cellX - h, cellY - h); x.lineTo(cellX - h + 2 * h * Math.min(1, stitch * 2), cellY - h + 2 * h * Math.min(1, stitch * 2)); x.stroke();
        if (stitch > 0.5) { const s2 = (stitch - 0.5) * 2; x.beginPath(); x.moveTo(cellX + h, cellY - h); x.lineTo(cellX + h - 2 * h * s2, cellY - h + 2 * h * s2); x.stroke(); }
        x.restore();
      }
      burst(500, 90, cellX, cellY, 41.0, { cols: [P.ember, P.lamp, P.ember], speed: 520, drag: 2.4, g: 420, life: 1.5, w: 1.6 });
      x.restore();
      const mk = eo3(pr(T, 42.4, 43.0)) * (1 - out);
      const my = V ? LA.y + LA.s / 2 + 90 : LA.y + LA.s / 2 + 56;
      text("key #403 burned", W / 2, my, { size: V ? 26 : 20, fam: MONO, col: P.ember, a: mk, align: "center" });
      text("1 of 1,024 used", W / 2, my + (V ? 40 : 32), { size: V ? 22 : 17, fam: MONO, col: P.shade, a: mk, align: "center" });
    }
    x.restore();
    headline(V ? ["Moving funds takes", "*two keys.*"] : ["Moving funds takes *two keys.*"], 34.5, 36.55, { y: V ? 380 : 200 });
    headline(V ? ["Your wallet, plus", "a *one time signature.*"] : ["Your wallet, plus a *one time signature.*"], 37.0, 40.05, { y: V ? 380 : 200 });
    headline(V ? ["Each key signs once.", "Then it *burns.*"] : ["Each key signs once. Then it *burns.*"], 40.5, 43.55, { accent: P.ember, y: V ? 380 : 170 });
  }

  // ---- 7: hash chain (44 to 52) ----
  const STEP = (k) => Math.round((44.5 + k * (3 / 7)) * 8) / 8; // same grid as audio/sfx.py forward_steps()
  function nodePos(i) {
    if (V) { const yy = 600 + i * 68; return [540, yy]; }
    return [180 + i * 104, 640];
  }
  function scene7() {
    if (T < 44 || T > 52.3) return;
    const out = eiX(pr(T, 51.55, 52.1)); const [sx, sy] = shake(49.0, 16, 8);
    x.save(); cam(1 + 0.02 * eio3(pr(T, 44, 52)), sx, sy);
    let bead = 0; for (let k = 0; k < 8; k++) bead = Math.max(bead, k + eio3(pr(T, STEP(k), STEP(k) + 0.3)));
    // links
    for (let i = 0; i < 15; i++) {
      const [ax, ay] = nodePos(i), [bx, by] = nodePos(i + 1); const ink = eo4(pr(T, 44.0 + i * 0.03, 44.5 + i * 0.03)) * (1 - out);
      const lit = clamp(bead - i);
      if (V) { seamV(ax, ay + 18, by - 18, P.mist, 0.2 * ink); seamV(ax, ay + 18, lerp(ay + 18, by - 18, lit), P.moon, 0.9 * ink); }
      else { seamH(ax + 18, bx - 18, ay, P.mist, 0.2 * ink); seamH(ax + 18, lerp(ax + 18, bx - 18, lit), ay, P.moon, 0.9 * ink); }
      // arrow head
      x.save(); x.globalAlpha = ink * (lit >= 1 ? 0.9 : 0.3); x.fillStyle = lit >= 1 ? P.moon : P.mist; x.beginPath();
      if (V) { x.moveTo(bx - 5, by - 26); x.lineTo(bx + 5, by - 26); x.lineTo(bx, by - 19); } else { x.moveTo(bx - 26, by - 5); x.lineTo(bx - 26, by + 5); x.lineTo(bx - 19, by); }
      x.fill(); x.restore();
    }
    for (let i = 0; i < 16; i++) {
      const [px, py] = nodePos(i); const ink = eo4(pr(T, 44.0 + i * 0.03, 44.5 + i * 0.03)) * (1 - out);
      const lit = bead >= i - 0.02; const hot = lit ? decay(T, i === 0 ? 44.5 : STEP(i - 1) + 0.3, 4) : 0;
      x.save(); x.globalAlpha = ink; x.beginPath(); x.arc(px, py, 14, 0, Math.PI * 2); x.fillStyle = lit ? rgba(P.moon, 0.18 + 0.5 * hot) : P.ink; x.fill();
      x.strokeStyle = lit ? P.moon : rgba(P.mist, 0.35); x.lineWidth = 1.5; x.stroke(); x.restore();
      glow("moon", px, py, 40, hot * ink);
      const hx = genHex(4, 200 + i);
      if (V) text(`h${i}  ${hx}`, px + 40, py, { size: 20, fam: MONO, col: lit ? P.mist : P.shade, a: ink * (lit ? 0.9 : 0.5), base: "middle" });
      else text(hx, px, py + 46, { size: 15, fam: MONO, col: lit ? P.mist : P.shade, a: ink * (lit ? 0.9 : 0.5), align: "center" });
    }
    const lab = eo3(pr(T, 44.3, 44.9)) * (1 - out);
    if (V) { label("keccak256", 540 - 40, 600 + 38, { a: lab, col: P.moon, align: "right", size: 18 }); }
    else { label("keccak256", 180 + 52, 640 - 30, { a: lab, col: P.moon, align: "center", size: 13 }); label("one step forward", 1740, 640 + 100, { a: lab, align: "right" }); }
    const fk = eo3(pr(T, 45.0, 45.8)) * (1 - out);
    text("h(n+1) = keccak256(h(n))", W / 2, V ? 1730 : 860, { size: V ? 26 : 24, fam: MONO, col: P.mist, a: fk * 0.75, align: "center" });
    text("easy forward  ·  no way to compute backward", W / 2, V ? 1770 : 900, { size: V ? 20 : 16, fam: MONO, col: P.shade, a: fk * pr(T, 45.6, 46.3), align: "center" });
    // bead
    const bi = Math.floor(bead), bf = bead - bi; const [b1x, b1y] = nodePos(bi), [b2x, b2y] = nodePos(Math.min(15, bi + 1));
    const bx = lerp(b1x, b2x, bf), by = lerp(b1y, b2y, bf);
    const bA = eo3(pr(T, 44.2, 44.5)) * (1 - out);
    for (let k = 1; k < 6; k++) { const bb = Math.max(0, bead - k * 0.04); const i2 = Math.floor(bb), f2 = bb - i2; const [p1x, p1y] = nodePos(i2), [p2x, p2y] = nodePos(Math.min(15, i2 + 1)); glow("moon", lerp(p1x, p2x, f2), lerp(p1y, p2y, f2), 24, bA * (0.5 - k * 0.08)); }
    glow("moon", bx, by, 60 + 30 * decay(T, 49.5, 1) , bA * (0.9 + 0.4 * eo3(pr(T, 49.3, 50.5))));
    x.save(); x.globalAlpha = bA; x.fillStyle = P.mist; x.beginPath(); x.arc(bx, by, 8, 0, Math.PI * 2); x.fill(); x.restore();
    // back arrow: grows from 48.2, strains, shatters at 49.0
    const [n8x, n8y] = nodePos(8), [n5x, n5y] = nodePos(5);
    const grow = eio3(pr(T, 48.2, 48.85));
    const arc = (u) => V ? [n8x - 120 * Math.sin(Math.PI * u), lerp(n8y, n5y, u)] : [lerp(n8x, n5x, u), n8y - 110 * Math.sin(Math.PI * u)];
    if (T >= 48.2 && T < 49.0) {
      const st = 0.6 + 0.4 * pr(T, 48.6, 49.0); const jit = pr(T, 48.6, 49.0) * 3 * wob(T * 3);
      x.save(); x.strokeStyle = P.ember; x.lineWidth = 3; x.setLineDash([10, 8]); x.globalAlpha = st; x.beginPath();
      for (let s = 0; s <= 30; s++) { const [px, py] = arc((s / 30) * grow * 0.92); s ? x.lineTo(px + jit, py) : x.moveTo(px + jit, py); }
      x.stroke(); x.setLineDash([]); x.restore();
      const [hx, hy] = arc(grow * 0.92); glow("ember", hx, hy, 30, 0.8);
      text("back", arc(0.5)[0] + (V ? -40 : 0), arc(0.5)[1] - (V ? 0 : 24), { size: V ? 22 : 17, fam: MONO, col: P.ember, a: grow, align: V ? "right" : "center", base: V ? "middle" : "alphabetic" });
    }
    if (T >= 49.0) { // shards
      const tt = T - 49.0;
      for (let k = 0; k < 30; k++) {
        const u = (k + 0.5) / 30 * 0.92; const [px, py] = arc(u); const ang = (R(k, 210) - 0.5) * Math.PI * 2; const sp = 200 + 500 * R(k, 211);
        const m = (1 - Math.exp(-3 * tt)) / 3; const qx = px + Math.cos(ang) * sp * m, qy = py + Math.sin(ang) * sp * m + 380 * tt * tt;
        const a = 1 - pr(tt, 0.2, 1.3); if (a <= 0) continue;
        x.save(); x.translate(qx, qy); x.rotate(tt * (R(k, 212) - 0.5) * 14); x.globalAlpha = a; x.fillStyle = k % 3 ? P.ember : P.mist;
        const s = 5 + 9 * R(k, 213); x.beginPath(); x.moveTo(-s, -s * 0.3); x.lineTo(s * 0.8, -s * 0.6); x.lineTo(s * 0.2, s * 0.7); x.closePath(); x.fill(); x.restore();
      }
      glow("ember", arc(0.4)[0], arc(0.4)[1], 160, decay(T, 49.0, 5));
    }
    x.restore();
    headline(V ? ["Hash chains only", "run *forward.*"] : ["Hash chains only run *forward.*"], 44.5, 47.55);
    headline(V ? ["No shortcut back.", "Not even for a", "*quantum computer.*"] : ["No shortcut back.", "Not even for a *quantum computer.*"], 48.0, 51.55, { y: V ? 380 : 200 });
  }

  // ---- 8: safety exit (52 to 60) ----
  const CLOCK = (() => { const ts = []; let tt = 55.0, dt = 0.25; while (tt < 57.0 - 1e-9) { ts.push(Math.round(tt * 1e5) / 1e5); tt += dt; dt = Math.max(dt * 0.9, 0.055); } return ts; })(); // audio/sfx.py clock_times()
  const daysAt = (t) => { if (t < 55) return 14; const n = CLOCK.filter((c) => t >= c - 1e-6).length; return Math.max(1, 14 - (n - 1)); };
  const lastTick = (t) => { let l = 55; for (const c of CLOCK) if (t >= c) l = c; return l; };
  function scene8() {
    if (T < 52 || T > 60.3) return;
    const out = eiX(pr(T, 59.55, 60.1)); const [sx, sy] = shake(58.0, 26, 7);
    const B = V ? { x0: 150, x1: 930, y: 1300 } : { x0: 420, x1: 1560, y: 760 };
    const N = V ? { x: 540, y: 980 } : { x: 990, y: 560 };
    x.save(); cam(1 + 0.03 * eio3(pr(T, 52, 60)) + 0.04 * decay(T, 58.0, 6), sx, sy);
    const bk = eo4(pr(T, 52.8, 53.6)) * (1 - out);
    // bar
    seamH(B.x0, lerp(B.x0, B.x1, bk), B.y, P.mist, 0.25);
    for (let d = 0; d <= 14; d++) { const px = lerp(B.x0, B.x1, d / 14); const tk = eo3(pr(T, 53.0 + d * 0.03, 53.4 + d * 0.03)) * (1 - out); seamV(px, B.y - (d % 7 === 0 ? 12 : 6), B.y + (d % 7 === 0 ? 12 : 6), P.mist, 0.4 * tk); if (d % 7 === 0) text(`day ${d}`, px, B.y + 44, { size: V ? 20 : 15, fam: MONO, col: P.shade, a: tk, align: "center" }); }
    const days = daysAt(T); const prog = T < 55 ? 0 : (14 - days) / 14; const smooth = T < 55 ? 0 : ei2(pr(T, 55, 57)) * 13 / 14;
    const playX = lerp(B.x0, B.x1, Math.max(prog, smooth * 0 + prog));
    const pA = pr(T, 54.9, 55.1) * (1 - out);
    if (pA > 0) {
      x.save(); x.globalAlpha = pA; x.fillStyle = P.lamp; x.fillRect(B.x0, B.y - 1.5, playX - B.x0, 3); x.restore();
      glow("lamp", playX, B.y, 40, pA * 0.8 * (1 + decay(T, 55 + 0, 1)));
      const alarm = Math.max(decay(T, 57.5, 5), decay(T, 57.75, 5));
      for (const t0 of [57.5, 57.75]) { const u = pr(T, t0, t0 + 0.6); if (u > 0 && u < 1) { x.save(); x.strokeStyle = P.ember; x.globalAlpha = (1 - u) * pA; x.lineWidth = 2; x.beginPath(); x.arc(playX, B.y, 10 + 90 * eo3(u), 0, Math.PI * 2); x.stroke(); x.restore(); } }
      x.save(); x.globalAlpha = pA; x.fillStyle = alarm > 0.3 ? P.ember : P.lamp; x.beginPath(); x.arc(playX, B.y, 7, 0, Math.PI * 2); x.fill(); x.restore();
    }
    // request chip
    const rk = eo4(pr(T, 53.0, 53.6)) * (1 - out);
    const cy = B.y - (V ? 110 : 90);
    x.save(); x.globalAlpha = rk; const cw = V ? 340 : 300, chh = V ? 70 : 60; rr(B.x0 - 20, cy - chh / 2 + (1 - rk) * 30, cw, chh, 14); x.fillStyle = "rgba(15,17,24,0.95)"; x.fill(); x.strokeStyle = rgba(P.lamp, 0.5); x.lineWidth = 1; x.stroke(); x.restore();
    wallet(B.x0 + 24, cy + (1 - rk) * 30, V ? 40 : 34, P.lamp, rk);
    text("Exit requested", B.x0 + (V ? 66 : 60), cy + (1 - rk) * 30 + 1, { size: V ? 26 : 22, w: 600, a: rk, base: "middle" });
    text("wallet only  ·  visible on chain", B.x0 - 20, B.y + (V ? 90 : 84), { size: V ? 20 : 15, fam: MONO, col: P.shade, a: rk * pr(T, 53.6, 54.2) });
    // big countdown
    const nk = eo4(pr(T, 54.7, 55.3)) * (1 - out);
    if (nk > 0) {
      const tick = T >= 55 && T < 57.1 ? decay(T, lastTick(T), 12) : 0;
      const alarm = Math.max(decay(T, 57.5, 4), decay(T, 57.75, 4));
      const col = alarm > 0.25 || T > 58 ? (T > 58 ? P.shade : P.ember) : P.lamp;
      x.save(); x.translate(N.x, N.y); x.scale(1 + tick * 0.05, 1 + tick * 0.05);
      text(String(days).padStart(2, "0"), 0, 0, { size: V ? 220 : 180, fam: MONO, w: 500, col, a: nk, align: "center", base: "middle", tab: true });
      x.restore(); glow(col === P.ember ? "ember" : "lamp", N.x, N.y, 200, 0.2 * nk * (T > 58 ? 0.2 : 1));
      label(days === 1 ? "day left" : "days left", N.x, N.y + (V ? 150 : 124), { a: nk * (1 - pr(T, 57.85, 58.0)), align: "center" });
    }
    // cancel stamp
    const sk = pr(T, 58.0 - 0.12, 58.0);
    if (T >= 57.88) {
      const k = T < 58 ? sk : 1; const sc = T < 58 ? lerp(2.6, 1, ei3(k)) : 1 + 0.06 * decay(T, 58.0, 9) * Math.cos((T - 58) * 40);
      x.save(); x.translate(N.x, N.y + (V ? 10 : 0)); x.rotate(-0.12); x.scale(sc, sc); x.globalAlpha = Math.min(1, k * 1.5) * (1 - out);
      const sw = V ? 700 : 640, shh = V ? 180 : 160;
      rr(-sw / 2, -shh / 2, sw, shh, 18); x.fillStyle = "rgba(7,8,12,0.86)"; x.fill(); x.strokeStyle = P.moon; x.lineWidth = 4; x.stroke();
      rr(-sw / 2 + 10, -shh / 2 + 10, sw - 20, shh - 20, 12); x.lineWidth = 1; x.stroke();
      font(V ? 104 : 92, 420, "Fraunces", true); x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = P.moon; x.fillText("Cancelled", 0, -4);
      x.restore();
      glow("moon", N.x, N.y, 340, decay(T, 58.0, 3) * 0.8);
      text("signed with a one time key", N.x, N.y + (V ? 150 : 124), { size: V ? 22 : 17, fam: MONO, col: P.moon, a: eo3(pr(T, 58.2, 58.7)) * (1 - out), align: "center" });
      burst(600, 60, N.x, N.y, 58.0, { cols: [P.moon, P.mist], speed: 1100, drag: 4, life: 0.9, w: 1.6 });
    }
    x.restore();
    headline(V ? ["Lost your key file?", "Your wallet alone", "can exit."] : ["Lost your key file?", "Your wallet alone can exit."], 52.5, 54.55, { y: V ? 400 : 200 });
    headline(V ? ["It waits *14 days,*", "in plain sight."] : ["It waits *14 days,* in plain sight."], 55.0, 57.05, { accent: P.lamp, y: V ? 380 : 200 });
    headline(V ? ["Your one time key", "can *cancel* it."] : ["Your one time key can *cancel* it."], 57.5, 59.55, { y: V ? 380 : 200 });
  }

  // ---- 9: verify (60 to 66) ----
  const rowAt = (i) => 60.5 + i * (1.9 / 27);
  function scene9() {
    if (T < 60 || T > 66.3) return;
    const out = eiX(pr(T, 65.55, 66.05));
    x.save(); cam(1 + 0.02 * eio3(pr(T, 60, 66)), 0, 0);
    const swap = eio3(pr(T, 63.0, 63.6));
    // panel A: 28 known answer tests
    const pa = eo4(pr(T, 60.1, 60.7)) * (1 - swap) * (1 - out);
    const PA = V ? { x: 120, y: 620, w: 840, rh: 34, cols: 1 } : { x: 300, y: 370, w: 1320, rh: 33, cols: 2 };
    if (pa > 0) {
      x.save(); x.translate(0, -swap * 120);
      const ph = (V ? 28 : 14) * PA.rh + 110;
      x.save(); x.globalAlpha = pa; rr(PA.x, PA.y, PA.w, ph, 18); x.fillStyle = "rgba(15,17,24,0.94)"; x.fill(); x.strokeStyle = rgba(P.mist, 0.12); x.stroke(); x.restore();
      label("Known answer tests  ·  live eth_call", PA.x + 28, PA.y + 40, { a: pa, size: V ? 18 : 14 });
      const done = KAT.filter((_, i) => T >= rowAt(i)).length;
      text(`${done} of 28 match`, PA.x + PA.w - 28, PA.y + 40, { size: V ? 22 : 17, fam: MONO, col: done === 28 ? P.moon : P.mist, a: pa, align: "right", tab: true });
      const per = V ? 28 : 14, colW = (PA.w - 56) / PA.cols;
      KAT.forEach(([no, cor, leaf], i) => {
        const c = Math.floor(i / per), r = i % per; const px = PA.x + 28 + c * colW, py = PA.y + 84 + r * PA.rh;
        const on = T >= rowAt(i); const hot = on ? decay(T, rowAt(i), 8) : 0; const fs = V ? 19 : 15;
        seamH(px, px + colW - 24, py + 10, P.mist, 0.06 * pa);
        text(String(no).padStart(2, "0"), px, py, { size: fs, fam: MONO, col: P.shade, a: pa });
        text(cor === "none" ? `valid signature, leaf ${leaf}` : `flip ${cor}`, px + fs * 2.6, py, { size: fs, fam: MONO, col: P.mist, a: pa * (on ? 0.9 : 0.4) });
        text(cor === "none" ? "accept" : "reject", px + colW - 24 - fs * 6.2, py, { size: fs, fam: MONO, col: P.shade, a: pa * (on ? 1 : 0.4), align: "right" });
        if (on) { glow("moon", px + colW - 24 - fs * 2, py - fs * 0.35, 30, hot * pa); text("match", px + colW - 24, py, { size: fs, fam: MONO, col: P.moon, a: pa, align: "right" }); }
      });
      x.restore();
    }
    // chime: big check at 62.5
    const ck = eo4(pr(T, 62.45, 62.8)) * (1 - swap);
    if (ck > 0) { glow("moon", W / 2, V ? 1220 : 640, 260, ck * 0.4 * (1 - out)); }
    // panel B: contracts
    const pb = swap * (1 - out);
    if (pb > 0) {
      const PB = V ? { x: 90, y: 640, w: 900, rh: 150 } : { x: 330, y: 360, w: 1260, rh: 86 };
      x.save(); x.translate(0, (1 - swap) * 80);
      x.save(); x.globalAlpha = pb; rr(PB.x, PB.y, PB.w, PB.rh * 5 + 130, 18); x.fillStyle = "rgba(15,17,24,0.94)"; x.fill(); x.strokeStyle = rgba(P.mist, 0.12); x.stroke(); x.restore();
      label(V ? "Deployed contracts" : "Deployed contracts  ·  code hash vs published build", PB.x + 32, PB.y + 44, { a: pb, size: V ? 17 : 14 });
      chip("28 of 28 match", PB.x + PB.w - 32, PB.y + 38, P.moon, pb, "right");
      ADDRS.forEach(([name, addr], i) => {
        const t0 = 63.3 + i * 0.22; const k = eo4(pr(T, t0, t0 + 0.5)) * pb; const py = PB.y + 100 + i * PB.rh;
        if (k <= 0) return; const dx = (1 - k) * 40;
        seamH(PB.x + 32, PB.x + PB.w - 32, py - (V ? 26 : 22), P.mist, 0.08 * k);
        if (V) {
          text(name, PB.x + 32 + dx, py + 14, { size: 30, fam: "Fraunces", w: 360, a: k });
          text(addr, PB.x + 32 + dx, py + 58, { size: 21, fam: MONO, col: P.shade, a: k });
          const mk = eo3(pr(T, t0 + 0.3, t0 + 0.6)); check(PB.x + PB.w - 220, py + 8, 20, P.moon, k * mk, mk);
          text("code hash match", PB.x + PB.w - 32, py + 16, { size: 19, fam: MONO, col: P.moon, a: k * mk, align: "right" });
        } else {
          text(name, PB.x + 32 + dx, py + 10, { size: 26, fam: "Fraunces", w: 360, a: k });
          text(addr, PB.x + 360 + dx, py + 10, { size: 18, fam: MONO, col: P.shade, a: k });
          const mk = eo3(pr(T, t0 + 0.3, t0 + 0.6)); check(PB.x + PB.w - 230, py + 3, 18, P.moon, k * mk, mk);
          text("code hash match", PB.x + PB.w - 32, py + 10, { size: 16, fam: MONO, col: P.moon, a: k * mk, align: "right" });
        }
      });
      text("Robinhood Chain  ·  chain id 4663", W / 2, PB.y + PB.rh * 5 + 170, { size: V ? 22 : 17, fam: MONO, col: P.shade, a: pb * eo3(pr(T, 64.4, 65.0)), align: "center" });
      x.restore();
    }
    x.restore();
    headline(["No admin over *your funds.*"], 60.5, 62.55, { y: V ? 380 : 200 });
    headline(["*Verify* it yourself."], 63.0, 65.55, { y: V ? 380 : 200 });
  }

  // ---- 10: outro (66 to 72) ----
  function scene10() {
    if (T < 66) return;
    const L = V ? { lx: 540, ly: 760, ls: 330, wm: 1110, ws: 160, url: 1230, h: 1290, sm: 1480 } : { lx: 960, ly: 380, ls: 250, wm: 690, ws: 132, url: 790, h: 840, sm: 960 };
    const v = veilState(T); const fadeOut = 1 - pr(T, 71.0, 71.6);
    x.save(); clipUncovered(v); cam(1.04 - 0.04 * eo3(pr(T, 66, 72)), 0, 0);
    const lk = eo4(pr(T, 66.0, 67.0));
    glow("moon", L.lx, L.ly, 600, 0.12 * decay(T, 66.0, 0.7) + 0.05);
    logoBlock(L.lx, L.ly + (1 - lk) * 30, L.ls, lk * fadeOut);
    wordmark(L.lx, L.wm, L.ws, 66.5, fadeOut);
    const uk = eo4(pr(T, 67.0, 67.7));
    const uw = text("qcloak.xyz", L.lx, L.url + (1 - uk) * 16, { size: V ? 46 : 38, w: 600, col: P.moon, a: uk * fadeOut, align: "center" });
    const hk = eo4(pr(T, 67.3, 68.0));
    text("@qcloakx", L.lx, L.h + (1 - hk) * 16, { size: V ? 30 : 24, fam: MONO, col: P.mist, a: hk * fadeOut * 0.85, align: "center" });
    const sk = eo4(pr(T, 67.8, 68.6));
    seamH(L.lx - 160 * sk, L.lx + 160 * sk, L.sm - (V ? 64 : 52), P.mist, 0.2 * fadeOut);
    text("Live on Robinhood Chain. Unaudited.", L.lx, L.sm, { size: V ? 28 : 22, col: P.shade, a: sk * fadeOut, align: "center" });
    x.restore();
    hem(v, fadeOut);
  }

  // =====================================================================
  // background uniforms per time
  // =====================================================================
  function bgParams(t) {
    const b = { fog: 0.55, strands: 0.0, lat: 0.0, veil: 0, cloth: 0, flash: 0, ca: 0, glitch: 0, fade: 1, tension: 0, bloom: 0.75, grain: 0.012, pulse: 0 };
    if (t < 6) { b.fog = 0.25 + 0.35 * pr(t, 0, 4); b.strands = 0.08 * pr(t, 2.0, 5.0); }
    else if (t < 14) { b.strands = 0.12; b.pulse = t >= 8 ? decay(t, 8 + Math.floor((t - 8) / 0.5) * 0.5, 7) * 0.5 : 0; }
    else if (t < 21.75) {
      const k = pr(t, 14, 21.75); b.strands = 0.12 + 0.15 * k; b.tension = 0.55 * k; b.fog = 0.55 + 0.3 * k;
      b.ca = 0.002 + 0.006 * k * k; let g = 0; for (const s of STABS) g = Math.max(g, decay(t, s, 9));
      b.glitch = g; b.ca += g * 0.02; b.flash = 0;
    } else if (t < 24) { b.fog = t < 23 ? 0 : 0.35 * pr(t, 23, 24); b.grain = t < 22.0 ? 0 : 0.01; b.fade = t < 22.0 ? 0 : 1; b.strands = 0.0; b.bloom = 0.35; }
    else if (t < 34) {
      b.flash = decay(t, 24.0, 6.5); b.strands = 0.15 + 0.85 * decay(t, 24.0, 1.4); b.fog = 0.6; b.bloom = 0.9 + 0.6 * decay(t, 24, 2);
      b.pulse = decay(t, 24 + Math.floor((t - 24) / 0.5) * 0.5, 8) * 0.6;
      b.veil = veilState(t); b.cloth = t >= 29.9 ? 1 : 0; b.lat = 0;
      b.fade = 1;
    } else if (t < 66) {
      b.strands = 0.1; b.fog = 0.55;
      if (t < 35) { b.veil = 1; b.cloth = 1 - eio3(pr(t, 33.8, 34.8)); }
      b.pulse = decay(t, 34 + Math.floor((t - 34) / 0.5) * 0.5, 9) * 0.35;
      b.flash = Math.max(decay(t, 49.0, 9) * 0.25, decay(t, 58.0, 8) * 0.3, decay(t, 41.0, 9) * 0.12);
      if (t > 60) b.strands = 0.1 + 0.15 * pr(t, 63, 66);
    } else {
      b.strands = 0.25 * (1 - pr(t, 70, 71.5)); b.lat = 0.35 * eo3(pr(t, 66, 68)); b.fog = 0.55; b.bloom = 0.5;
      b.flash = decay(t, 66.0, 3) * 0.12; b.veil = veilState(t); b.cloth = t >= 70.3 ? 1 : 0;
      b.fade = 1 - eio3(pr(t, 71.0, 71.8));
    }
    // brief seam cut flashes on scene cuts
    for (const c of [6, 14, 34, 44, 52, 60, 66]) b.flash = Math.max(b.flash, decay(t, c, 14) * 0.06);
    return b;
  }

  // =====================================================================
  // WebGL composite
  // =====================================================================
  const VERT = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  const FRAG = `precision highp float;
uniform vec2 r;uniform float t,fog,strands,lat,veil,cloth,flash,ca,glitch,fade,tension,bloom,grain,pulse,vert;
uniform vec3 cInk,cWeave,cMoon,cEmber;
uniform sampler2D tC,tB;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*n(p);p*=2.03;a*=.5;}return v;}
void main(){
 vec2 fc=gl_FragCoord.xy; vec2 uv=fc/r;
 float fr=floor(t*30.+.5);
 float band=floor(uv.y*22.+h(vec2(fr,1.))*3.);
 float on=step(.62,h(vec2(band,fr)));
 uv.x+=(h(vec2(band+7.,fr*1.7))-.5)*.14*glitch*on;
 vec2 p=(uv*r-.5*r)/min(r.x,r.y);
 vec3 col=cInk;
 if(fade>0.){
 float f1=fbm(p*1.25+vec2(t*.02,-t*.015));
 float f2=fbm(p*2.6-vec2(t*.03,t*.01)+f1);
 col+=cWeave*fog*(.5+1.6*f1*f2) + cMoon*fog*.03*pow(f2,3.)*(1.+pulse*2.);
 col+=cEmber*tension*.06*f1*smoothstep(1.2,.1,length(p));
 if(strands>.001){
  vec2 q=p*vec2(1.,1.);
  float d=fbm(q*1.4+vec2(0.,t*.15));
  float y=q.y+.42*(d-.5)+.04*sin(q.x*3.+t*.7);
  float s=abs(fract(y*26.)-.5);
  float ln=smoothstep(.07,0.,s);
  float m=fbm(vec2(q.x*2.2-t*.35,y*5.));
  col+=mix(cWeave*3.,cMoon,.45*m)*ln*strands*(.2+.9*m*m);
  float x2=q.x+.42*(fbm(q*1.3-vec2(t*.12,0.))-.5);
  float s2=abs(fract(x2*26.)-.5);
  col+=mix(cWeave*3.,cMoon,.3*m)*smoothstep(.07,0.,s2)*strands*.35*(.2+.9*m*m);
 }
 if(lat>.001){
  vec2 g=p*32.*.62; vec2 fg=fract(g)-.5; float th=.12;
  float hz=smoothstep(th,th*.35,abs(fg.y)); float vt=smoothstep(th,th*.35,abs(fg.x));
  float chk=mod(floor(g.x)+floor(g.y),2.);
  float over=mix(hz*(1.-vt*.55)+vt*.45,vt*(1.-hz*.55)+hz*.45,chk);
  float sp=pow(fbm(g*.35+t*.15),3.)*1.4;
  col+=mix(cWeave*1.9,cMoon,.15+.5*sp)*over*lat*.55*smoothstep(1.1,.2,length(p));
 }
 if(cloth>.001){
  float fold=fbm(vec2(p.x*1.6+t*.05,p.y*.6-t*.03));
  float folds=.5+.5*sin(p.x*5.5+p.y*1.5+fold*6.+t*.25);
  float edge=veil*1.35-.18+.07*sin(uv.y*7.+t*.8);
  float cover=smoothstep(edge,edge-.06,uv.x)*cloth;
  float sh=pow(folds,1.6);
  vec3 cl=mix(cInk*1.05,cWeave*2.6,sh)+cMoon*pow(folds,14.)*.16;
  vec2 g=(p+vec2(fold*.05,0.))*vec2(64.,64.);
  float wv=.5+.5*sin(g.x)*sin(g.y);
  cl*=.92+.12*wv;
  cl+=cMoon*.035*smoothstep(.97,1.,folds)*wv;
  col=mix(col,cl,cover);
 }
 }
 vec4 c=texture2D(tC,uv);
 if(ca>0.){vec2 dd=(uv-.5)*ca; vec4 cr=texture2D(tC,uv+dd); vec4 cb=texture2D(tC,uv-dd); c=vec4(cr.r,c.g,cb.b,max(c.a,max(cr.a,cb.a)));}
 col=col*(1.-c.a)+c.rgb;
 vec3 b=texture2D(tB,uv).rgb; col+=b*b*bloom*1.0+b*bloom*.2;
 col+=(cMoon*.9+vec3(.25))*flash;
 col=mix(col,col*vec3(1.1,.9,.92),tension*.5);
 float vg=smoothstep(1.35,.2,length(p*vec2(1.,mix(1.,.62,vert))));
 col*=.5+.5*vg;
 col+=(h(floor(fc*.5)*1.913+fract(floor(t*10.)*.7131)*vec2(431.,177.))-.5)*grain;
 col*=fade;
 gl_FragColor=vec4(col,1.);
}`;

  function initGL() {
    gl = out.getContext("webgl", { antialias: false, alpha: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
    const sh = (ty, src) => { const s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link"); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    U = {}; for (const k of ["r", "t", "fog", "strands", "lat", "veil", "cloth", "flash", "ca", "glitch", "fade", "tension", "bloom", "grain", "pulse", "vert", "cInk", "cWeave", "cMoon", "cEmber", "tC", "tB"]) U[k] = gl.getUniformLocation(prog, k);
    const c3 = (h) => RGB(h).map((v) => v / 255);
    gl.uniform3fv(U.cInk, c3(P.ink)); gl.uniform3fv(U.cWeave, c3(P.weave)); gl.uniform3fv(U.cMoon, c3(P.moon)); gl.uniform3fv(U.cEmber, c3(P.ember));
    for (const [name, unit] of [["c", 0], ["b", 1]]) {
      const tx = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      tex[name] = tx;
    }
    gl.uniform1i(U.tC, 0); gl.uniform1i(U.tB, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }

  // =====================================================================
  // public API
  // =====================================================================
  window.setup = async function (mode) {
    V = mode === "vertical"; W = V ? 1080 : 1920; H = V ? 1920 : 1080;
    out = document.getElementById("out"); out.width = W; out.height = H; out.style.width = W + "px"; out.style.height = H + "px";
    c2 = document.createElement("canvas"); c2.width = W; c2.height = H; x = c2.getContext("2d");
    cb = document.createElement("canvas"); cb.width = W / 4; cb.height = H / 4; xb = cb.getContext("2d");
    const base = "../assets/fonts/";
    const faces = [
      new FontFace("Fraunces", `url(${base}fraunces-latin-full-normal.woff2)`, { style: "normal", weight: "100 900" }),
      new FontFace("Fraunces", `url(${base}fraunces-latin-full-italic.woff2)`, { style: "italic", weight: "100 900" }),
      new FontFace("Manrope", `url(${base}manrope-latin-wght-normal.woff2)`, { weight: "200 800" }),
      new FontFace("IBM Plex Mono", `url(${base}ibm-plex-mono-latin-400-normal.woff2)`, { weight: "400" }),
      new FontFace("IBM Plex Mono", `url(${base}ibm-plex-mono-latin-500-normal.woff2)`, { weight: "500" }),
    ];
    for (const f of faces) { await f.load(); document.fonts.add(f); }
    await document.fonts.ready;
    logo = new Image(); logo.src = "../assets/qcloak-mark-transparent.png"; await logo.decode();
    for (const k of ["moon", "ember", "lamp", "mist"]) sprite[k] = sprite[P[k]] = makeSprite(P[k]);
    initGL();
    return { W, H };
  };

  window.renderAt = function (t) {
    T = t; HL.length = 0;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); x.globalAlpha = 1; x.filter = "none";
    x.textAlign = "left"; x.textBaseline = "alphabetic"; x.letterSpacing = "0px";
    const silent = t >= 21.75 && t < 22.95;
    if (!silent) {
      scene1(); scene2(); scene3(); scene4(); scene5(); scene6(); scene7(); scene8(); scene9(); scene10();
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; hud();
    }
    // bloom source
    xb.setTransform(1, 0, 0, 1, 0, 0); xb.clearRect(0, 0, cb.width, cb.height); xb.filter = "blur(5px)"; xb.drawImage(c2, 0, 0, cb.width, cb.height); xb.filter = "none";
    const b = bgParams(t);
    gl.viewport(0, 0, W, H);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.c); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c2);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex.b); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cb);
    gl.uniform2f(U.r, W, H); gl.uniform1f(U.t, t); gl.uniform1f(U.vert, V ? 1 : 0);
    for (const k of ["fog", "strands", "lat", "veil", "cloth", "flash", "ca", "glitch", "fade", "tension", "bloom", "grain", "pulse"]) gl.uniform1f(U[k], b[k]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.finish();
    return true;
  };
  window.FILM = { daysAt, counterAt, qStep, headlines: () => HL.slice() };
})();
