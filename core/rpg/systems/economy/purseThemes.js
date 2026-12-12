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

// ---------- 2 Golden Arcanum: summoning circle, trinity of coins ----------
function arcanum(P, o) {
  const D = mk(P, o, 1000, 880); const { c, W, Ht: Hh, h } = D; const R = rnd(22);
  const g = c.createRadialGradient(500, 430, 50, 500, 430, 700); g.addColorStop(0, '#2c2252'); g.addColorStop(1, '#0d0a20'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  for (let i = 0; i < 140; i++) { c.fillStyle = `rgba(240,230,190,${0.15 + R() * 0.6})`; c.beginPath(); c.arc(R() * W, R() * Hh, R() * 1.8 + 0.3, 0, 7); c.fill(); }
  const cx = 500, cy = 430;
  c.strokeStyle = P.edge; [330, 318, 250].forEach((r, i) => { c.lineWidth = i === 1 ? 1 : 3; c.globalAlpha = i === 2 ? 0.5 : 0.9; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke(); }); c.globalAlpha = 1;
  for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, l = i % 6 === 0 ? 22 : 9; c.lineWidth = i % 6 === 0 ? 3 : 1.5; c.beginPath(); c.moveTo(cx + Math.cos(a) * 330, cy + Math.sin(a) * 330); c.lineTo(cx + Math.cos(a) * (330 - l), cy + Math.sin(a) * (330 - l)); c.stroke(); }
  const pts = [[cx, cy - 135], [cx - 205, cy + 130], [cx + 205, cy + 130]];
  c.strokeStyle = h.rgba(P.edge, 0.55); c.lineWidth = 2; c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](p[0], p[1])); c.closePath(); c.stroke();
  c.beginPath(); pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](p[0] + (i ? 0 : 0), p[1] + 0)); c.stroke();
  pts.forEach((p, i) => { const k = KINDS[i]; const r = i === 0 ? 92 : 66;
    glow(c, h.rgba(h.METAL[k].lt, 0.8), 40, () => { c.fillStyle = 'rgba(0,0,0,0.01)'; c.beginPath(); c.arc(p[0], p[1], r, 0, 7); c.fill(); });
    h.coin(c, p[0], p[1], r, k);
    TF(D, n(D.s[k]), p[0], p[1] + r + 62, h.TITLE, 200, i === 0 ? 70 : 54, 28, P.ink);
    T(D, h.METAL[k].label, p[0], p[1] + r + 92, h.LABEL(15), P.muted);
  });
  T(D, 'THE COIN PURSE OF', cx, 70, h.LABEL(17), P.muted); TF(D, D.name, cx, 125, h.TITLE, 700, 62, 28, P.ink);
  h.diamond(c, cx, 150, 10, P.accent);
  h.rr(c, 190, 772, 620, 68, 34); c.fillStyle = 'rgba(0,0,0,0.4)'; c.fill(); c.strokeStyle = P.edge; c.lineWidth = 2; c.stroke();
  T(D, D.fmt, cx, 818, h.TITLE(36), P.accent);
  c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(230, 856, 540, 6); c.fillStyle = h.METAL.gold.mid; c.fillRect(230, 856, 540 * D.pct, 6);
  return out(D);
}

// ---------- 3 Retro Court: accountant's ledger ----------
function ledger(P, o) {
  const D = mk(P, o, 1000, 780); const { c, W, Ht: Hh, h } = D;
  c.fillStyle = '#c8b68c'; c.fillRect(0, 0, W, Hh);
  h.rr(c, 40, 30, 920, 720, 6); const pg = c.createLinearGradient(0, 30, 0, 750); pg.addColorStop(0, '#f6ecd0'); pg.addColorStop(1, '#eadcb8'); c.fillStyle = pg; c.fill(); c.strokeStyle = '#7a2c3a'; c.lineWidth = 3; c.stroke();
  c.strokeStyle = 'rgba(70,110,80,0.28)'; c.lineWidth = 1; for (let y = 200; y < 740; y += 34) { c.beginPath(); c.moveTo(60, y); c.lineTo(940, y); c.stroke(); }
  c.strokeStyle = 'rgba(122,44,58,0.7)'; c.lineWidth = 2; c.beginPath(); c.moveTo(190, 40); c.lineTo(190, 740); c.moveTo(194, 40); c.lineTo(194, 740); c.stroke();
  T(D, 'THE ROYAL COUNTING-HOUSE', 500, 82, h.LABEL(17), P.accent); TF(D, `Ledger of ${D.name}`, 500, 140, h.TITLE, 800, 50, 24, P.ink);
  c.strokeStyle = P.accent; c.lineWidth = 4; c.beginPath(); c.moveTo(80, 164); c.lineTo(920, 164); c.stroke(); c.lineWidth = 1.5; c.beginPath(); c.moveTo(80, 172); c.lineTo(920, 172); c.stroke();
  T(D, 'DENOMINATION', 215, 205, h.LABEL(14), P.muted, 'left'); T(D, 'PIECES', 905, 205, h.LABEL(14), P.muted, 'right');
  KINDS.forEach((k, i) => { const y = 235 + i * 112; const m = h.METAL[k];
    h.coin(c, 118, y + 42, 42, k);
    T(D, `${m.label.charAt(0)}${m.label.slice(1).toLowerCase()} crowns`, 215, y + 36, h.TITLE(32), P.ink, 'left');
    T(D, k === 'gold' ? 'valued at 10,000 bronze' : k === 'silver' ? 'valued at 100 bronze' : 'valued at 1 bronze', 215, y + 70, h.BODY(21), P.muted, 'left');
    c.fillStyle = P.muted; for (let x = 520; x < 690; x += 9) c.fillRect(x, y + 70, 3, 3);
    TF(D, n(D.s[k]), 905, y + 66, h.TITLE, 200, 60, 30, i === 0 ? P.accent : P.ink, 'right');
  });
  c.strokeStyle = P.ink; c.lineWidth = 2; c.beginPath(); c.moveTo(650, 574); c.lineTo(920, 574); c.stroke();
  T(D, 'BALANCE', 215, 624, h.LABEL(19), P.muted, 'left'); T(D, D.fmt, 905, 628, h.TITLE(44), P.accent, 'right');
  c.lineWidth = 2; c.beginPath(); c.moveTo(430, 646); c.lineTo(920, 646); c.stroke(); c.lineWidth = 1; c.beginPath(); c.moveTo(430, 652); c.lineTo(920, 652); c.stroke();
  T(D, `${n(D.total)} bronze in all`, 905, 686, h.BODY(21), P.muted, 'right');
  h.rr(c, 215, 676, 380, 18, 9); c.fillStyle = 'rgba(0,0,0,0.12)'; c.fill(); if (D.pct > 0) { h.rr(c, 215, 676, Math.max(18, 380 * D.pct), 18, 9); c.fillStyle = h.METAL.gold.mid; c.fill(); }
  T(D, `${Math.floor(D.pct * 100)}% to next gold`, 215, 718, h.BODY(18), P.muted, 'left');
  c.save(); c.translate(120, 640); c.rotate(-0.25); c.strokeStyle = 'rgba(122,44,58,0.7)'; c.lineWidth = 4; c.beginPath(); c.arc(0, 0, 52, 0, 7); c.stroke(); c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 44, 0, 7); c.stroke(); c.fillStyle = 'rgba(122,44,58,0.75)'; c.font = h.LABEL(15); c.textAlign = 'center'; c.fillText('AUDITED', 0, 6); c.restore();
  return out(D);
}

// ---------- 4 Woodmere: crates on a shelf ----------
function woodmere(P, o) {
  const D = mk(P, o, 1000, 800); const { c, W, Ht: Hh, h } = D; const R = rnd(44);
  for (let y = 0, i = 0; y < Hh; y += 80, i++) { const v = i % 2 ? '#5a3b22' : '#4f331d'; c.fillStyle = v; c.fillRect(0, y, W, 80); c.strokeStyle = 'rgba(0,0,0,0.35)'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke();
    for (let k = 0; k < 9; k++) { c.strokeStyle = `rgba(30,16,6,${0.1 + R() * 0.12})`; c.lineWidth = 1.5; const yy = y + 8 + R() * 64; c.beginPath(); c.moveTo(R() * W, yy); c.lineTo(R() * W, yy + R() * 6 - 3); c.stroke(); } }
  c.strokeStyle = '#2a1a0c'; c.lineWidth = 3; [300, 700].forEach((x) => { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 70); c.stroke(); });
  h.rr(c, 190, 66, 620, 110, 10); c.fillStyle = '#d9b57f'; c.fill(); c.lineWidth = 6; c.strokeStyle = '#2a1a0c'; c.stroke(); T(D, 'YE OLDE COIN PURSE', 500, 104, h.LABEL(16), '#6a4520'); TF(D, D.name, 500, 154, h.TITLE, 560, 50, 24, '#34220f');
  KINDS.forEach((k, i) => { const x = 60 + i * 300, y = 250, w = 280, hh = 330; const m = h.METAL[k];
    c.fillStyle = '#7a5230'; c.fillRect(x, y + 150, w, hh - 150); c.fillStyle = '#9b6a3e'; c.fillRect(x, y + 150, w, 14);
    for (let b = 0; b < 4; b++) { c.strokeStyle = 'rgba(30,16,6,0.4)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y + 190 + b * 38); c.lineTo(x + w, y + 190 + b * 38); c.stroke(); }
    c.fillStyle = '#3c2814'; c.fillRect(x - 6, y + 150, 14, hh - 150); c.fillRect(x + w - 8, y + 150, 14, hh - 150);
    stack(D, x + w / 2, y + 158, k, D.s[k], 78, 12);
    h.rr(c, x + 36, y + 196, w - 72, 100, 8); c.fillStyle = '#e8cd9c'; c.fill(); c.strokeStyle = '#3c2814'; c.lineWidth = 3; c.stroke();
    T(D, m.label, x + w / 2, y + 224, h.LABEL(16), '#74522e'); TF(D, n(D.s[k]), x + w / 2, y + 278, h.TITLE, w - 100, 56, 28, '#34220f');
  });
  c.fillStyle = '#3c2814'; c.fillRect(30, 580, 940, 22); c.fillStyle = '#6e4622'; c.fillRect(30, 580, 940, 8);
  h.rr(c, 170, 640, 660, 120, 14); c.fillStyle = '#e2c08e'; c.fill(); c.strokeStyle = '#3c2814'; c.lineWidth = 5; c.stroke();
  T(D, 'WEALTH IN THE VAULT', 500, 674, h.LABEL(15), '#74522e'); T(D, D.fmt, 500, 722, h.TITLE(42), '#34220f');
  c.fillStyle = 'rgba(60,40,20,0.35)'; c.fillRect(230, 738, 540, 10); c.fillStyle = '#d68a2e'; c.fillRect(230, 738, 540 * D.pct, 10);
  return out(D);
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

// ---------- 6 Soul Forge: glowing crucibles, rising embers ----------
function forge(P, o) {
  const D = mk(P, o, 1000, 860); const { c, W, Ht: Hh, h } = D; const R = rnd(66);
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#12122a'); g.addColorStop(0.6, '#1e1e3c'); g.addColorStop(1, '#4a2018'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  const hg = c.createRadialGradient(500, Hh, 20, 500, Hh, 520); hg.addColorStop(0, 'rgba(255,140,50,0.55)'); hg.addColorStop(1, 'rgba(255,140,50,0)'); c.fillStyle = hg; c.fillRect(0, 0, W, Hh);
  for (let i = 0; i < 90; i++) { const x = R() * W, y = R() * Hh, a = 0.2 + (y / Hh) * 0.7; c.fillStyle = `rgba(${R() < 0.6 ? '255,150,60' : '127,215,208'},${a})`; c.beginPath(); c.arc(x, y, R() * 2.6 + 0.4, 0, 7); c.fill(); }
  T(D, 'SOUL FORGE', 500, 72, h.LABEL(18), P.accent2); TF(D, D.name, 500, 128, h.TITLE, 700, 58, 26, P.ink);
  KINDS.forEach((k, i) => { const x = 60 + i * 300, y = 170, w = 280, hh = 530; const m = h.METAL[k];
    c.beginPath(); c.moveTo(x + 30, y); c.lineTo(x + w - 30, y); c.lineTo(x + w, y + 30); c.lineTo(x + w, y + hh - 30); c.lineTo(x + w - 30, y + hh); c.lineTo(x + 30, y + hh); c.lineTo(x, y + hh - 30); c.lineTo(x, y + 30); c.closePath();
    const pg = c.createLinearGradient(0, y, 0, y + hh); pg.addColorStop(0, 'rgba(32,32,58,0.92)'); pg.addColorStop(1, 'rgba(60,28,30,0.92)'); c.fillStyle = pg; c.fill();
    glow(c, P.accent2, 18, () => { c.strokeStyle = P.accent2; c.lineWidth = 2.5; c.stroke(); });
    c.fillStyle = h.rgba(P.accent2, 0.18); c.fillRect(x + 20, y + 22, w - 40, 36); T(D, m.label, x + w / 2, y + 48, h.LABEL(19), P.accent2);
    const cy = y + 190; glow(c, m.lt, 50, () => { c.fillStyle = 'rgba(255,255,255,0.02)'; c.beginPath(); c.arc(x + w / 2, cy, 78, 0, 7); c.fill(); });
    c.strokeStyle = h.rgba(P.accent2, 0.5); c.lineWidth = 2; c.beginPath(); c.arc(x + w / 2, cy, 108, 0, 7); c.stroke(); c.setLineDash([6, 10]); c.beginPath(); c.arc(x + w / 2, cy, 124, 0, 7); c.stroke(); c.setLineDash([]);
    h.coin(c, x + w / 2, cy, 80, k);
    c.fillStyle = h.rgba(P.accent2, 0.6); c.fillRect(x + w / 2 - 1, cy + 130, 2, 60);
    glow(c, P.accent2, 16, () => TF(D, n(D.s[k]), x + w / 2, y + 400, h.TITLE, w - 50, 78, 34, P.ink));
    T(D, k === 'gold' ? 'SOULS FORGED' : k === 'silver' ? 'SOULS TEMPERED' : 'SOULS SMELTED', x + w / 2, y + 450, h.LABEL(13), P.muted);
  });
  h.rr(c, 60, 730, 880, 90, 14); c.fillStyle = 'rgba(12,10,26,0.75)'; c.fill(); c.strokeStyle = P.edge; c.lineWidth = 2; c.stroke();
  T(D, 'FORGE HEAT', 90, 764, h.LABEL(13), P.muted, 'left'); T(D, D.fmt, 90, 806, h.TITLE(34), P.accent, 'left');
  h.rr(c, 520, 770, 380, 22, 11); c.fillStyle = 'rgba(255,255,255,0.1)'; c.fill();
  if (D.pct > 0) { const bw = Math.max(22, 380 * D.pct); h.rr(c, 520, 770, bw, 22, 11); const hg2 = c.createLinearGradient(520, 0, 900, 0); hg2.addColorStop(0, '#ff5a1f'); hg2.addColorStop(1, '#ffd070'); c.fillStyle = hg2; glow(c, '#ff7a30', 14, () => c.fill()); }
  T(D, `${Math.floor(D.pct * 100)}% to next gold`, 900, 756, h.BODY(18), P.muted, 'right');
  return out(D);
}

// ---------- 8 Neon Arcade: high-score cabinet ----------
function neon(P, o) {
  const D = mk(P, o, 1000, 720); const { c, W, Ht: Hh, h } = D;
  c.fillStyle = '#07081a'; c.fillRect(0, 0, W, Hh);
  c.strokeStyle = 'rgba(64,224,255,0.28)'; c.lineWidth = 1.5; for (let i = -10; i <= 10; i++) { c.beginPath(); c.moveTo(500 + i * 40, 560); c.lineTo(500 + i * 220, Hh); c.stroke(); } for (let y = 570, s = 8; y < Hh; y += s, s += 4) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  const sun = c.createLinearGradient(0, 580, 0, 640); sun.addColorStop(0, '#ff40a0'); sun.addColorStop(1, '#ffb040'); c.fillStyle = sun; c.beginPath(); c.arc(500, 640, 60, Math.PI, 0); c.fill();
  glow(c, P.accent, 30, () => T(D, 'COIN PURSE', 500, 96, h.TITLE(64), P.accent)); glow(c, P.edge, 18, () => TF(D, `PLAYER: ${D.name.toUpperCase()}`, 500, 136, h.LABEL, 700, 22, 14, P.edge));
  ['1ST', '2ND', '3RD'].forEach((rk, i) => { const k = KINDS[i], y = 168 + i * 116, m = h.METAL[k];
    h.rr(c, 60, y, 880, 100, 10); c.fillStyle = 'rgba(16,20,44,0.88)'; c.fill(); glow(c, i === 0 ? P.accent : P.edge, 14, () => { c.strokeStyle = i === 0 ? P.accent : P.edge; c.lineWidth = 2.5; c.stroke(); });
    T(D, rk, 105, y + 62, h.TITLE(34), i === 0 ? P.accent : P.edge, 'center'); h.coin(c, 215, y + 46, 34, k);
    T(D, `${m.label} COINS`, 275, y + 60, h.LABEL(24), P.ink, 'left');
    glow(c, P.edge, 16, () => TF(D, String(D.s[k]).padStart(5, '0'), 910, y + 70, (px) => `900 ${px}px "Cinzel Deco", "Cinzel", serif`, 330, 66, 30, P.edge, 'right'));
  });
  c.fillStyle = 'rgba(0,0,0,0.0)'; T(D, 'TOTAL', 80, 558, h.LABEL(15), P.muted, 'left'); T(D, D.fmt, 80, 596, h.TITLE(34), P.ink, 'left');
  T(D, 'NEXT GOLD', 920, 558, h.LABEL(15), P.muted, 'right');
  for (let i = 0; i < 20; i++) { const on = i < Math.round(D.pct * 20); c.fillStyle = on ? P.accent : 'rgba(255,255,255,0.1)'; if (on) glow(c, P.accent, 10, () => c.fillRect(560 + i * 18, 570, 14, 28)); else c.fillRect(560 + i * 18, 570, 14, 28); }
  for (let y = 0; y < Hh; y += 4) { c.fillStyle = 'rgba(0,0,0,0.16)'; c.fillRect(0, y, W, 2); }
  glow(c, P.accent, 12, () => T(D, 'INSERT COIN', 500, 690, h.LABEL(18), P.accent));
  return out(D);
}

// ---------- 9 Rune Monolith: standing stones of different heights ----------
function monolith(P, o) {
  const D = mk(P, o, 1000, 880); const { c, W, Ht: Hh, h } = D; const R = rnd(99);
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#171b19'); g.addColorStop(1, '#343c36'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(232,140,64,${R() * 0.5})`; c.beginPath(); c.arc(R() * W, R() * Hh * 0.8, R() * 1.8 + 0.4, 0, 7); c.fill(); }
  T(D, 'THE MONOLITH HOARD', 500, 66, h.LABEL(17), P.accent); TF(D, D.name, 500, 120, h.TITLE, 700, 56, 26, P.ink);
  const specs = [['silver', 60, 300, 400], ['gold', 355, 220, 480], ['bronze', 650, 300, 400]];
  specs.forEach(([k, x, top, hh]) => { const w = 290; const m = h.METAL[k]; const y = top + 380 - 380 + 0; const yy = 700 - hh - 0 + 40;
    c.beginPath(); c.moveTo(x + 20, 740); c.lineTo(x, yy + 30); c.lineTo(x + 40, yy); c.lineTo(x + w - 20, yy + 14); c.lineTo(x + w, yy + 44); c.lineTo(x + w - 18, 740); c.closePath();
    const sg = c.createLinearGradient(x, 0, x + w, 0); sg.addColorStop(0, '#4a524c'); sg.addColorStop(0.5, '#5c665e'); sg.addColorStop(1, '#383f3a'); c.fillStyle = sg; c.fill(); c.strokeStyle = '#161a18'; c.lineWidth = 4; c.stroke();
    for (let r = 0; r < 5; r++) for (const rx of [x + 34, x + w - 34]) { glow(c, P.accent, 12, () => { c.strokeStyle = h.rgba(P.accent, 0.8); c.lineWidth = 3; const ry = yy + 150 + r * 34; c.beginPath(); c.moveTo(rx - 6, ry); c.lineTo(rx + 4, ry + 12); c.lineTo(rx - 4, ry + 24); c.stroke(); }); }
    T(D, m.label, x + w / 2, yy + 100, h.LABEL(18), P.accent2);
    glow(c, P.accent, 40, () => { c.fillStyle = 'rgba(232,140,64,0.1)'; c.beginPath(); c.arc(x + w / 2, yy + 220, 80, 0, 7); c.fill(); });
    h.coin(c, x + w / 2, yy + 220, 78, k);
    glow(c, P.accent, 14, () => TF(D, n(D.s[k]), x + w / 2, yy + 370, h.TITLE, w - 70, 74, 30, P.accent2));
  });
  const fg = c.createLinearGradient(0, 690, 0, 780); fg.addColorStop(0, 'rgba(60,70,62,0)'); fg.addColorStop(1, 'rgba(60,70,62,0.95)'); c.fillStyle = fg; c.fillRect(0, 690, W, 100);
  c.fillStyle = '#1b1f1c'; c.fillRect(0, 770, W, 110); c.strokeStyle = h.rgba(P.accent, 0.7); c.lineWidth = 2; c.beginPath(); c.moveTo(0, 770); c.lineTo(W, 770); c.stroke();
  T(D, 'TOTAL HOARD', 70, 808, h.LABEL(14), P.muted, 'left'); T(D, D.fmt, 70, 850, h.TITLE(36), P.accent, 'left');
  c.fillStyle = 'rgba(255,255,255,0.1)'; c.fillRect(560, 810, 370, 8); c.fillStyle = P.accent; c.fillRect(560, 810, 370 * D.pct, 8); T(D, `${Math.floor(D.pct * 100)}% to next gold`, 930, 846, h.BODY(18), P.muted, 'right');
  return out(D);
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
