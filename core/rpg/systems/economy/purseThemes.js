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

// Tall side-view coin tower; height grows with the count (log scale), top coin shows its face ring.
function tower(D, cx, baseY, kind, count, r, maxN) {
  const c = D.c; const m = D.h.METAL[kind];
  const k = count <= 0 ? 0 : Math.max(2, Math.min(maxN, Math.round(1.5 + Math.log2(count + 1) * maxN / 6.8)));
  const th = r * 0.26, ery = r * 0.3;
  c.save(); c.fillStyle = 'rgba(0,0,0,0.38)'; c.beginPath(); c.ellipse(cx + r * 0.1, baseY + th * 0.8, r * 1.15, ery * 1.15, 0, 0, 7); c.fill(); c.restore();
  let y = baseY;
  for (let i = 0; i < k; i++) {
    y = baseY - i * th; const x = cx + ((i * 53) % 5 - 2) * 1.4;
    const g = c.createLinearGradient(x - r, 0, x + r, 0); g.addColorStop(0, m.dk); g.addColorStop(0.28, m.lt); g.addColorStop(0.5, m.hi); g.addColorStop(0.78, m.mid); g.addColorStop(1, m.dk);
    c.fillStyle = g; c.beginPath(); c.moveTo(x - r, y); c.lineTo(x - r, y + th); c.ellipse(x, y + th, r, ery, 0, Math.PI, 0, true); c.lineTo(x + r, y); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 1; for (let j = -r + 6; j < r - 3; j += 7) { const q = Math.sqrt(Math.max(0, 1 - (j / r) * (j / r))); c.beginPath(); c.moveTo(x + j, y + ery * q * 0.9); c.lineTo(x + j, y + th + ery * q * 0.9); c.stroke(); }
    c.fillStyle = m.mid; c.beginPath(); c.ellipse(x, y, r, ery, 0, 0, 7); c.fill(); c.strokeStyle = m.dk; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = m.lt; c.beginPath(); c.ellipse(x, y, r * 0.86, ery * 0.82, 0, 0, 7); c.fill();
  }
  if (k) { c.strokeStyle = m.dk; c.lineWidth = 2; c.beginPath(); c.ellipse(cx, y, r * 0.66, ery * 0.58, 0, 0, 7); c.stroke(); D.h.diamond(c, cx, y, r * 0.2, m.mid); }
  return y;
}
function leaner(D, cx, baseY, kind, r) { D.h.coin(D.c, cx + r * 1.25, baseY - r * 0.42, r * 0.62, kind); }

// ---------- 2 Golden Arcanum: coin towers on a lit marble altar ----------
function arcanum(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D; const R = rnd(22);
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#2c2252'); g.addColorStop(1, '#0e0a22'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(240,230,190,${0.15 + R() * 0.6})`; c.beginPath(); c.arc(R() * W, R() * 420, R() * 1.7 + 0.3, 0, 7); c.fill(); }
  const sh = c.createLinearGradient(0, 0, 0, 520); sh.addColorStop(0, 'rgba(255,220,120,0.0)'); sh.addColorStop(1, 'rgba(255,220,120,0.22)'); c.fillStyle = sh; c.beginPath(); c.moveTo(430, 0); c.lineTo(570, 0); c.lineTo(700, 520); c.lineTo(300, 520); c.closePath(); c.fill();
  c.strokeStyle = P.edge; c.lineWidth = 3; c.strokeRect(24, 24, W - 48, Hh - 48); c.lineWidth = 1; c.strokeRect(36, 36, W - 72, Hh - 72);
  T(D, 'COIN PURSE', 500, 82, h.LABEL(16), P.muted); TF(D, D.name, 500, 136, h.TITLE, 600, 56, 26, P.ink); h.diamond(c, 500, 158, 9, P.accent);
  h.rr(c, 90, 520, 820, 150, 18); const mg = c.createLinearGradient(0, 520, 0, 670); mg.addColorStop(0, '#d9d2ea'); mg.addColorStop(0.2, '#a49cc0'); mg.addColorStop(1, '#4a4468'); c.fillStyle = mg; c.fill(); c.strokeStyle = P.edge; c.lineWidth = 3; c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(106, 524, 788, 6);
  [[260, 'silver', 62, 11], [500, 'gold', 78, 12], [740, 'bronze', 62, 12]].forEach(([x, k, r, mx]) => { const by = k === 'gold' ? 500 : 510;
    if (k === 'gold') glow(c, '#ffd870', 50, () => { c.fillStyle = 'rgba(255,220,120,0.05)'; c.beginPath(); c.arc(x, by - 90, 90, 0, 7); c.fill(); });
    tower(D, x, by, k, D.s[k], r, mx); leaner(D, x, by, k, r);
    T(D, h.METAL[k].label, x, 568, h.LABEL(14), '#3a3458'); TF(D, n(D.s[k]), x, 640, h.TITLE, 200, 64, 28, '#262040'); });
  h.rr(c, 250, 690, 500, 44, 22); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fill(); c.strokeStyle = P.edge; c.lineWidth = 2; c.stroke(); T(D, D.fmt, 500, 722, h.TITLE(26), P.accent);
  return out(D);
}

// ---------- 3 Retro Court: casino felt, coin towers, a playing card under each ----------
function ledger(P, o) {
  const D = mk(P, o, 1000, 780); const { c, W, Ht: Hh, h } = D; const R = rnd(33);
  c.fillStyle = '#5a2430'; c.fillRect(0, 0, W, Hh); h.rr(c, 22, 22, W - 44, Hh - 44, 40); c.fillStyle = '#f0e4c4'; c.fill(); h.rr(c, 40, 40, W - 80, Hh - 80, 30); const fg = c.createRadialGradient(500, 400, 80, 500, 400, 640); fg.addColorStop(0, '#3f6a4c'); fg.addColorStop(1, '#1f3b2a'); c.fillStyle = fg; c.fill();
  for (let i = 0; i < 1500; i++) { c.fillStyle = `rgba(255,255,255,${R() * 0.035})`; c.fillRect(60 + R() * 880, 60 + R() * 660, 2, 2); }
  h.rr(c, 70, 64, 400, 62, 31); c.fillStyle = '#f2e6c6'; c.fill(); c.strokeStyle = '#7a2c3a'; c.lineWidth = 3; c.stroke(); TF(D, D.name, 270, 108, h.TITLE, 330, 34, 18, '#3a2c20');
  h.rr(c, 530, 64, 400, 62, 31); c.fillStyle = '#f2e6c6'; c.fill(); c.stroke(); TF(D, D.fmt, 730, 107, h.TITLE, 340, 30, 16, '#7a2c3a');
  [[200, 'gold'], [500, 'silver'], [800, 'bronze']].forEach(([x, k], i) => { const by = 470, r = 66; const m = h.METAL[k];
    c.strokeStyle = 'rgba(240,228,196,0.55)'; c.lineWidth = 3; c.setLineDash([10, 8]); c.beginPath(); c.ellipse(x, by + 6, 104, 34, 0, 0, 7); c.stroke(); c.setLineDash([]);
    tower(D, x, by, k, D.s[k], r, 12); leaner(D, x, by, k, r);
    c.save(); c.translate(x, 600); c.rotate((i - 1) * 0.07); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 14; c.shadowOffsetY = 6; h.rr(c, -78, -62, 156, 124, 12); c.fillStyle = '#f6ecd2'; c.fill(); c.shadowColor = 'transparent'; c.strokeStyle = '#7a2c3a'; c.lineWidth = 3; c.stroke();
    T(D, m.label.charAt(0), -52, -22, h.TITLE(30), '#7a2c3a'); h.diamond(c, -52, -2, 10, '#7a2c3a'); TF(D, n(D.s[k]), 12, 22, h.TITLE, 100, 58, 26, '#3a2c20'); c.restore(); });
  return out(D);
}

// ---------- 4 Woodmere: tavern counter by lantern light ----------
function woodmere(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D; const R = rnd(44);
  for (let y = 0, i = 0; y < Hh; y += 76, i++) { c.fillStyle = i % 2 ? '#4a301a' : '#3f2814'; c.fillRect(0, y, W, 76); c.strokeStyle = 'rgba(0,0,0,0.4)'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); for (let k = 0; k < 7; k++) { c.strokeStyle = `rgba(20,10,4,${0.12 + R() * 0.1})`; c.lineWidth = 1.5; const yy = y + 6 + R() * 62; c.beginPath(); c.moveTo(R() * W, yy); c.lineTo(R() * W, yy + 3); c.stroke(); } }
  const lg = c.createRadialGradient(500, 120, 20, 500, 280, 560); lg.addColorStop(0, 'rgba(255,190,90,0.55)'); lg.addColorStop(1, 'rgba(255,190,90,0)'); c.fillStyle = lg; c.fillRect(0, 0, W, Hh);
  c.strokeStyle = '#1e1208'; c.lineWidth = 4; [380, 620].forEach((x) => { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 52); c.stroke(); });
  h.rr(c, 300, 52, 400, 84, 10); c.fillStyle = '#d9b57f'; c.fill(); c.strokeStyle = '#2a1a0c'; c.lineWidth = 5; c.stroke(); T(D, 'THE COIN PURSE', 500, 82, h.LABEL(13), '#6a4520'); TF(D, D.name, 500, 122, h.TITLE, 340, 40, 20, '#34220f');
  [[220, 'gold'], [500, 'silver'], [780, 'bronze']].forEach(([x, k]) => { tower(D, x, 480, k, D.s[k], 64, 12); leaner(D, x, 480, k, 64); });
  const cg = c.createLinearGradient(0, 480, 0, 700); cg.addColorStop(0, '#a77544'); cg.addColorStop(0.1, '#8a5c32'); cg.addColorStop(1, '#4c3018'); c.fillStyle = cg; c.fillRect(0, 486, W, 274); c.fillStyle = '#c99a62'; c.fillRect(0, 484, W, 10); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(0, 494, W, 6);
  [[220, 'gold'], [500, 'silver'], [780, 'bronze']].forEach(([x, k]) => { h.rr(c, x - 110, 528, 220, 110, 10); c.fillStyle = '#2e1c0c'; c.fill(); c.strokeStyle = '#e9b86a'; c.lineWidth = 2; c.setLineDash([8, 6]); c.stroke(); c.setLineDash([]);
    T(D, h.METAL[k].label, x, 558, h.LABEL(14), '#e9b86a'); c.save(); c.shadowColor = '#000'; c.shadowOffsetY = 2; TF(D, n(D.s[k]), x, 618, h.TITLE, 190, 64, 28, '#f4d694'); c.restore(); });
  T(D, `TAB: ${D.fmt}`, 500, 704, h.TITLE(32), '#f4d694'); c.fillStyle = 'rgba(0,0,0,0.4)'; c.fillRect(330, 722, 340, 8); c.fillStyle = '#e9b86a'; c.fillRect(330, 722, 340 * D.pct, 8);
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

// ---------- 6 Soul Forge: towers on a forge slab, cyan soul-flames above ----------
function forge(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D; const R = rnd(66);
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#10102a'); g.addColorStop(1, '#2c1a34'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  const eg = c.createRadialGradient(500, 700, 10, 500, 700, 560); eg.addColorStop(0, 'rgba(255,120,50,0.45)'); eg.addColorStop(1, 'rgba(255,120,50,0)'); c.fillStyle = eg; c.fillRect(0, 0, W, Hh);
  for (let i = 0; i < 70; i++) { const y = R() * Hh; c.fillStyle = `rgba(255,${130 + R() * 80},60,${0.2 + (y / Hh) * 0.6})`; c.beginPath(); c.arc(R() * W, y, R() * 2.2 + 0.4, 0, 7); c.fill(); }
  T(D, 'SOUL FORGE', 60, 80, h.LABEL(15), P.accent2, 'left'); TF(D, D.name, 60, 130, h.TITLE, 500, 52, 24, P.ink, 'left'); T(D, D.fmt, 940, 120, h.TITLE(32), P.accent, 'right');
  [[210, 'gold'], [500, 'silver'], [790, 'bronze']].forEach(([x, k]) => { const by = 500; const top = tower(D, x, by, k, D.s[k], 64, 12); leaner(D, x, by, k, 64);
    const fy = top - 24; glow(c, P.accent2, 26, () => { c.fillStyle = h.rgba(P.accent2, 0.85); c.beginPath(); c.moveTo(x, fy - 74); c.bezierCurveTo(x + 34, fy - 30, x + 26, fy + 2, x, fy + 2); c.bezierCurveTo(x - 26, fy + 2, x - 34, fy - 30, x, fy - 74); c.fill(); c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.moveTo(x, fy - 40); c.bezierCurveTo(x + 12, fy - 18, x + 8, fy - 2, x, fy - 2); c.bezierCurveTo(x - 8, fy - 2, x - 12, fy - 18, x, fy - 40); c.fill(); }); });
  h.rr(c, 70, 508, 860, 90, 8); const ag = c.createLinearGradient(0, 508, 0, 598); ag.addColorStop(0, '#4a4a66'); ag.addColorStop(0.15, '#2e2e48'); ag.addColorStop(1, '#14142a'); c.fillStyle = ag; c.fill(); c.strokeStyle = '#6a6a90'; c.lineWidth = 2; c.stroke();
  glow(c, '#ff7a30', 18, () => { c.fillStyle = '#ff7a30'; c.fillRect(110, 594, 780, 4); });
  [[210, 'gold'], [500, 'silver'], [790, 'bronze']].forEach(([x, k]) => { T(D, h.METAL[k].label, x, 540, h.LABEL(13), P.accent2); glow(c, P.accent2, 10, () => TF(D, n(D.s[k]), x, 584, h.TITLE, 220, 52, 26, P.ink)); });
  h.rr(c, 70, 650, 860, 14, 7); c.fillStyle = 'rgba(255,255,255,0.1)'; c.fill(); if (D.pct > 0) { h.rr(c, 70, 650, Math.max(14, 860 * D.pct), 14, 7); const hg = c.createLinearGradient(70, 0, 930, 0); hg.addColorStop(0, '#ff5a1f'); hg.addColorStop(1, '#ffd070'); c.fillStyle = hg; c.fill(); }
  T(D, `FORGE HEAT  ${Math.floor(D.pct * 100)}% to next gold`, 70, 698, h.LABEL(13), P.muted, 'left');
  return out(D);
}

// ---------- 8 Neon Arcade: towers on a glossy floor with reflections ----------
function neon(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D;
  c.fillStyle = '#06071a'; c.fillRect(0, 0, W, Hh);
  const fl = c.createLinearGradient(0, 470, 0, Hh); fl.addColorStop(0, '#12163a'); fl.addColorStop(1, '#05061a'); c.fillStyle = fl; c.fillRect(0, 470, W, 290);
  glow(c, P.accent, 26, () => T(D, 'COIN PURSE', 500, 96, h.TITLE(56), P.accent)); TF(D, D.name.toUpperCase(), 500, 138, h.LABEL, 600, 22, 14, P.edge);
  const cols = [P.accent, P.edge, '#ffd040'];
  [[200, 'gold'], [500, 'silver'], [800, 'bronze']].forEach(([x, k], i) => { const col = cols[i], by = 450;
    glow(c, col, 22, () => { c.strokeStyle = col; c.lineWidth = 4; h.rr(c, x - 110, 170, 220, 290, 22); c.stroke(); });
    tower(D, x, by, k, D.s[k], 64, 11); leaner(D, x, by, k, 64);
    c.save(); c.beginPath(); c.rect(0, 470, W, 96); c.clip(); c.translate(0, 2 * 470); c.scale(1, -1); c.globalAlpha = 0.14; tower(D, x, by, k, D.s[k], 64, 11); c.restore();
    glow(c, col, 18, () => { T(D, h.METAL[k].label, x, 596, h.LABEL(14), col); TF(D, n(D.s[k]), x, 658, (px) => `900 ${px}px "Cinzel Deco", "Cinzel", serif`, 210, 62, 28, col); }); });
  c.strokeStyle = h.rgba(P.edge, 0.6); c.lineWidth = 2; c.beginPath(); c.moveTo(60, 470); c.lineTo(940, 470); c.stroke();
  h.rr(c, 280, 690, 440, 48, 24); c.fillStyle = 'rgba(10,12,30,0.9)'; c.fill(); glow(c, P.accent, 12, () => { c.strokeStyle = P.accent; c.lineWidth = 2.5; c.stroke(); }); T(D, D.fmt, 500, 724, h.TITLE(26), P.ink);
  for (let y = 0; y < Hh; y += 4) { c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(0, y, W, 2); }
  return out(D);
}

// ---------- 9 Rune Monolith: towers on stepped rune plinths ----------
function monolith(P, o) {
  const D = mk(P, o, 1000, 760); const { c, W, Ht: Hh, h } = D; const R = rnd(99);
  const g = c.createLinearGradient(0, 0, 0, Hh); g.addColorStop(0, '#161a18'); g.addColorStop(1, '#2e3530'); c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  for (let i = 0; i < 50; i++) { c.fillStyle = `rgba(232,140,64,${R() * 0.45})`; c.beginPath(); c.arc(R() * W, R() * 400, R() * 1.8 + 0.4, 0, 7); c.fill(); }
  T(D, 'RUNE HOARD', 500, 66, h.LABEL(16), P.accent); TF(D, D.name, 500, 116, h.TITLE, 600, 50, 24, P.ink);
  [[210, 'silver', 400], [500, 'gold', 340], [790, 'bronze', 400]].forEach(([x, k, top]) => { const w = 240;
    c.beginPath(); c.moveTo(x - w / 2, 650); c.lineTo(x - w / 2 + 6, top); c.lineTo(x + w / 2 - 6, top); c.lineTo(x + w / 2, 650); c.closePath(); const sg = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0); sg.addColorStop(0, '#454d47'); sg.addColorStop(0.5, '#5d675f'); sg.addColorStop(1, '#363d38'); c.fillStyle = sg; c.fill(); c.strokeStyle = '#141816'; c.lineWidth = 4; c.stroke();
    c.fillStyle = '#6c776e'; c.fillRect(x - w / 2 + 6, top, w - 12, 10);
    for (let r = 0; r < 3; r++) glow(c, P.accent, 12, () => { c.strokeStyle = h.rgba(P.accent, 0.85); c.lineWidth = 3; const rx = x - w / 2 + 28 + r * 6; c.beginPath(); c.moveTo(rx, top + 40 + r * 40); c.lineTo(rx + 12, top + 54 + r * 40); c.lineTo(rx - 2, top + 68 + r * 40); c.stroke(); const rx2 = x + w / 2 - 34 - r * 6; c.beginPath(); c.moveTo(rx2, top + 40 + r * 40); c.lineTo(rx2 - 12, top + 54 + r * 40); c.lineTo(rx2 + 2, top + 68 + r * 40); c.stroke(); });
    T(D, h.METAL[k].label, x, top + 60, h.LABEL(13), P.accent2); glow(c, P.accent, 12, () => TF(D, n(D.s[k]), x, k === 'gold' ? top + 150 : top + 170, h.TITLE, w - 90, 62, 28, P.accent2));
    tower(D, x, top - 6, k, D.s[k], k === 'gold' ? 68 : 62, k === 'gold' ? 9 : 11); leaner(D, x, top - 6, k, 62); });
  c.fillStyle = '#161a18'; c.fillRect(0, 650, W, 110); c.strokeStyle = h.rgba(P.accent, 0.7); c.lineWidth = 2; c.beginPath(); c.moveTo(0, 650); c.lineTo(W, 650); c.stroke();
  T(D, D.fmt, 60, 716, h.TITLE(34), P.accent, 'left'); c.fillStyle = 'rgba(255,255,255,0.1)'; c.fillRect(560, 694, 380, 8); c.fillStyle = P.accent; c.fillRect(560, 694, 380 * D.pct, 8); T(D, `${Math.floor(D.pct * 100)}% to next gold`, 940, 728, h.BODY(17), P.muted, 'right');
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
