'use strict';
const path = require('path');
const fs = require('fs');
const canvasLib = require('canvas');
const { createCanvas } = canvasLib;
const { ensureFonts } = require('../combat/endCardNode');

const FONT_DIR = path.join(__dirname, '..', '..', '..', 'rpgasset', 'fonts');
let extraFonts = false;
function fonts() {
  ensureFonts();
  if (extraFonts) return;
  extraFonts = true;
  for (const [file, family] of [['IMFellEnglish-Regular.ttf', 'Fell Reg'], ['PressStart2P-Regular.ttf', 'Press Start 2P'], ['MedievalSharp.ttf', 'Medieval Sharp'], ['NotoSansRunic-Regular.ttf', 'Noto Runic']]) {
    try { const p = path.join(FONT_DIR, file); if (fs.existsSync(p)) canvasLib.registerFont(p, { family }); } catch (e) { /* cosmetic */ }
  }
}

function H() { return require('./coinCard')._h; }
const KINDS = ['gold', 'silver', 'bronze'];
const n = (v) => v.toLocaleString('en-US');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function rnd(seed) { let t = seed >>> 0; return () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }

function mk(o, W, Ht) {
  fonts();
  const h = H();
  const economy = require('./economy');
  const total = Math.max(0, Math.floor(Number(o.coins) || 0));
  const cv = createCanvas(W, Ht);
  const c = cv.getContext('2d');
  c.textBaseline = 'alphabetic';
  return { cv, c, W, Ht, h, economy, total, s: h.split(total), name: String(o.name || 'Adventurer'), sub: o.sub ? String(o.sub) : '', rank: o.rank ? String(o.rank) : '', fmt: economy.formatCoins(total) };
}
function out(D) { return D.cv.toBuffer('image/jpeg', { quality: 0.93 }); }
function T(D, str, x, y, font, fill, align) { const c = D.c; c.font = font; c.fillStyle = fill; c.textAlign = align || 'center'; c.fillText(str, x, y); }
function TF(D, str, x, y, fontFn, maxW, start, min, fill, align) { const px = D.h.fit(D.c, str, fontFn, maxW, start, min); T(D, str, x, y, fontFn(px), fill, align); return px; }
function glow(c, color, blur, fn) { c.save(); c.shadowColor = color; c.shadowBlur = blur; fn(); c.restore(); }
function rgba(hex, a) { return H().rgba(hex, a); }
function RR(c, x, y, w, h, r) { H().rr(c, x, y, w, h, r); }
function softShadow(c, x, y, rx, ry, a) { c.save(); const g = c.createRadialGradient(x, y, 1, x, y, rx); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)'); c.translate(0, y); c.scale(1, ry / rx); c.translate(0, -y); c.fillStyle = g; c.beginPath(); c.arc(x, y, rx, 0, Math.PI * 2); c.fill(); c.restore(); }
function vignette(c, W, Ht, a) { const g = c.createRadialGradient(W / 2, Ht / 2, Math.min(W, Ht) * 0.35, W / 2, Ht / 2, Math.max(W, Ht) * 0.75); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${a})`); c.fillStyle = g; c.fillRect(0, 0, W, Ht); }
function speckle(c, x, y, w, h, count, seed, rgb, a0, a1) { const R = rnd(seed); for (let i = 0; i < count; i++) { c.fillStyle = `rgba(${rgb},${a0 + R() * (a1 - a0)})`; const s = 0.6 + R() * 1.6; c.fillRect(x + R() * w, y + R() * h, s, s); } }
function glowBlob(c, x, y, r, rgb, a) { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); }
function sparkle(c, x, y, s, color) { c.save(); c.fillStyle = color; c.beginPath(); c.moveTo(x, y - s); c.quadraticCurveTo(x, y, x + s, y); c.quadraticCurveTo(x, y, x, y + s); c.quadraticCurveTo(x, y, x - s, y); c.quadraticCurveTo(x, y, x, y - s); c.fill(); c.restore(); }

// ---------- coin building blocks ----------
function metalGrad(c, m, x0, x1) { const g = c.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, m.dk); g.addColorStop(0.28, m.lt); g.addColorStop(0.5, m.hi); g.addColorStop(0.78, m.mid); g.addColorStop(1, m.dk); return g; }
function stack(D, cx, baseY, kind, count, r, maxN, opts) {
  const c = D.c; const m = D.h.METAL[kind]; const o = opts || {};
  const k = count <= 0 ? 0 : clamp(Math.round(count <= maxN ? count : maxN), 1, maxN);
  const th = r * 0.19;
  for (let i = 0; i < k; i++) {
    const y = baseY - i * th; const off = ((i * 37) % 7 - 3) * (o.wobble == null ? 0.8 : o.wobble);
    c.fillStyle = metalGrad(c, m, cx + off - r, cx + off + r);
    c.beginPath(); c.ellipse(cx + off, y + th * 0.6, r, r * 0.3, 0, 0, Math.PI); c.lineTo(cx + off - r, y); c.fill();
    c.fillRect(cx + off - r, y, r * 2, th * 0.6);
    c.strokeStyle = rgba(m.edge, 0.55); c.lineWidth = 1; c.beginPath(); c.ellipse(cx + off, y + th * 0.6, r, r * 0.3, 0, 0, Math.PI); c.stroke();
    c.fillStyle = m.mid; c.beginPath(); c.ellipse(cx + off, y, r, r * 0.3, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = m.lt; c.beginPath(); c.ellipse(cx + off, y, r * 0.8, r * 0.23, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = rgba(m.edge, 0.4); c.beginPath(); c.ellipse(cx + off, y, r * 0.6, r * 0.17, 0, 0, Math.PI * 2); c.stroke();
  }
  return baseY - k * th;
}
function flatCoin(D, cx, cy, r, kind, rot) { const c = D.c; c.save(); c.translate(cx, cy); c.rotate(rot || 0); D.h.coin(c, 0, 0, r, kind); c.restore(); }
function lyingCoin(D, cx, cy, r, kind) {
  const c = D.c; const m = D.h.METAL[kind];
  softShadow(c, cx, cy + r * 0.22, r * 1.05, r * 0.3, 0.45);
  c.fillStyle = m.dk; c.beginPath(); c.ellipse(cx, cy + r * 0.1, r, r * 0.38, 0, 0, Math.PI * 2); c.fill();
  c.save(); c.beginPath(); c.ellipse(cx, cy, r, r * 0.38, 0, 0, Math.PI * 2); c.clip();
  c.translate(cx, cy); c.scale(1, 0.38); D.h.coin(c, 0, 0, r, kind); c.restore();
}
function dish(D, cx, cy, r, color) { const c = D.c; c.save(); c.setLineDash([6, 6]); c.strokeStyle = color; c.lineWidth = 2; c.beginPath(); c.ellipse(cx, cy, r, r * 0.34, 0, 0, Math.PI * 2); c.stroke(); c.restore(); }

const SACK = { gold: ['#d9b44a', '#8e6d1c', '#f3dc86'], silver: ['#aab2bd', '#5f6773', '#dfe5ec'], bronze: ['#9a6638', '#523018', '#c88a54'] };
function sack(D, cx, baseY, s, kind, spill) {
  const c = D.c; const col = SACK[kind]; const m = D.h.METAL[kind];
  softShadow(c, cx, baseY + 3, s * 0.62, s * 0.14, 0.5);
  if (spill) for (let i = 0; i < 5; i++) { const a = -0.5 + i * 0.26; flatCoin(D, cx + Math.sin(a) * s * 0.5 + (i - 2) * 2, baseY - s * 0.82 + Math.abs(i - 2) * 6, s * 0.13, kind, a); }
  c.beginPath();
  c.moveTo(cx - s * 0.16, baseY - s * 0.78);
  c.bezierCurveTo(cx - s * 0.2, baseY - s * 0.6, cx - s * 0.62, baseY - s * 0.42, cx - s * 0.56, baseY - s * 0.12);
  c.bezierCurveTo(cx - s * 0.54, baseY + s * 0.02, cx - s * 0.3, baseY, cx, baseY);
  c.bezierCurveTo(cx + s * 0.3, baseY, cx + s * 0.54, baseY + s * 0.02, cx + s * 0.56, baseY - s * 0.12);
  c.bezierCurveTo(cx + s * 0.62, baseY - s * 0.42, cx + s * 0.2, baseY - s * 0.6, cx + s * 0.16, baseY - s * 0.78);
  c.closePath();
  const g = c.createRadialGradient(cx - s * 0.2, baseY - s * 0.4, s * 0.05, cx, baseY - s * 0.3, s * 0.7); g.addColorStop(0, col[2]); g.addColorStop(0.5, col[0]); g.addColorStop(1, col[1]);
  c.fillStyle = g; c.fill(); c.strokeStyle = rgba('#000000', 0.45); c.lineWidth = 2; c.stroke();
  c.strokeStyle = rgba('#000000', 0.18); c.lineWidth = 1.5; for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(cx + i * s * 0.09, baseY - s * 0.62); c.quadraticCurveTo(cx + i * s * 0.2, baseY - s * 0.3, cx + i * s * 0.17, baseY - s * 0.03); c.stroke(); }
  c.fillStyle = col[1]; RR(c, cx - s * 0.2, baseY - s * 0.82, s * 0.4, s * 0.1, 4); c.fill();
  c.strokeStyle = m.edge; c.lineWidth = Math.max(2, s * 0.025); c.beginPath(); c.moveTo(cx - s * 0.16, baseY - s * 0.72); c.quadraticCurveTo(cx - s * 0.34, baseY - s * 0.58, cx - s * 0.3, baseY - s * 0.5); c.moveTo(cx + s * 0.16, baseY - s * 0.72); c.quadraticCurveTo(cx + s * 0.34, baseY - s * 0.58, cx + s * 0.3, baseY - s * 0.5); c.stroke();
  c.save(); c.globalAlpha = 0.9; c.translate(cx, baseY - s * 0.3); D.h.coin(c, 0, 0, s * 0.15, kind); c.restore();
}
// how a denomination is shown depends on how much there is
function hoard(D, cx, baseY, kind, count, sc, o) {
  const opt = o || {}; const r = 34 * sc;
  if (count <= 0) { dish(D, cx, baseY - 4 * sc, r * 1.1, opt.dishColor || 'rgba(120,100,70,0.55)'); return; }
  if (count >= 100) { sack(D, cx - r * 0.55, baseY, 104 * sc, kind, true); stack(D, cx + r * 1.25, baseY, kind, 8, r * 0.78, 8); if (!opt.noLean) flatCoin(D, cx + r * 2.15, baseY - r * 0.4, r * 0.62, kind, 0.2); return; }
  if (count >= 15) { stack(D, cx - r * 0.2, baseY, kind, 14, r, 14); stack(D, cx + r * 1.35, baseY, kind, 5, r * 0.8, 5); if (!opt.noLean) flatCoin(D, cx + r * 2.2, baseY - r * 0.5, r * 0.62, kind, 0.2); return; }
  stack(D, cx - r * 0.15, baseY, kind, count, r, 14);
  if (!opt.noLean) flatCoin(D, cx + r * 1.3, baseY - r * 0.52, r * 0.7, kind, 0.18);
}
function sealWax(D, cx, cy, r, glyph, color) {
  const c = D.c; const R = rnd(7);
  softShadow(c, cx + 3, cy + r * 0.9, r * 1.05, r * 0.28, 0.4);
  c.beginPath(); for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 2; const rr = r * (0.94 + 0.08 * Math.sin(i * 3.1) + R() * 0.03); const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.closePath();
  const g = c.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.05); g.addColorStop(0, '#d63a3a'); g.addColorStop(0.55, color || '#a51d22'); g.addColorStop(1, '#6a0e12'); c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(255,180,170,0.55)'; c.lineWidth = 2.5; c.beginPath(); c.arc(cx, cy, r * 0.74, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1.5; c.beginPath(); c.arc(cx, cy, r * 0.68, 0, Math.PI * 2); c.stroke();
  T(D, glyph, cx, cy + r * 0.3, `700 ${Math.round(r * 0.9)}px "Cinzel Deco", serif`, '#f6d9d4');
}
function topKind(D) { return D.s.gold > 0 ? 'gold' : D.s.silver > 0 ? 'silver' : 'bronze'; }
function cmpact(D) { return D.fmt.toUpperCase().replace(/\s+/g, ' '); }

module.exports = { render: null, BY_ID: {} };
const K = { fonts, H, KINDS, n, clamp, rnd, mk, out, T, TF, glow, rgba, RR, softShadow, vignette, speckle, glowBlob, sparkle, metalGrad, stack, flatCoin, lyingCoin, dish, sack, hoard, sealWax, topKind, cmpact, SACK };
module.exports.K = K;

const designs = {};
module.exports.designs = designs;
function render(P, o) {
  const id = Object.keys(require('./coinCard').PALETTES).find((k) => require('./coinCard').PALETTES[k] === P);
  const fn = designs[id];
  return fn ? fn(P, o) : null;
}
module.exports.render = render;
module.exports.BY_ID = designs;
for (const f of ['purseA', 'purseB', 'purseC', 'purseD', 'purseE']) { try { require('./' + f)(module.exports); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; } }
