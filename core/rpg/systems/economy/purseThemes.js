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

// ---------- 2 Golden Arcanum: vertical stack, gold throne above two lesser bands ----------
function arcanum(P, o) {
  const D = mk(P, o, 900, 1100); const { c, W, Ht: Hh, h } = D;
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#2a2050'); g.addColorStop(1, '#120d28'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  c.strokeStyle = 'rgba(212,175,55,0.07)'; c.lineWidth = 1; for (let i = -Hh; i < W; i += 40) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + Hh, Hh); c.stroke(); c.beginPath(); c.moveTo(i + Hh, 0); c.lineTo(i, Hh); c.stroke(); }
  c.strokeStyle = P.edge; c.lineWidth = 4; c.strokeRect(26, 26, W - 52, Hh - 52); c.lineWidth = 1.5; c.strokeRect(40, 40, W - 80, Hh - 80);
  [[26, 26], [874, 26], [26, 1074], [874, 1074]].forEach(([x, y]) => h.diamond(c, x, y, 18, P.edge));
  T(D, 'COIN PURSE', 450, 96, h.LABEL(17), P.muted); TF(D, D.name, 450, 154, h.TITLE, 640, 62, 28, P.ink); h.diamond(c, 450, 182, 10, P.accent);
  [['gold', 214, 290, 112], ['silver', 524, 190, 74], ['bronze', 734, 190, 74]].forEach(([k, y, hh, r], i) => { const x = 70, w = 760, m = h.METAL[k];
    h.rr(c, x, y, w, hh, 26); const pg = c.createLinearGradient(x, 0, x + w, 0); pg.addColorStop(0, i ? 'rgba(20,14,44,0.9)' : 'rgba(60,44,100,0.85)'); pg.addColorStop(1, 'rgba(14,10,34,0.9)'); c.fillStyle = pg; c.fill(); c.strokeStyle = P.edge; c.lineWidth = i ? 2 : 3.5; c.stroke();
    const cx = x + 40 + r + 10, cy = y + hh / 2; c.strokeStyle = h.rgba(P.edge, 0.7); c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, r + 16, 0, 7); c.stroke();
    if (!i) for (let t = 0; t < 48; t++) { const a = t / 48 * Math.PI * 2; c.beginPath(); c.moveTo(cx + Math.cos(a) * (r + 16), cy + Math.sin(a) * (r + 16)); c.lineTo(cx + Math.cos(a) * (r + 26), cy + Math.sin(a) * (r + 26)); c.stroke(); }
    h.coin(c, cx, cy, r, k); const tx = cx + r + 56;
    T(D, m.label, tx, cy - (i ? 22 : 40), h.LABEL(i ? 16 : 19), P.muted, 'left'); TF(D, n(D.s[k]), tx, cy + (i ? 40 : 52), h.TITLE, 400, i ? 84 : 128, 40, i ? P.ink : P.accent, 'left');
    T(D, k === 'gold' ? '10,000 bronze each' : k === 'silver' ? '100 bronze each' : '1 bronze each', x + w - 30, y + hh - 24, h.BODY(18), P.muted, 'right'); });
  h.rr(c, 70, 962, 760, 62, 31); c.fillStyle = 'rgba(0,0,0,0.4)'; c.fill(); c.strokeStyle = P.edge; c.lineWidth = 2; c.stroke(); T(D, D.fmt, 450, 1005, h.TITLE(32), P.accent);
  c.fillStyle = 'rgba(255,255,255,0.1)'; c.fillRect(250, 1040, 400, 4); c.fillStyle = h.METAL.gold.mid; c.fillRect(250, 1040, 400 * D.pct, 4);
  return out(D);
}

// ---------- 3 Retro Court: three playing cards on felt ----------
function ledger(P, o) {
  const D = mk(P, o, 1000, 840); const { c, W, Ht: Hh, h } = D; const R = rnd(33);
  const g = c.createRadialGradient(500, 420, 100, 500, 420, 720); g.addColorStop(0, '#3f6a4c'); g.addColorStop(1, '#22402d'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  for (let i = 0; i < 1400; i++) { c.fillStyle = `rgba(255,255,255,${R() * 0.035})`; c.fillRect(R() * W, R() * Hh, 2, 2); }
  h.rr(c, 250, 36, 500, 84, 10); c.fillStyle = '#f2e6c6'; c.fill(); c.strokeStyle = '#7a2c3a'; c.lineWidth = 4; c.stroke(); T(D, 'THE HOUSE HAND OF', 500, 66, h.LABEL(13), '#7a2c3a'); TF(D, D.name, 500, 106, h.TITLE, 440, 42, 22, '#3a2c20');
  KINDS.forEach((k, i) => { const cx = 190 + i * 310 + 0, cy = 430, w = 270, hh = 450; const m = h.METAL[k]; const rot = (i - 1) * 0.06;
    c.save(); c.translate(cx + 0, cy); c.rotate(rot); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 24; c.shadowOffsetY = 10;
    h.rr(c, -w / 2, -hh / 2, w, hh, 18); c.fillStyle = '#f6ecd2'; c.fill(); c.shadowColor = 'transparent';
    c.lineWidth = 4; c.strokeStyle = '#7a2c3a'; c.stroke(); h.rr(c, -w / 2 + 12, -hh / 2 + 12, w - 24, hh - 24, 10); c.lineWidth = 1.5; c.stroke();
    const ix = -w / 2 + 40, iy = -hh / 2 + 62; T(D, m.label.charAt(0), ix, iy, h.TITLE(44), '#7a2c3a'); h.diamond(c, ix, iy + 24, 14, '#7a2c3a');
    c.save(); c.rotate(Math.PI); T(D, m.label.charAt(0), ix, iy, h.TITLE(44), '#7a2c3a'); h.diamond(c, ix, iy + 24, 14, '#7a2c3a'); c.restore();
    c.strokeStyle = 'rgba(122,44,58,0.35)'; c.lineWidth = 2; c.beginPath(); c.arc(0, -30, 88, 0, 7); c.stroke();
    h.coin(c, 0, -30, 72, k); TF(D, n(D.s[k]), 0, 130, h.TITLE, w - 100, 80, 34, '#3a2c20'); T(D, m.label, 0, 162, h.LABEL(15), '#705840');
    c.restore(); });
  h.rr(c, 200, 740, 600, 70, 35); c.fillStyle = '#f2e6c6'; c.fill(); c.strokeStyle = '#7a2c3a'; c.lineWidth = 3; c.stroke(); T(D, D.fmt, 500, 788, h.TITLE(36), '#7a2c3a');
  return out(D);
}

// ---------- 4 Woodmere: vertical stack of stitched leather straps ----------
function woodmere(P, o) {
  const D = mk(P, o, 900, 960); const { c, W, Ht: Hh, h } = D; const R = rnd(44);
  const g = c.createLinearGradient(0, 0, W, Hh); g.addColorStop(0, '#6a4426'); g.addColorStop(1, '#3e2814'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  for (let i = 0; i < 2500; i++) { c.fillStyle = `rgba(0,0,0,${R() * 0.07})`; c.beginPath(); c.arc(R() * W, R() * Hh, R() * 2 + 0.5, 0, 7); c.fill(); }
  c.setLineDash([12, 8]); c.strokeStyle = '#e9b86a'; c.lineWidth = 3; h.rr(c, 24, 24, W - 48, Hh - 48, 24); c.stroke(); c.setLineDash([]);
  h.rr(c, 250, 50, 400, 84, 10); const bg = c.createLinearGradient(0, 50, 0, 134); bg.addColorStop(0, '#f0cf84'); bg.addColorStop(1, '#b98a3a'); c.fillStyle = bg; c.fill(); c.strokeStyle = '#5a3a14'; c.lineWidth = 3; c.stroke();
  [[268, 68], [632, 68], [268, 116], [632, 116]].forEach(([x, y]) => { c.fillStyle = '#5a3a14'; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); });
  TF(D, D.name, 450, 106, h.TITLE, 340, 40, 20, '#3c2410');
  KINDS.forEach((k, i) => { const x = 60, y = 170 + i * 220, w = 780, hh = 190; const m = h.METAL[k];
    h.rr(c, x, y, w, hh, 18); const pg = c.createLinearGradient(0, y, 0, y + hh); pg.addColorStop(0, '#4c3018'); pg.addColorStop(1, '#2e1c0c'); c.fillStyle = pg; c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 14; c.fill(); c.shadowColor = 'transparent';
    c.setLineDash([9, 7]); c.strokeStyle = '#e9b86a'; c.lineWidth = 2.5; h.rr(c, x + 12, y + 12, w - 24, hh - 24, 12); c.stroke(); c.setLineDash([]);
    h.rr(c, x + 44, y + 52, 150, 86, 8); const tg = c.createLinearGradient(0, y + 52, 0, y + 138); tg.addColorStop(0, m.lt); tg.addColorStop(1, m.dk); c.fillStyle = tg; c.fill(); c.strokeStyle = m.edge; c.lineWidth = 2; c.stroke(); T(D, m.label, x + 119, y + 105, h.LABEL(20), m.edge);
    h.coinHeap(c, x + 330, y + 90, 64, k, D.s[k]);
    c.save(); c.shadowColor = '#000'; c.shadowOffsetY = 3; c.shadowBlur = 2; TF(D, n(D.s[k]), x + w - 50, y + 124, h.TITLE, 330, 100, 40, '#f4d694', 'right'); c.restore();
    [[x + 26, y + 26], [x + w - 26, y + 26], [x + 26, y + hh - 26], [x + w - 26, y + hh - 26]].forEach(([rx, ry]) => { const rg = c.createRadialGradient(rx - 2, ry - 2, 1, rx, ry, 8); rg.addColorStop(0, '#fff2c0'); rg.addColorStop(1, '#a8741c'); c.fillStyle = rg; c.beginPath(); c.arc(rx, ry, 7, 0, 7); c.fill(); });
  });
  h.rr(c, 100, 836, 700, 84, 12); c.fillStyle = '#2e1c0c'; c.fill(); c.setLineDash([9, 7]); c.strokeStyle = '#e9b86a'; c.lineWidth = 2; c.stroke(); c.setLineDash([]);
  T(D, D.fmt, 130, 892, h.TITLE(38), '#f4d694', 'left'); h.rr(c, 570, 868, 200, 20, 10); c.fillStyle = 'rgba(255,255,255,0.12)'; c.fill(); if (D.pct > 0) { h.rr(c, 570, 868, Math.max(20, 200 * D.pct), 20, 10); c.fillStyle = '#e9b86a'; c.fill(); }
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

// ---------- 6 Soul Forge: vertical stack of glass bays ----------
function forge(P, o) {
  const D = mk(P, o, 900, 960); const { c, W, Ht: Hh, h } = D;
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#15152c'); g.addColorStop(1, '#2a1c3c'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  const eg = c.createRadialGradient(450, Hh + 60, 10, 450, Hh + 60, 560); eg.addColorStop(0, 'rgba(255,120,50,0.32)'); eg.addColorStop(1, 'rgba(255,120,50,0)'); c.fillStyle = eg; c.fillRect(0, 0, W, Hh);
  T(D, D.name.toUpperCase(), 60, 90, h.TITLE(44), P.ink, 'left'); T(D, 'SOUL FORGE  /  COIN PURSE', 840, 86, h.LABEL(14), P.accent2, 'right');
  c.strokeStyle = h.rgba(P.accent2, 0.5); c.lineWidth = 1.5; c.beginPath(); c.moveTo(60, 116); c.lineTo(840, 116); c.stroke();
  KINDS.forEach((k, i) => { const x = 60, y = 150 + i * 210, w = 780, hh = 184, m = h.METAL[k];
    c.beginPath(); c.moveTo(x + 24, y); c.lineTo(x + w, y); c.lineTo(x + w, y + hh - 24); c.lineTo(x + w - 24, y + hh); c.lineTo(x, y + hh); c.lineTo(x, y + 24); c.closePath(); c.fillStyle = 'rgba(30,30,60,0.75)'; c.fill(); glow(c, P.accent2, 12, () => { c.strokeStyle = h.rgba(P.accent2, 0.85); c.lineWidth = 2; c.stroke(); });
    glow(c, m.lt, 34, () => { c.fillStyle = 'rgba(255,255,255,0.02)'; c.beginPath(); c.arc(x + 110, y + hh / 2, 62, 0, 7); c.fill(); });
    c.strokeStyle = h.rgba(P.accent2, 0.55); c.lineWidth = 2; c.beginPath(); c.arc(x + 110, y + hh / 2, 84, -2.4, 0.6); c.stroke(); h.coin(c, x + 110, y + hh / 2 - 4, 62, k);
    T(D, m.label, x + 230, y + 74, h.LABEL(18), P.accent2, 'left'); T(D, k === 'gold' ? 'SOULS FORGED' : k === 'silver' ? 'SOULS TEMPERED' : 'SOULS SMELTED', x + 230, y + 108, h.BODY(20), P.muted, 'left');
    glow(c, P.accent2, 10, () => TF(D, n(D.s[k]), x + w - 40, y + 118, h.TITLE, 330, 96, 40, P.ink, 'right'));
  });
  c.strokeStyle = h.rgba(P.accent2, 0.5); c.beginPath(); c.moveTo(60, 790); c.lineTo(840, 790); c.stroke();
  T(D, 'TOTAL', 60, 836, h.LABEL(13), P.muted, 'left'); T(D, D.fmt, 60, 884, h.TITLE(36), P.accent, 'left');
  h.rr(c, 440, 846, 400, 14, 7); c.fillStyle = 'rgba(255,255,255,0.1)'; c.fill(); if (D.pct > 0) { h.rr(c, 440, 846, Math.max(14, 400 * D.pct), 14, 7); const hg = c.createLinearGradient(440, 0, 840, 0); hg.addColorStop(0, '#ff5a1f'); hg.addColorStop(1, '#ffd070'); c.fillStyle = hg; c.fill(); }
  T(D, `${Math.floor(D.pct * 100)}% to next gold`, 840, 890, h.BODY(18), P.muted, 'right');
  return out(D);
}

// ---------- 8 Neon Arcade: three neon tokens ----------
function neon(P, o) {
  const D = mk(P, o, 1000, 700); const { c, W, Ht: Hh, h } = D;
  const g = c.createRadialGradient(500, 350, 50, 500, 350, 700); g.addColorStop(0, '#141842'); g.addColorStop(1, '#06071a'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  glow(c, P.accent, 26, () => T(D, 'COIN PURSE', 500, 96, h.TITLE(58), P.accent)); TF(D, D.name.toUpperCase(), 500, 140, h.LABEL, 600, 22, 14, P.edge);
  const cols = [P.accent, P.edge, '#ffd040'];
  KINDS.forEach((k, i) => { const cx = 170 + i * 330, cy = 330, col = cols[i];
    glow(c, col, 30, () => { c.strokeStyle = col; c.lineWidth = 6; c.beginPath(); c.arc(cx, cy, 120, 0, 7); c.stroke(); });
    c.strokeStyle = h.rgba(col, 0.35); c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, 134, 0, 7); c.stroke();
    h.coin(c, cx, cy, 82, k); T(D, h.METAL[k].label, cx, 214 - 38, h.LABEL(16), col);
    glow(c, col, 20, () => TF(D, n(D.s[k]), cx, 520, (px) => `900 ${px}px "Cinzel Deco", "Cinzel", serif`, 260, 80, 34, col)); });
  h.rr(c, 200, 584, 600, 70, 35); c.fillStyle = 'rgba(10,12,30,0.9)'; c.fill(); glow(c, P.accent, 14, () => { c.strokeStyle = P.accent; c.lineWidth = 2.5; c.stroke(); });
  T(D, D.fmt, 500, 632, h.TITLE(34), P.ink);
  for (let i = 0; i < 24; i++) { const on = i < Math.round(D.pct * 24); c.fillStyle = on ? '#ffd040' : 'rgba(255,255,255,0.12)'; c.fillRect(280 + i * 18, 668, 14, 8); }
  return out(D);
}

// ---------- 9 Rune Monolith: three rune-dial gauges ----------
function monolith(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D;
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#1b201d'); g.addColorStop(1, '#2e3530'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  c.strokeStyle = 'rgba(232,140,64,0.07)'; c.lineWidth = 2; for (let r = 80; r < 900; r += 70) { c.beginPath(); c.arc(500, 380, r, 0, 7); c.stroke(); }
  T(D, 'RUNE DIALS', 500, 76, h.LABEL(17), P.accent); TF(D, D.name, 500, 132, h.TITLE, 700, 58, 26, P.ink);
  const eco = D.economy;
  KINDS.forEach((k, i) => { const cx = 170 + i * 330, cy = 340, r = 128; const m = h.METAL[k];
    const frac = k === 'gold' ? 1 : Math.min(1, D.s[k] / (k === 'silver' ? eco.COIN_GOLD / eco.COIN_SILVER : eco.COIN_SILVER));
    c.lineWidth = 18; c.strokeStyle = 'rgba(0,0,0,0.4)'; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke();
    if (frac > 0) glow(c, P.accent, 16, () => { c.strokeStyle = P.accent; c.lineCap = 'round'; c.beginPath(); c.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(frac, 0.9995)); c.stroke(); c.lineCap = 'butt'; });
    c.lineWidth = 2; c.strokeStyle = h.rgba(P.accent2, 0.5); for (let t = 0; t < 60; t++) { const a = t / 60 * Math.PI * 2; c.beginPath(); c.moveTo(cx + Math.cos(a) * (r + 18), cy + Math.sin(a) * (r + 18)); c.lineTo(cx + Math.cos(a) * (r + (t % 5 ? 24 : 32)), cy + Math.sin(a) * (r + (t % 5 ? 24 : 32))); c.stroke(); }
    h.coin(c, cx, cy, 78, k); T(D, m.label, cx, cy - r - 52, h.LABEL(16), P.accent2);
    glow(c, P.accent, 12, () => TF(D, n(D.s[k]), cx, 560, h.TITLE, 270, 84, 34, P.accent2));
    T(D, k === 'gold' ? 'MAX TIER' : `${Math.floor(frac * 100)}% to ${k === 'silver' ? 'gold' : 'silver'}`, cx, 592, h.BODY(19), P.muted); });
  c.fillStyle = '#161a18'; c.fillRect(0, 650, W, 110); c.strokeStyle = h.rgba(P.accent, 0.7); c.lineWidth = 2; c.beginPath(); c.moveTo(0, 650); c.lineTo(W, 650); c.stroke();
  T(D, 'TOTAL HOARD', 70, 694, h.LABEL(14), P.muted, 'left'); T(D, D.fmt, 70, 738, h.TITLE(36), P.accent, 'left');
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
