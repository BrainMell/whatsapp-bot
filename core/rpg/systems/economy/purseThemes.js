'use strict';
// One bespoke purse layout per card style (.cardstyle). Palette ids match coinCard.js PALETTES.
const { createCanvas } = require('canvas');
const { ensureFonts } = require('../combat/endCardNode');

function H() { return require('./coinCard')._h; }
function mk(P, o, W, Ht) {
  ensureFonts();
  const h = H();
  const economy = require('./economy');
  const total = Math.max(0, Math.floor(Number(o.coins) || 0));
  const cv = createCanvas(W, Ht);
  const c = cv.getContext('2d');
  const into = total % economy.COIN_GOLD;
  return { cv, c, W, Ht, P, h, economy, total, s: h.split(total), name: String(o.name || 'Adventurer'),
    pct: Math.max(0, Math.min(1, into / economy.COIN_GOLD)), fmt: economy.formatCoins(total) };
}
function rnd(seed) { let t = seed >>> 0; return () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }
function T(D, str, x, y, font, fill, align) { const c = D.c; c.font = font; c.fillStyle = fill; c.textAlign = align || 'center'; c.fillText(str, x, y); }
function TF(D, str, x, y, fontFn, maxW, start, min, fill, align) { D.h.fit(D.c, str, fontFn, maxW, start, min); T(D, str, x, y, D.c.font, fill, align); }
function out(D) { return D.cv.toBuffer('image/jpeg', { quality: 0.93 }); }
const KINDS = ['gold', 'silver', 'bronze'];
const n = (v) => v.toLocaleString('en-US');
function glow(c, color, blur, fn) { c.save(); c.shadowColor = color; c.shadowBlur = blur; fn(); c.restore(); }
// flat side-view stack of coins
function stack(D, cx, baseY, kind, count, r, maxN) {
  const c = D.c; const m = D.h.METAL[kind];
  const k = Math.max(count > 0 ? 1 : 0, Math.min(maxN, Math.ceil(Math.log2(count + 1) * (maxN / 7))));
  const th = r * 0.2;
  for (let i = 0; i < k; i++) {
    const y = baseY - i * th;
    const off = ((i * 37) % 7 - 3) * 0.8;
    const g = c.createLinearGradient(cx - r, 0, cx + r, 0);
    g.addColorStop(0, m.dk); g.addColorStop(0.3, m.lt); g.addColorStop(0.55, m.hi); g.addColorStop(1, m.dk);
    c.fillStyle = g; c.beginPath(); c.ellipse(cx + off, y + th * 0.55, r, r * 0.32, 0, 0, Math.PI); c.lineTo(cx + off - r, y); c.fill();
    c.fillRect(cx + off - r, y, r * 2, th * 0.55);
    c.fillStyle = m.mid; c.beginPath(); c.ellipse(cx + off, y, r, r * 0.32, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = m.lt; c.beginPath(); c.ellipse(cx + off, y, r * 0.8, r * 0.24, 0, 0, Math.PI * 2); c.fill();
  }
  return baseY - k * th;
}

// ---------- 1 Stonekeep: carved tablets in a castle wall ----------
function stonekeep(P, o) {
  const D = mk(P, o, 1000, 820); const { c, W, Ht: Hh, h } = D; const R = rnd(11);
  for (let y = 0, row = 0; y < Hh; y += 52, row++) for (let x = -(row % 2) * 60; x < W; x += 120) {
    const v = 52 + Math.floor(R() * 18); c.fillStyle = `rgb(${v},${v + 1},${v + 6})`; c.fillRect(x + 2, y + 2, 116, 48);
    c.fillStyle = 'rgba(255,255,255,0.05)'; c.fillRect(x + 2, y + 2, 116, 4);
  }
  const vg = c.createRadialGradient(W / 2, Hh / 2, 200, W / 2, Hh / 2, 700); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.6)'); c.fillStyle = vg; c.fillRect(0, 0, W, Hh);
  // iron nameplate
  h.rr(c, 230, 40, 540, 96, 10); const ig = c.createLinearGradient(0, 40, 0, 136); ig.addColorStop(0, '#3a3c42'); ig.addColorStop(1, '#202226'); c.fillStyle = ig; c.fill(); c.strokeStyle = '#8a8d94'; c.lineWidth = 3; c.stroke();
  [[250, 60], [750, 60], [250, 116], [750, 116]].forEach(([x, y]) => { c.fillStyle = '#8a8d94'; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); });
  T(D, 'COIN VAULT', 500, 78, h.LABEL(17), P.accent2); TF(D, D.name, 500, 116, h.TITLE, 460, 44, 22, '#e4e8ee');
  KINDS.forEach((k, i) => {
    const x = 70 + i * 290, y = 170, w = 260, hh = 470; const m = h.METAL[k];
    c.beginPath(); c.moveTo(x, y + hh); c.lineTo(x, y + 90); c.arc(x + w / 2, y + 90, w / 2, Math.PI, 0); c.lineTo(x + w, y + hh); c.closePath();
    const sg = c.createLinearGradient(x, y, x + w, y + hh); sg.addColorStop(0, '#b9bbc0'); sg.addColorStop(1, '#8f9196'); c.fillStyle = sg; c.fill();
    c.lineWidth = 5; c.strokeStyle = '#25272b'; c.stroke(); c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,0.4)'; c.stroke();
    c.save(); c.beginPath(); c.moveTo(x + 14, y + hh - 14); c.lineTo(x + 14, y + 96); c.arc(x + w / 2, y + 96, w / 2 - 14, Math.PI, 0); c.lineTo(x + w - 14, y + hh - 14); c.closePath(); c.strokeStyle = 'rgba(30,32,36,0.55)'; c.lineWidth = 3; c.stroke(); c.restore();
    T(D, m.label, x + w / 2, y + 70, h.LABEL(22), '#2a2c32');
    h.coinHeap(c, x + w / 2, y + 205, 72, k, D.s[k]);
    TF(D, n(D.s[k]), x + w / 2, y + 395, h.TITLE, w - 50, 72, 34, '#1a1c20');
    c.strokeStyle = 'rgba(30,32,36,0.5)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x + 40, y + 420); c.lineTo(x + w - 40, y + 420); c.stroke();
    T(D, k === 'gold' ? 'x10,000 bronze' : k === 'silver' ? 'x100 bronze' : 'x1 bronze', x + w / 2, y + 448, h.BODY(19), '#3a3e46');
  });
  h.rr(c, 70, 670, 860, 110, 12); c.fillStyle = 'rgba(20,21,24,0.85)'; c.fill(); c.strokeStyle = '#8a8d94'; c.lineWidth = 3; c.stroke();
  T(D, 'TOTAL TREASURY', 100, 705, h.LABEL(15), '#9da0a8', 'left'); T(D, D.fmt, 100, 752, h.TITLE(38), P.accent2, 'left');
  T(D, 'NEXT GOLD', 900, 705, h.LABEL(15), '#9da0a8', 'right');
  for (let i = 0; i < 10; i++) { c.fillStyle = i < Math.round(D.pct * 10) ? '#d9a521' : '#3b3e44'; c.fillRect(580 + i * 32, 722, 28, 38); c.strokeStyle = '#111'; c.lineWidth = 2; c.strokeRect(580 + i * 32, 722, 28, 38); }
  return out(D);
}

// ======================= scene toolkit (textures, lighting, towers) =======================
function grain(c, W, Hh, amt, seed) { const id = c.getImageData(0, 0, W, Hh), d = id.data, R = rnd(seed); for (let i = 0; i < d.length; i += 4) { const v = (R() - 0.5) * amt; d[i] += v; d[i + 1] += v; d[i + 2] += v; } c.putImageData(id, 0, 0); }
function vignette(c, W, Hh, a) { const g = c.createRadialGradient(W / 2, Hh / 2, Hh * 0.32, W / 2, Hh / 2, Hh * 0.9); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${a})`); c.fillStyle = g; c.fillRect(0, 0, W, Hh); }
function softShadow(c, x, y, rx, ry, a, col) { c.save(); c.translate(x, y); c.scale(1, ry / rx); const g = c.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, `rgba(${col || '0,0,0'},${a})`); g.addColorStop(1, `rgba(${col || '0,0,0'},0)`); c.fillStyle = g; c.beginPath(); c.arc(0, 0, rx, 0, 7); c.fill(); c.restore(); }
function glowBlob(c, x, y, r, rgb, a) { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
function woodGrain(c, x, y, w, hgt, pal, seed, plank) {
  const R = rnd(seed); c.save(); c.beginPath(); c.rect(x, y, w, hgt); c.clip();
  for (let py = y, i = 0; py < y + hgt; py += plank, i++) {
    const t = R(); const g = c.createLinearGradient(0, py, 0, py + plank); g.addColorStop(0, pal[0]); g.addColorStop(1, pal[1]); c.fillStyle = g; c.fillRect(x, py, w, plank);
    c.fillStyle = `rgba(255,220,160,${0.03 + t * 0.07})`; c.fillRect(x, py, w, plank);
    for (let k = 0; k < 16; k++) { const off = 4 + R() * (plank - 8), fr = 0.004 + R() * 0.008, ph = R() * 6, am = 1.5 + R() * 3; c.strokeStyle = `rgba(20,8,0,${0.1 + R() * 0.2})`; c.lineWidth = 0.6 + R() * 1.4; c.beginPath(); for (let xx = x; xx <= x + w; xx += 16) { const yy = py + off + Math.sin(xx * fr + ph) * am; xx === x ? c.moveTo(xx, yy) : c.lineTo(xx, yy); } c.stroke(); }
    if (R() < 0.55) { const kx = x + R() * w, ky = py + plank / 2; for (let q = 4; q > 0; q--) { c.strokeStyle = `rgba(20,8,0,${0.12 + q * 0.06})`; c.lineWidth = 1.5; c.beginPath(); c.ellipse(kx, ky, q * 7, q * 3.4, 0, 0, 7); c.stroke(); } }
    c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(x, py + plank - 2, w, 2); c.fillStyle = 'rgba(255,230,180,0.12)'; c.fillRect(x, py, w, 1.5);
  } c.restore();
}
function parchment(c, x, y, w, hgt, seed) {
  const R = rnd(seed); const pts = []; const step = 28;
  for (let i = 0; i <= w; i += step) pts.push([x + i, y + (R() - 0.5) * 7]); for (let i = 0; i <= hgt; i += step) pts.push([x + w + (R() - 0.5) * 7, y + i]);
  for (let i = w; i >= 0; i -= step) pts.push([x + i, y + hgt + (R() - 0.5) * 7]); for (let i = hgt; i >= 0; i -= step) pts.push([x + (R() - 0.5) * 7, y + i]);
  const path = () => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); };
  c.save(); c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 30; c.shadowOffsetY = 10; path(); c.fillStyle = '#e8d3a0'; c.fill(); c.restore();
  c.save(); path(); c.clip(); const g = c.createLinearGradient(x, y, x + w, y + hgt); g.addColorStop(0, '#f3e4bc'); g.addColorStop(0.5, '#e9d4a2'); g.addColorStop(1, '#d9bf86'); c.fillStyle = g; c.fillRect(x - 10, y - 10, w + 20, hgt + 20);
  for (let i = 0; i < 26; i++) glowBlob(c, x + R() * w, y + R() * hgt, 50 + R() * 120, R() < 0.6 ? '150,100,40' : '110,70,30', 0.05 + R() * 0.1);
  for (let i = 0; i < 380; i++) { c.strokeStyle = `rgba(100,70,30,${0.05 + R() * 0.1})`; c.lineWidth = 0.7; const fx = x + R() * w, fy = y + R() * hgt, a = R() * 6.28, l = 4 + R() * 14; c.beginPath(); c.moveTo(fx, fy); c.lineTo(fx + Math.cos(a) * l, fy + Math.sin(a) * l); c.stroke(); }
  path(); c.strokeStyle = 'rgba(90,50,12,0.5)'; c.lineWidth = 34; c.stroke(); c.strokeStyle = 'rgba(60,30,6,0.4)'; c.lineWidth = 12; c.stroke(); c.restore();
}
function marble(c, x, y, w, hgt, seed, a, b) {
  const R = rnd(seed); c.save(); c.beginPath(); c.rect(x, y, w, hgt); c.clip(); const g = c.createLinearGradient(x, y, x + w, y + hgt); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(x, y, w, hgt);
  for (let i = 0; i < 16; i++) { c.strokeStyle = `rgba(50,40,90,${0.08 + R() * 0.16})`; c.lineWidth = 0.6 + R() * 2; c.beginPath(); let px = x + R() * w, py = y + R() * hgt; c.moveTo(px, py); for (let s = 0; s < 5; s++) { const nx = px + (R() - 0.3) * 200, ny = py + (R() - 0.5) * 80; c.quadraticCurveTo(px + (R() - 0.5) * 120, py + (R() - 0.5) * 90, nx, ny); px = nx; py = ny; } c.stroke(); }
  const sh = c.createLinearGradient(x, y, x + w, y); sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.4, 'rgba(255,255,255,0.16)'); sh.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = sh; c.fillRect(x, y, w, hgt); c.restore();
}
function bricks(c, x, y, w, hgt, base, seed, bw, bh) {
  const R = rnd(seed); c.save(); c.beginPath(); c.rect(x, y, w, hgt); c.clip(); c.fillStyle = '#0a0a10'; c.fillRect(x, y, w, hgt);
  for (let yy = y, r = 0; yy < y + hgt; yy += bh, r++) for (let xx = x - (r % 2) * bw / 2; xx < x + w; xx += bw) { const v = Math.floor((R() - 0.5) * 22); c.fillStyle = `rgb(${base[0] + v},${base[1] + v},${base[2] + v})`; c.fillRect(xx + 2, yy + 2, bw - 4, bh - 4); c.fillStyle = 'rgba(255,255,255,0.05)'; c.fillRect(xx + 2, yy + 2, bw - 4, 3); for (let k = 0; k < 14; k++) { c.fillStyle = `rgba(0,0,0,${R() * 0.18})`; c.fillRect(xx + 2 + R() * (bw - 8), yy + 2 + R() * (bh - 8), 2 + R() * 6, 2 + R() * 4); } }
  c.restore();
}
function stoneBlock(c, x, y, w, hgt, seed, moss) {
  const R = rnd(seed); c.save(); c.beginPath(); c.rect(x, y, w, hgt); c.clip(); const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, '#3c443f'); g.addColorStop(0.5, '#566159'); g.addColorStop(1, '#2f3632'); c.fillStyle = g; c.fillRect(x, y, w, hgt);
  for (let i = 0; i < 900; i++) { c.fillStyle = R() < 0.5 ? `rgba(0,0,0,${R() * 0.22})` : `rgba(255,255,255,${R() * 0.1})`; c.fillRect(x + R() * w, y + R() * hgt, 1 + R() * 4, 1 + R() * 3); }
  for (let i = 0; i < 4; i++) { c.strokeStyle = 'rgba(10,14,12,0.55)'; c.lineWidth = 1.4; c.beginPath(); let px = x + R() * w, py = y + R() * hgt * 0.5; c.moveTo(px, py); for (let s = 0; s < 6; s++) { px += (R() - 0.5) * 34; py += 10 + R() * 20; c.lineTo(px, py); } c.stroke(); }
  if (moss) for (let i = 0; i < 16; i++) glowBlob(c, x + R() * w, y + R() * 26, 16 + R() * 26, '70,120,50', 0.5);
  c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(x, y, w, 3); c.restore(); c.strokeStyle = '#111513'; c.lineWidth = 3; c.strokeRect(x, y, w, hgt);
}
function flame(c, x, y, s, rgb, core) { c.save(); c.shadowColor = `rgba(${rgb},0.9)`; c.shadowBlur = 24 * s; c.fillStyle = `rgba(${rgb},0.9)`; c.beginPath(); c.moveTo(x, y - 74 * s); c.bezierCurveTo(x + 34 * s, y - 30 * s, x + 26 * s, y + 2 * s, x, y + 2 * s); c.bezierCurveTo(x - 26 * s, y + 2 * s, x - 34 * s, y - 30 * s, x, y - 74 * s); c.fill(); c.shadowBlur = 0; c.fillStyle = core || 'rgba(255,255,255,0.8)'; c.beginPath(); c.moveTo(x, y - 40 * s); c.bezierCurveTo(x + 12 * s, y - 18 * s, x + 8 * s, y - 2 * s, x, y - 2 * s); c.bezierCurveTo(x - 8 * s, y - 2 * s, x - 12 * s, y - 18 * s, x, y - 40 * s); c.fill(); c.restore(); }

// Tall side-view coin tower with reeded edges and an engraved top face. Height grows with the count (log scale).
function tower(D, cx, baseY, kind, count, r, maxN, noShadow) {
  const c = D.c; const m = D.h.METAL[kind];
  const k = count <= 0 ? 0 : Math.max(2, Math.min(maxN, Math.round(1.5 + Math.log2(count + 1) * maxN / 6.8)));
  const th = r * 0.27, ery = r * 0.3;
  if (!noShadow) softShadow(c, cx + r * 0.3, baseY + th * 0.7, r * 1.7, r * 0.5, 0.55);
  let y = baseY;
  for (let i = 0; i < k; i++) {
    y = baseY - i * th; const x = cx + ((i * 53) % 5 - 2) * 1.4;
    const g = c.createLinearGradient(x - r, 0, x + r, 0); g.addColorStop(0, m.dk); g.addColorStop(0.14, m.mid); g.addColorStop(0.32, m.lt); g.addColorStop(0.46, m.hi); g.addColorStop(0.72, m.mid); g.addColorStop(1, m.dk);
    c.fillStyle = g; c.beginPath(); c.moveTo(x - r, y); c.lineTo(x - r, y + th); c.ellipse(x, y + th, r, ery, 0, Math.PI, 0, true); c.lineTo(x + r, y); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.2)'; c.lineWidth = 1; for (let j = -r + 5; j < r - 2; j += 6) { const q = Math.sqrt(Math.max(0, 1 - (j / r) * (j / r))); c.beginPath(); c.moveTo(x + j, y + ery * q * 0.9); c.lineTo(x + j, y + th + ery * q * 0.9); c.stroke(); }
    c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 1.5; c.beginPath(); c.ellipse(x, y + th, r, ery, 0, 0.05, Math.PI - 0.05); c.stroke();
    const tg = c.createLinearGradient(x - r, y - ery, x + r, y + ery); tg.addColorStop(0, m.lt); tg.addColorStop(0.5, m.mid); tg.addColorStop(1, m.dk);
    c.fillStyle = tg; c.beginPath(); c.ellipse(x, y, r, ery, 0, 0, 7); c.fill(); c.strokeStyle = m.dk; c.lineWidth = 1.4; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1.6; c.beginPath(); c.ellipse(x, y, r - 1, ery - 0.5, 0, Math.PI * 1.08, Math.PI * 1.85); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 1; c.beginPath(); c.ellipse(x, y, r * 0.86, ery * 0.84, 0, 0, 7); c.stroke();
  }
  if (k) {
    c.save(); c.translate(cx, y); c.scale(1, ery / r); const R2 = r * 0.62; c.strokeStyle = m.dk; c.globalAlpha = 0.7; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, R2, 0, 7); c.stroke(); c.fillStyle = m.dk; c.globalAlpha = 0.6;
    if (kind === 'gold') { for (let t = 0; t < 10; t++) { const a = t / 10 * 6.283; c.beginPath(); c.moveTo(Math.cos(a) * R2 * 0.42, Math.sin(a) * R2 * 0.42); c.lineTo(Math.cos(a) * R2 * 0.8, Math.sin(a) * R2 * 0.8); c.lineWidth = 3; c.stroke(); } c.beginPath(); c.arc(0, 0, R2 * 0.26, 0, 7); c.fill(); }
    else if (kind === 'silver') { c.beginPath(); c.arc(0, 0, R2 * 0.6, 0, 7); c.fill(); c.globalAlpha = 1; c.fillStyle = m.lt; c.beginPath(); c.arc(R2 * 0.28, -R2 * 0.12, R2 * 0.52, 0, 7); c.fill(); }
    else { c.beginPath(); c.moveTo(-R2 * 0.5, -R2 * 0.5); c.lineTo(R2 * 0.5, -R2 * 0.5); c.lineTo(R2 * 0.5, R2 * 0.1); c.lineTo(0, R2 * 0.6); c.lineTo(-R2 * 0.5, R2 * 0.1); c.closePath(); c.fill(); }
    c.restore();
  }
  return y;
}
// Tower drawn off-screen, then lit: a main tint from one side, an optional rim light on the other, optional underglow.
function towerLit(D, x, by, kind, count, r, mx, o) {
  o = o || {}; const off = createCanvas(D.W, D.Ht); const oc = off.getContext('2d'); const D2 = { c: oc, h: D.h };
  if (o.shadow !== false) softShadow(D.c, x + r * 0.3, by + r * 0.2, r * 1.7, r * 0.5, o.shadow || 0.55, o.shadowRgb);
  const top = tower(D2, x, by, kind, count, r, mx, true); oc.globalCompositeOperation = 'source-atop';
  const dir = o.dir || 'R'; const lg = oc.createLinearGradient(x - r, 0, x + r, 0); const dk = `rgba(0,0,0,${o.dark == null ? 0.24 : o.dark})`; const tn = D.h.rgba(o.tint || '#ffffff', o.a == null ? 0.2 : o.a);
  if (dir === 'R') { lg.addColorStop(0, dk); lg.addColorStop(1, tn); } else if (dir === 'L') { lg.addColorStop(0, tn); lg.addColorStop(1, dk); } else { lg.addColorStop(0, 'rgba(0,0,0,0.2)'); lg.addColorStop(0.5, 'rgba(0,0,0,0.26)'); lg.addColorStop(1, 'rgba(0,0,0,0.2)'); }
  oc.fillStyle = lg; oc.fillRect(x - r - 4, top - 20, r * 2 + 8, by - top + r); if (o.rim) { const rg = oc.createLinearGradient(x - r, 0, x + r, 0); rg.addColorStop(0, D.h.rgba(o.rim, o.rimA || 0.5)); rg.addColorStop(0.16, D.h.rgba(o.rim, 0)); rg.addColorStop(0.84, D.h.rgba(o.rim, 0)); rg.addColorStop(1, D.h.rgba(o.rim, o.rimA || 0.5)); oc.fillStyle = rg; oc.fillRect(x - r - 4, top - 20, r * 2 + 8, by - top + r); }
  const vg = oc.createLinearGradient(0, top, 0, by + 6); vg.addColorStop(0, D.h.rgba(o.tint || '#ffffff', 0.08)); vg.addColorStop(1, 'rgba(0,0,0,0.13)'); oc.fillStyle = vg; oc.fillRect(x - r - 4, top - 20, r * 2 + 8, by - top + r);
  if (o.under) { const ug = oc.createLinearGradient(0, by - r * 1.1, 0, by + 6); ug.addColorStop(0, D.h.rgba(o.under, 0)); ug.addColorStop(1, D.h.rgba(o.under, o.underA || 0.5)); oc.fillStyle = ug; oc.fillRect(x - r - 4, by - r * 1.2, r * 2 + 8, r * 1.4); }
  D.c.drawImage(off, 0, 0); return top;
}
function reflect(D, planeY, depth, alpha, fn) { const c = D.c; c.save(); c.beginPath(); c.rect(0, planeY, D.W, depth); c.clip(); c.translate(0, 2 * planeY); c.scale(1, -1); c.globalAlpha = alpha; fn(); c.restore(); }
function mug(c, x, y, s) { c.save(); const g = c.createLinearGradient(x - 26 * s, 0, x + 26 * s, 0); g.addColorStop(0, '#6a4420'); g.addColorStop(0.4, '#b4803c'); g.addColorStop(1, '#4a2c12'); c.fillStyle = g; c.fillRect(x - 26 * s, y - 56 * s, 52 * s, 56 * s); c.strokeStyle = '#2a1808'; c.lineWidth = 3; c.strokeRect(x - 26 * s, y - 56 * s, 52 * s, 56 * s); c.lineWidth = 7 * s; c.beginPath(); c.arc(x + 28 * s, y - 28 * s, 16 * s, -1.4, 1.4); c.stroke(); c.fillStyle = '#f4ead0'; c.beginPath(); c.ellipse(x, y - 58 * s, 28 * s, 9 * s, 0, 0, 7); c.fill(); c.restore(); }
function pouch(c, x, y, s) { c.save(); softShadow(c, x, y + 4 * s, 44 * s, 12 * s, 0.5); const g = c.createRadialGradient(x - 10 * s, y - 24 * s, 4, x, y - 20 * s, 44 * s); g.addColorStop(0, '#8a5a30'); g.addColorStop(1, '#3a2210'); c.fillStyle = g; c.beginPath(); c.ellipse(x, y - 22 * s, 38 * s, 30 * s, 0, 0, 7); c.fill(); c.beginPath(); c.moveTo(x - 16 * s, y - 46 * s); c.quadraticCurveTo(x, y - 74 * s, x + 16 * s, y - 46 * s); c.fill(); c.strokeStyle = '#d9b06a'; c.lineWidth = 3 * s; c.beginPath(); c.moveTo(x - 17 * s, y - 47 * s); c.lineTo(x + 17 * s, y - 47 * s); c.stroke(); c.restore(); }

// ---------- 2 Golden Arcanum: candle-lit marble altar under a night sky ----------
function arcanum(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D; const R = rnd(22);
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#07051a'); g.addColorStop(0.6, '#1b1240'); g.addColorStop(1, '#2a1a54'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  [[200, 150, 280, '120,80,220', 0.3], [780, 110, 300, '60,140,230', 0.26], [500, 280, 340, '210,90,200', 0.22], [900, 330, 220, '80,210,200', 0.2]].forEach(([x, y, r, rgb, a]) => glowBlob(c, x, y, r, rgb, a));
  for (let i = 0; i < 190; i++) { const x = R() * W, y = R() * 440, s = R(); c.fillStyle = `rgba(245,235,200,${0.2 + s * 0.7})`; c.beginPath(); c.arc(x, y, s * 1.7 + 0.3, 0, 7); c.fill(); if (s > 0.93) { c.strokeStyle = 'rgba(255,240,200,0.6)'; c.lineWidth = 1; c.beginPath(); c.moveTo(x - 7, y); c.lineTo(x + 7, y); c.moveTo(x, y - 7); c.lineTo(x, y + 7); c.stroke(); } }
  glowBlob(c, 840, 120, 120, '255,240,200', 0.35); c.fillStyle = '#f4ecd0'; c.beginPath(); c.arc(840, 120, 36, 0, 7); c.fill(); c.fillStyle = '#1b1240'; c.beginPath(); c.arc(856, 112, 32, 0, 7); c.fill();
  grain(c, W, Hh, 10, 5);
  c.strokeStyle = P.edge; c.lineWidth = 3; c.strokeRect(22, 22, W - 44, Hh - 44); c.lineWidth = 1; c.strokeRect(34, 34, W - 68, Hh - 68);
  T(D, 'THE COIN PURSE OF', 500, 84, h.LABEL(15), P.muted); TF(D, D.name, 500, 140, h.TITLE, 560, 58, 26, P.ink); h.diamond(c, 500, 164, 9, P.accent);
  // altar
  c.beginPath(); c.moveTo(110, 470); c.lineTo(890, 470); c.lineTo(950, 548); c.lineTo(50, 548); c.closePath(); c.save(); c.clip(); marble(c, 50, 470, 900, 80, 31, '#eae4f6', '#b9b0d6'); c.restore(); c.strokeStyle = P.edge; c.lineWidth = 3; c.stroke();
  marble(c, 50, 548, 900, 152, 32, '#8f86b0', '#3d3560'); c.strokeStyle = P.edge; c.lineWidth = 3; c.strokeRect(50, 548, 900, 152); c.strokeStyle = h.rgba(P.edge, 0.7); c.lineWidth = 1.5; c.strokeRect(62, 560, 876, 128);
  c.fillStyle = 'rgba(255,255,255,0.45)'; c.fillRect(110, 471, 780, 3);
  [[130, 'L'], [870, 'R']].forEach(([x]) => { glowBlob(c, x, 408, 130, '255,200,100', 0.4); softShadow(c, x, 512, 30, 9, 0.5); const cg = c.createLinearGradient(x - 14, 0, x + 14, 0); cg.addColorStop(0, '#cfc4a4'); cg.addColorStop(0.5, '#fbf3d8'); cg.addColorStop(1, '#a89c7c'); c.fillStyle = cg; c.fillRect(x - 14, 420, 28, 92); flame(c, x, 410, 0.34, '255,190,70', 'rgba(255,250,220,0.95)'); });
  // light shaft over the gold tower
  const sh = c.createLinearGradient(0, 0, 0, 480); sh.addColorStop(0, 'rgba(255,225,140,0)'); sh.addColorStop(1, 'rgba(255,225,140,0.2)'); c.fillStyle = sh; c.beginPath(); c.moveTo(450, 0); c.lineTo(550, 0); c.lineTo(640, 490); c.lineTo(360, 490); c.closePath(); c.fill();
  for (let i = 0; i < 26; i++) { c.fillStyle = `rgba(255,235,170,${0.2 + R() * 0.5})`; c.beginPath(); c.arc(380 + R() * 240, 160 + R() * 320, R() * 1.8 + 0.5, 0, 7); c.fill(); }
  const spec = [[290, 'silver', 62, 11, 'L'], [710, 'bronze', 62, 12, 'R'], [500, 'gold', 76, 12, 'R']];
  spec.forEach(([x, k, r, mx, d]) => { const by = k === 'gold' ? 506 : 510; reflect(D, by + 6, 46, 0.16, () => tower(D, x, by, k, D.s[k], r, mx, true));
    if (k === 'gold') glowBlob(c, x, by - 90, 150, '255,215,110', 0.22);
    towerLit(D, x, by, k, D.s[k], r, mx, { tint: '#ffd27a', a: 0.28, dir: d, rim: '#ffe9b0', rimA: 0.18 }); h.coin(c, x + r * 1.28, by - r * 0.42, r * 0.6, k); });
  spec.forEach(([x, k]) => { h.rr(c, x - 98, 584, 196, 92, 12); const pg = c.createLinearGradient(0, 584, 0, 676); pg.addColorStop(0, '#f0d68a'); pg.addColorStop(1, '#a27a2a'); c.fillStyle = pg; c.fill(); c.strokeStyle = '#4a360e'; c.lineWidth = 3; c.stroke();
    T(D, h.METAL[k].label, x, 608, h.LABEL(13), '#5a4210'); c.save(); c.shadowColor = 'rgba(255,240,190,0.8)'; c.shadowOffsetY = 1; TF(D, n(D.s[k]), x, 662, h.TITLE, 170, 60, 26, '#2e2006'); c.restore(); });
  h.rr(c, 300, 712, 400, 38, 19); c.fillStyle = 'rgba(0,0,0,0.5)'; c.fill(); c.strokeStyle = P.edge; c.lineWidth = 2; c.stroke(); T(D, D.fmt, 500, 739, h.TITLE(24), P.accent);
  vignette(c, W, Hh, 0.45); return out(D);
}

// ---------- 3 Retro Court: a royal decree on a candle-lit desk ----------
function ledger(P, o) {
  const D = mk(P, o, 1000, 800); const { c, W, Ht: Hh, h } = D; const INK = '#3a2312', ACC = '#8a2b2b';
  woodGrain(c, 0, 0, W, Hh, ['#4e3019', '#2a190c'], 7, 100); glowBlob(c, 80, 60, 460, '255,170,70', 0.4);
  parchment(c, 70, 38, 860, 724, 5); grain(c, W, Hh, 15, 3);
  T(D, 'BY ROYAL DECREE', 500, 108, h.LABEL(16), ACC); TF(D, D.name, 500, 170, h.TITLE, 600, 60, 28, INK);
  c.strokeStyle = ACC; c.lineWidth = 2; c.beginPath(); c.moveTo(220, 194); c.lineTo(450, 194); c.moveTo(550, 194); c.lineTo(780, 194); c.stroke(); h.diamond(c, 500, 194, 9, ACC);
  T(D, 'Let it be known that the bearer of this scroll holds in coin:', 500, 232, h.BODY(21), '#6a4a2a');
  [[250, 'gold', 68, 'L'], [500, 'silver', 62, 'L'], [750, 'bronze', 62, 'L']].forEach(([x, k, r, d]) => { const by = 500;
    c.strokeStyle = 'rgba(90,50,16,0.35)'; c.lineWidth = 2; c.beginPath(); c.ellipse(x, by + 8, r * 1.5, r * 0.5, 0, 0, 7); c.stroke();
    towerLit(D, x, by, k, D.s[k], r, 12, { tint: '#ffd9a0', a: 0.2, dir: d, shadowRgb: '60,30,8', shadow: 0.55 }); h.coin(c, x + r * 1.28, by - r * 0.42, r * 0.6, k);
    T(D, h.METAL[k].label, x, 566, h.LABEL(14), '#7a5a34'); c.save(); c.shadowColor = 'rgba(58,35,18,0.55)'; c.shadowBlur = 3; TF(D, n(D.s[k]), x, 634, h.TITLE, 210, 72, 30, INK); c.restore(); });
  c.strokeStyle = 'rgba(58,35,18,0.5)'; c.lineWidth = 2; c.beginPath(); c.moveTo(130, 672); c.lineTo(870, 672); c.stroke();
  T(D, 'TOTAL TREASURE', 130, 700, h.LABEL(13), '#7a5a34', 'left'); TF(D, D.fmt, 130, 738, h.TITLE, 430, 36, 20, ACC, 'left');
  c.save(); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 10; c.shadowOffsetY = 5; c.beginPath(); for (let i = 0; i < 28; i++) { const a = i / 28 * 6.283, rr = 54 + (i % 2 ? 6 : -2); c.lineTo(830 + Math.cos(a) * rr, 716 + Math.sin(a) * rr); } c.closePath(); const sg = c.createRadialGradient(815, 700, 4, 830, 716, 60); sg.addColorStop(0, '#d44a40'); sg.addColorStop(1, '#6e1414'); c.fillStyle = sg; c.fill(); c.restore();
  c.strokeStyle = 'rgba(255,200,190,0.35)'; c.lineWidth = 3; c.beginPath(); c.arc(830, 716, 38, 0, 7); c.stroke(); h.diamond(c, 830, 716, 17, 'rgba(255,210,200,0.45)');
  c.fillStyle = 'rgba(58,35,18,0.18)'; c.fillRect(590, 724, 150, 8); c.fillStyle = ACC; c.fillRect(590, 724, 150 * D.pct, 8);
  vignette(c, W, Hh, 0.4); return out(D);
}

// ---------- 4 Woodmere: tavern counter under a hanging lantern ----------
function woodmere(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D;
  woodGrain(c, 0, 0, W, 500, ['#3e2713', '#22140a'], 9, 62);
  [[110, 300, 'L'], [890, 300, 'R']].forEach(([x, y]) => { const bg = c.createLinearGradient(x - 64, 0, x + 64, 0); bg.addColorStop(0, '#2a180a'); bg.addColorStop(0.45, '#7a4e26'); bg.addColorStop(1, '#2a180a'); c.fillStyle = bg; c.beginPath(); c.moveTo(x - 58, y + 170); c.quadraticCurveTo(x - 76, y + 85, x - 58, y); c.lineTo(x + 58, y); c.quadraticCurveTo(x + 76, y + 85, x + 58, y + 170); c.closePath(); c.fill(); c.strokeStyle = '#17100a'; c.lineWidth = 3; c.stroke(); [28, 142].forEach((dy) => { c.fillStyle = '#26211c'; c.fillRect(x - 68, y + dy - 6, 136, 12); }); });
  woodGrain(c, 0, 250, W, 16, ['#6a4524', '#3e2810'], 13, 16);
  [[300, '#3a7a4a'], [345, '#7a3a3a'], [650, '#3a5a8a'], [700, '#8a7a3a']].forEach(([x, col]) => { c.fillStyle = col; h.rr(c, x - 14, 196, 28, 54, 6); c.fill(); c.fillStyle = '#1a120a'; c.fillRect(x - 5, 176, 10, 24); c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(x - 9, 204, 4, 40); });
  grain(c, W, 500, 9, 4);
  c.strokeStyle = '#17100a'; c.lineWidth = 4; [330, 470].forEach((x) => { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 70); c.stroke(); }); h.rr(c, 280, 70, 240, 74, 8); c.fillStyle = '#d6b27c'; c.fill(); c.strokeStyle = '#2a1a0c'; c.lineWidth = 5; c.stroke(); T(D, 'THE COIN PURSE', 400, 96, h.LABEL(12), '#6a4520'); TF(D, D.name, 400, 130, h.TITLE, 200, 34, 18, '#34220f');
  c.strokeStyle = '#17100a'; c.lineWidth = 3; c.beginPath(); c.moveTo(860, 0); c.lineTo(860, 100); c.stroke(); glowBlob(c, 860, 150, 480, '255,170,70', 0.55); c.fillStyle = '#17100a'; c.fillRect(844, 98, 32, 10); c.fillRect(840, 144, 40, 10); c.fillStyle = 'rgba(255,215,120,0.9)'; c.fillRect(848, 108, 24, 36); c.strokeStyle = '#17100a'; c.lineWidth = 3; c.strokeRect(848, 108, 24, 36);
  woodGrain(c, 0, 490, W, 70, ['#b27c46', '#8a5c30'], 11, 70); woodGrain(c, 0, 560, W, 200, ['#6a4422', '#3a2412'], 17, 66); c.fillStyle = 'rgba(255,225,170,0.35)'; c.fillRect(0, 490, W, 3); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(0, 558, W, 4);
  grain(c, W, Hh, 9, 6); glowBlob(c, 860, 520, 360, '255,180,80', 0.3);
  pouch(c, 80, 536, 1); mug(c, 925, 540, 0.8);
  [[250, 'gold', 68], [500, 'silver', 62], [740, 'bronze', 62]].forEach(([x, k, r]) => { const by = 530; towerLit(D, x, by, k, D.s[k], r, 12, { tint: '#ffbe6a', a: 0.32, dir: 'R', shadowRgb: '30,14,4', rim: '#ffcf8a', rimA: 0.12 }); h.coin(c, x + r * 1.28, by - r * 0.42, r * 0.6, k); });
  [[250, 'gold'], [500, 'silver'], [740, 'bronze']].forEach(([x, k]) => { h.rr(c, x - 108, 596, 216, 100, 10); const pg = c.createLinearGradient(0, 596, 0, 696); pg.addColorStop(0, '#e8c46a'); pg.addColorStop(1, '#a8782a'); c.fillStyle = pg; c.fill(); c.strokeStyle = '#3a2408'; c.lineWidth = 3; c.stroke(); [[x - 94, 610], [x + 94, 610], [x - 94, 682], [x + 94, 682]].forEach(([rx, ry]) => { c.fillStyle = '#4a3010'; c.beginPath(); c.arc(rx, ry, 3.5, 0, 7); c.fill(); });
    T(D, h.METAL[k].label, x, 620, h.LABEL(13), '#5a3a10'); c.save(); c.shadowColor = 'rgba(255,235,170,0.8)'; c.shadowOffsetY = 1; TF(D, n(D.s[k]), x, 676, h.TITLE, 190, 58, 26, '#2a1806'); c.restore(); });
  T(D, `TAB: ${D.fmt}`, 500, 732, h.TITLE(26), '#f4d694'); c.fillStyle = 'rgba(0,0,0,0.4)'; c.fillRect(700, 722, 220, 8); c.fillStyle = '#e9b86a'; c.fillRect(700, 722, 220 * D.pct, 8);
  vignette(c, W, Hh, 0.5); return out(D);
}

// ---------- 5 Emblem Noir: one hero coin, editorial layout ----------
function noir(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D;
  c.fillStyle = '#0c0c0e'; c.fillRect(0, 0, W, Hh);
  const g = c.createRadialGradient(250, 380, 20, 250, 380, 520); g.addColorStop(0, 'rgba(198,166,100,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  c.strokeStyle = P.edge; c.lineWidth = 1.5; c.strokeRect(28, 28, W - 56, Hh - 56);
  h.coin(c, 230, 360, 205, 'gold');
  c.save(); c.translate(70, 380); c.rotate(-Math.PI / 2); T(D, D.name.toUpperCase(), 0, 0, h.LABEL(15), P.edge); c.restore();
  T(D, 'GOLD', 520, 140, h.LABEL(16), P.edge, 'left'); TF(D, n(D.s.gold), 520, 270, (px) => `300 ${px}px "Cinzel", serif`, 420, 170, 70, P.ink, 'left');
  c.strokeStyle = h.rgba(P.edge, 0.6); c.beginPath(); c.moveTo(520, 310); c.lineTo(940, 310); c.stroke();
  ['silver', 'bronze'].forEach((k, i) => { const y = 340 + i * 130;
    h.coin(c, 585, y + 55, 46, k); T(D, h.METAL[k].label, 665, y + 36, h.LABEL(14), P.muted, 'left');
    TF(D, n(D.s[k]), 665, y + 96, (px) => `300 ${px}px "Cinzel", serif`, 270, 66, 30, P.ink, 'left');
    c.strokeStyle = h.rgba(P.edge, 0.25); c.beginPath(); c.moveTo(520, y + 125); c.lineTo(940, y + 125); c.stroke(); });
  T(D, 'TOTAL', 80, 640, h.LABEL(13), P.muted, 'left'); T(D, D.fmt, 80, 688, h.TITLE(36), P.accent, 'left');
  c.fillStyle = 'rgba(255,255,255,0.1)'; c.fillRect(520, 664, 420, 3); c.fillStyle = P.accent; c.fillRect(520, 664, 420 * D.pct, 3); T(D, `${Math.floor(D.pct * 100)}% to next gold`, 940, 690, h.BODY(18), P.muted, 'right');
  c.fillStyle = P.seal; c.fillRect(940 - 14, 28, 14, 70);
  return out(D);
}

// ---------- 6 Soul Forge: coin towers on an iron slab in front of a roaring furnace ----------
function forge(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D; const R = rnd(66);
  bricks(c, 0, 0, W, 540, [44, 42, 56], 66, 100, 46); glowBlob(c, 500, 400, 520, '255,110,40', 0.4);
  c.beginPath(); c.moveTo(290, 560); c.lineTo(290, 250); c.arc(500, 250, 210, Math.PI, 0); c.lineTo(710, 560); c.closePath(); const fg = c.createRadialGradient(500, 520, 20, 500, 420, 300); fg.addColorStop(0, '#fff2a8'); fg.addColorStop(0.3, '#ffb23a'); fg.addColorStop(0.7, '#d4501a'); fg.addColorStop(1, '#4a1410'); c.fillStyle = fg; c.fill(); c.lineWidth = 16; c.strokeStyle = '#14141c'; c.stroke(); c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,0.12)'; c.stroke();
  c.save(); c.beginPath(); c.moveTo(290, 560); c.lineTo(290, 250); c.arc(500, 250, 210, Math.PI, 0); c.lineTo(710, 560); c.closePath(); c.clip(); for (let i = 0; i < 11; i++) { const x = 300 + i * 40 + R() * 10, s = 0.9 + R() * 0.9; flame(c, x, 560, s * 1.5, i % 2 ? '255,150,40' : '255,200,70', 'rgba(255,245,200,0.7)'); } c.restore();
  grain(c, W, Hh, 12, 3);
  for (let i = 0; i < 70; i++) { const x = 250 + R() * 500, y = 120 + R() * 420; c.fillStyle = `rgba(255,${150 + R() * 90},60,${0.3 + R() * 0.6})`; c.beginPath(); c.arc(x, y, R() * 2.2 + 0.4, 0, 7); c.fill(); }
  h.rr(c, 40, 548, 920, 190, 10); const ig = c.createLinearGradient(0, 548, 0, 738); ig.addColorStop(0, '#5a5a70'); ig.addColorStop(0.18, '#34344a'); ig.addColorStop(1, '#12121c'); c.fillStyle = ig; c.fill(); c.strokeStyle = '#0a0a12'; c.lineWidth = 4; c.stroke();
  const rg = c.createLinearGradient(0, 548, 0, 600); rg.addColorStop(0, 'rgba(255,140,50,0.5)'); rg.addColorStop(1, 'rgba(255,140,50,0)'); c.fillStyle = rg; c.fillRect(44, 550, 912, 52); c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(44, 550, 912, 3);
  T(D, 'SOUL FORGE', 60, 78, h.LABEL(15), P.accent2, 'left'); TF(D, D.name, 60, 128, h.TITLE, 500, 54, 24, P.ink, 'left'); T(D, D.fmt, 940, 118, h.TITLE(30), P.accent, 'right');
  [[220, 'gold', 68], [500, 'silver', 64], [780, 'bronze', 64]].forEach(([x, k, r]) => { const by = 584; const top = towerLit(D, x, by, k, D.s[k], r, 11, { dir: 'B', rim: '#ff9a40', rimA: 0.6, tint: '#ff9a40', a: 0.2, shadow: 0.5, under: '#ff6a20', underA: 0.35 }); h.coin(c, x + r * 1.28, by - r * 0.42, r * 0.6, k); flame(c, x, top - 22, 0.8, '127,215,208', 'rgba(230,255,252,0.9)'); });
  [[220, 'gold'], [500, 'silver'], [780, 'bronze']].forEach(([x, k]) => { h.rr(c, x - 112, 620, 224, 96, 8); const pg = c.createLinearGradient(0, 620, 0, 716); pg.addColorStop(0, '#2c2c40'); pg.addColorStop(1, '#14141f'); c.fillStyle = pg; c.fill(); c.strokeStyle = h.rgba(P.accent2, 0.8); c.lineWidth = 2; c.stroke(); [[x - 98, 634], [x + 98, 634], [x - 98, 702], [x + 98, 702]].forEach(([rx, ry]) => { c.fillStyle = '#6a6a84'; c.beginPath(); c.arc(rx, ry, 3.5, 0, 7); c.fill(); });
    T(D, h.METAL[k].label, x, 646, h.LABEL(13), P.accent2); c.save(); c.shadowColor = P.accent2; c.shadowBlur = 14; TF(D, n(D.s[k]), x, 698, h.TITLE, 190, 58, 26, '#f2ecff'); c.restore(); });
  vignette(c, W, Hh, 0.5); return out(D);
}

// ---------- 8 Neon Arcade: synthwave sunset, towers on a glowing grid ----------
function neon(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D; const R = rnd(88); const HZ = 430;
  const sky = c.createLinearGradient(0, 0, 0, HZ); sky.addColorStop(0, '#0d0626'); sky.addColorStop(0.5, '#4a1478'); sky.addColorStop(0.85, '#d8318c'); sky.addColorStop(1, '#ff8a4a'); c.fillStyle = sky; c.fillRect(0, 0, W, HZ);
  for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(255,255,255,${0.2 + R() * 0.6})`; c.beginPath(); c.arc(R() * W, R() * 250, R() * 1.4 + 0.3, 0, 7); c.fill(); }
  const so = createCanvas(W, Hh), sc = so.getContext('2d'); const sg = sc.createLinearGradient(0, 190, 0, HZ); sg.addColorStop(0, '#ffe45a'); sg.addColorStop(0.55, '#ff6aa0'); sg.addColorStop(1, '#d81a8c'); sc.fillStyle = sg; sc.beginPath(); sc.arc(500, 330, 150, 0, 7); sc.fill(); sc.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 8; i++) sc.fillRect(300, 340 + i * 18, 400, 3 + i * 1.7); glowBlob(c, 500, 330, 330, '255,80,160', 0.45); c.drawImage(so, 0, 0);
  c.fillStyle = '#1e0a3e'; c.beginPath(); c.moveTo(0, HZ); [[0, 60], [80, 120], [170, 70], [260, 140], [350, 80], [420, 40]].forEach(([x, y]) => c.lineTo(x, HZ - y)); c.lineTo(500, HZ); c.lineTo(0, HZ); c.fill(); c.beginPath(); c.moveTo(500, HZ); [[580, 50], [660, 110], [740, 60], [830, 150], [920, 80], [1000, 100]].forEach(([x, y]) => c.lineTo(x, HZ - y)); c.lineTo(1000, HZ); c.closePath(); c.fill();
  const fl = c.createLinearGradient(0, HZ, 0, Hh); fl.addColorStop(0, '#2a0a4a'); fl.addColorStop(1, '#07020f'); c.fillStyle = fl; c.fillRect(0, HZ, W, Hh - HZ);
  c.save(); c.shadowColor = '#ff4fa0'; c.shadowBlur = 10; c.strokeStyle = 'rgba(255,90,190,0.75)'; c.lineWidth = 1.6; for (let i = -16; i <= 16; i++) { c.beginPath(); c.moveTo(500 + i * 26, HZ); c.lineTo(500 + i * 250, Hh); c.stroke(); } for (let j = 1; j <= 17; j++) { const y = HZ + Math.pow(j / 17, 2.2) * (Hh - HZ); c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); } c.restore();
  c.save(); c.shadowColor = '#ff7ac8'; c.shadowBlur = 22; c.fillStyle = '#ffd0ec'; c.fillRect(0, HZ - 1, W, 3); c.restore();
  glow(c, '#ff4fa0', 26, () => T(D, 'COIN PURSE', 500, 92, h.TITLE(58), '#ffe6f4')); T(D, `${D.name.toUpperCase()}  /  ${D.fmt}`, 500, 136, h.LABEL(17), '#7ff0ff');
  const cols = ['#ff4fa0', '#40e0ff', '#ffd040'];
  [[200, 'gold', 68], [500, 'silver', 64], [800, 'bronze', 64]].forEach(([x, k, r], i) => { const by = 552;
    glow(c, cols[i], 20, () => { c.strokeStyle = cols[i]; c.lineWidth = 3; c.beginPath(); c.ellipse(x, by + 10, r * 1.55, r * 0.5, 0, 0, 7); c.stroke(); });
    reflect(D, by + 12, 62, 0.2, () => tower(D, x, by, k, D.s[k], r, 11, true));
    towerLit(D, x, by, k, D.s[k], r, 11, { tint: '#ff4fa0', a: 0.34, dir: 'R', rim: '#40e0ff', rimA: 0.4, shadow: 0.5 }); h.coin(c, x + r * 1.28, by - r * 0.42, r * 0.6, k);
    glow(c, cols[i], 16, () => { T(D, h.METAL[k].label, x, 672, h.LABEL(14), cols[i]); TF(D, n(D.s[k]), x, 730, (px) => `900 ${px}px "Cinzel Deco", "Cinzel", serif`, 230, 56, 28, cols[i]); }); });
  for (let y = 0; y < Hh; y += 4) { c.fillStyle = 'rgba(0,0,0,0.1)'; c.fillRect(0, y, W, 2); }
  vignette(c, W, Hh, 0.45); return out(D);
}

// ---------- 9 Rune Monolith: mossy plinths ringed by a glowing rune circle ----------
function monolith(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D; const R = rnd(99);
  bricks(c, 0, 0, W, 560, [30, 40, 36], 99, 120, 60); const bg = c.createLinearGradient(0, 0, 0, Hh); bg.addColorStop(0, 'rgba(6,12,10,0.55)'); bg.addColorStop(1, 'rgba(6,12,10,0.15)'); c.fillStyle = bg; c.fillRect(0, 0, W, Hh);
  [[180, 0.1], [520, 0.07], [820, 0.09]].forEach(([x, a]) => { const rg = c.createLinearGradient(0, 0, 0, 560); rg.addColorStop(0, `rgba(220,255,230,${a})`); rg.addColorStop(1, 'rgba(220,255,230,0)'); c.fillStyle = rg; c.beginPath(); c.moveTo(x - 30, 0); c.lineTo(x + 40, 0); c.lineTo(x + 170, 560); c.lineTo(x - 120, 560); c.closePath(); c.fill(); });
  const fl = c.createLinearGradient(0, 520, 0, Hh); fl.addColorStop(0, '#17201c'); fl.addColorStop(1, '#0b100e'); c.fillStyle = fl; c.fillRect(0, 520, W, 240); c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 2; for (let i = -8; i <= 8; i++) { c.beginPath(); c.moveTo(500 + i * 40, 520); c.lineTo(500 + i * 190, Hh); c.stroke(); } for (let j = 1; j < 8; j++) { const y = 520 + Math.pow(j / 8, 1.8) * 240; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  grain(c, W, Hh, 12, 3);
  glowBlob(c, 500, 650, 480, '232,120,40', 0.28);
  c.save(); c.shadowColor = '#e8883a'; c.shadowBlur = 16; [[440, 96, 3], [400, 84, 1.5], [350, 74, 1]].forEach(([rx, ry, lw]) => { c.strokeStyle = h.rgba(P.accent, 0.85); c.lineWidth = lw; c.beginPath(); c.ellipse(500, 656, rx, ry, 0, 0, 7); c.stroke(); }); for (let t = 0; t < 60; t++) { const a = t / 60 * 6.283, x1 = 500 + Math.cos(a) * 400, y1 = 656 + Math.sin(a) * 84, x2 = 500 + Math.cos(a) * 440, y2 = 656 + Math.sin(a) * 96; c.strokeStyle = h.rgba(P.accent, t % 4 ? 0.5 : 0.9); c.lineWidth = t % 4 ? 1.5 : 3; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); } c.restore();
  T(D, 'THE RUNE HOARD', 500, 70, h.LABEL(16), P.accent); TF(D, D.name, 500, 124, h.TITLE, 600, 54, 26, P.ink);
  [[220, 'silver', 500, 64], [500, 'gold', 440, 70], [780, 'bronze', 500, 64]].forEach(([x, k, top, r]) => { const w = 250, bot = 690;
    softShadow(c, x, bot + 4, w * 0.62, 18, 0.6); stoneBlock(c, x - w / 2, top, w, bot - top, x, true);
    for (let q = 0; q < 3; q++) glow(c, P.accent, 12, () => { c.strokeStyle = h.rgba(P.accent, 0.85); c.lineWidth = 3; [x - w / 2 + 26, x + w / 2 - 26].forEach((rx, s) => { const ry = top + 44 + q * 34, d = s ? -1 : 1; c.beginPath(); c.moveTo(rx, ry); c.lineTo(rx + 11 * d, ry + 13); c.lineTo(rx - 3 * d, ry + 26); c.stroke(); }); });
    T(D, h.METAL[k].label, x, top + 70, h.LABEL(13), P.accent2); c.save(); c.shadowColor = '#e8883a'; c.shadowBlur = 14; TF(D, n(D.s[k]), x, top + 138, h.TITLE, w - 90, 64, 28, '#ffd9a8'); c.restore();
    towerLit(D, x, top - 4, k, D.s[k], r, k === 'gold' ? 9 : 11, { dir: 'B', under: '#ff8a30', underA: 0.5, rim: '#ffb060', rimA: 0.18, tint: '#ffb060', a: 0.16, shadow: 0.5 }); h.coin(c, x + r * 1.28, top - 4 - r * 0.42, r * 0.6, k); });
  for (let i = 0; i < 50; i++) { c.fillStyle = `rgba(255,${140 + R() * 80},60,${0.3 + R() * 0.6})`; c.beginPath(); c.arc(R() * W, 120 + R() * 560, R() * 2 + 0.4, 0, 7); c.fill(); }
  c.fillStyle = 'rgba(10,16,14,0.88)'; c.fillRect(0, 710, W, 50); T(D, D.fmt, 60, 744, h.TITLE(26), P.accent, 'left'); c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(600, 730, 340, 8); c.fillStyle = P.accent; c.fillRect(600, 730, 340 * D.pct, 8);
  vignette(c, W, Hh, 0.5); return out(D);
}

// ---------- 10 Crimson Court: velvet drapes, hanging banners ----------
function crimson(P, o) {
  const D = mk(P, o, 1000, 880); const { c, W, Ht: Hh, h } = D;
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#521018'); g.addColorStop(1, '#2a070e'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  for (let x = 0; x < W; x += 36) { c.fillStyle = x % 72 ? 'rgba(0,0,0,0.12)' : 'rgba(255,120,120,0.05)'; c.fillRect(x, 0, 18, Hh); }
  for (let i = 0; i < 4; i++) { const x0 = i * 250; c.beginPath(); c.moveTo(x0, 0); c.quadraticCurveTo(x0 + 125, 120, x0 + 250, 0); c.closePath(); c.fillStyle = '#70182a'; c.fill(); c.strokeStyle = P.accent; c.lineWidth = 4; c.beginPath(); c.moveTo(x0, 0); c.quadraticCurveTo(x0 + 125, 120, x0 + 250, 0); c.stroke(); c.fillStyle = P.accent; c.beginPath(); c.arc(x0, 4, 9, 0, 7); c.fill(); }
  h.rr(c, 250, 120, 500, 100, 12); c.fillStyle = '#2c0810'; c.fill(); c.strokeStyle = P.accent; c.lineWidth = 4; c.stroke(); c.lineWidth = 1.5; h.rr(c, 258, 128, 484, 84, 8); c.stroke();
  T(D, 'THE CROWN TREASURY', 500, 154, h.LABEL(15), P.accent); TF(D, D.name, 500, 200, h.TITLE, 440, 46, 22, P.ink);
  KINDS.forEach((k, i) => { const x = 80 + i * 290, y = 260, w = 260, hh = 450; const m = h.METAL[k];
    c.fillStyle = P.accent; c.fillRect(x - 6, y - 10, w + 12, 12);
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + w, y); c.lineTo(x + w, y + hh); c.lineTo(x + w / 2, y + hh - 70); c.lineTo(x, y + hh); c.closePath();
    const bg = c.createLinearGradient(0, y, 0, y + hh); bg.addColorStop(0, '#8c1824'); bg.addColorStop(1, '#5c0f1a'); c.fillStyle = bg; c.fill(); c.strokeStyle = P.accent; c.lineWidth = 5; c.stroke();
    c.beginPath(); c.moveTo(x + 14, y + 14); c.lineTo(x + w - 14, y + 14); c.lineTo(x + w - 14, y + hh - 28); c.lineTo(x + w / 2, y + hh - 84); c.lineTo(x + 14, y + hh - 28); c.closePath(); c.strokeStyle = h.rgba(P.accent, 0.5); c.lineWidth = 1.5; c.stroke();
    T(D, m.label, x + w / 2, y + 52, h.LABEL(18), P.accent);
    c.strokeStyle = P.accent; c.lineWidth = 3; c.beginPath(); c.arc(x + w / 2, y + 160, 84, 0, 7); c.stroke(); c.strokeStyle = h.rgba(P.accent, 0.4); c.lineWidth = 1.5; c.beginPath(); c.arc(x + w / 2, y + 160, 94, 0, 7); c.stroke();
    h.coin(c, x + w / 2, y + 160, 68, k);
    TF(D, n(D.s[k]), x + w / 2, y + 320, h.TITLE, w - 50, 72, 30, P.ink);
    h.diamond(c, x + w / 2, y + 350, 10, P.accent);
    c.fillStyle = P.accent; c.fillRect(x + w / 2 - 2, y + hh - 70, 4, 26); c.beginPath(); c.arc(x + w / 2, y + hh - 40, 12, 0, 7); c.fill();
  });
  c.fillStyle = P.accent; c.fillRect(0, 760, W, 6);
  T(D, 'ROYAL WEALTH', 500, 806, h.LABEL(15), P.muted); T(D, D.fmt, 500, 848, h.TITLE(38), P.accent);
  c.fillStyle = 'rgba(255,255,255,0.1)'; c.fillRect(250, 864, 500, 5); c.fillStyle = P.accent; c.fillRect(250, 864, 500 * D.pct, 5);
  return out(D);
}

const BY_ID = { 1: stonekeep, 2: arcanum, 3: ledger, 4: woodmere, 5: noir, 6: forge, 8: neon, 9: monolith, 10: crimson };
function render(P, o) {
  const id = Object.keys(require('./coinCard').PALETTES).find((k) => require('./coinCard').PALETTES[k] === P);
  const fn = BY_ID[id];
  return fn ? fn(P, o) : null;
}
module.exports = { render, BY_ID };
