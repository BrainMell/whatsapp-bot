'use strict';
// Coin purse / transfer / trade cards.
// Themed with the same ten card-style palettes the balance card uses (Go cardstyle/palettes.go),
// so a player's .cardstyle choice carries over to their purse.
const { createCanvas } = require('canvas');
const { ensureFonts } = require('../combat/endCardNode');

const TITLE = (px) => `900 ${px}px "Cinzel Deco", "Cinzel", serif`;
const LABEL = (px) => `700 ${px}px "Cinzel", serif`;
const BODY = (px) => `${px}px "IM Fell Italic", "Cinzel", serif`;

// Palette roles: bg, bg2, panel, edge, ink, muted, accent, accent2, seal, sealTx, light(panel is light)
const PALETTES = {
  1: { name: 'Stonekeep', bg: '#4a4c52', bg2: '#33353b', panel: '#a8aaae', edge: '#232529', ink: '#1a1c20', muted: '#4a4e56', accent: '#2c2e34', accent2: '#ffb340', seal: '#2c2e34', sealTx: '#d4dae4', light: true },
  2: { name: 'Golden Arcanum', bg: '#171232', bg2: '#241c46', panel: '#282146', edge: '#d4af37', ink: '#f0e6be', muted: '#baac84', accent: '#d4af37', accent2: '#8cc8a0', seal: '#78581c', sealTx: '#f4dc8c', light: false },
  3: { name: 'Retro Court', bg: '#deceaa', bg2: '#e8dcbc', panel: '#f0e4c4', edge: '#7a2c3a', ink: '#3a2c20', muted: '#705840', accent: '#7a2c3a', accent2: '#466e50', seal: '#7a2c3a', sealTx: '#f4e2c4', light: true },
  4: { name: 'Woodmere', bg: '#583a22', bg2: '#422a18', panel: '#e2c08e', edge: '#3c2814', ink: '#34220f', muted: '#74522e', accent: '#d68a2e', accent2: '#f0b45e', seal: '#6e4622', sealTx: '#f4d694', light: true },
  5: { name: 'Emblem Noir', bg: '#0e0e10', bg2: '#18181c', panel: '#1e1e22', edge: '#c6a664', ink: '#eeece6', muted: '#9e9a92', accent: '#c6a664', accent2: '#94202c', seal: '#94202c', sealTx: '#f4d68c', light: false },
  6: { name: 'Soul Forge', bg: '#1b1b30', bg2: '#232345', panel: '#20203a', edge: '#c9a961', ink: '#ece4cc', muted: '#a89f8a', accent: '#c9a961', accent2: '#7fd7d0', seal: '#2a2a4a', sealTx: '#7fd7d0', light: false },
  7: { name: 'Royal Decree', bg: '#e6d6b0', bg2: '#dcc99c', panel: '#e9d9b2', edge: '#5a4630', ink: '#2e2216', muted: '#6a5438', accent: '#a51d22', accent2: '#8c7350', seal: '#a51d22', sealTx: '#f6d9d4', light: true },
  8: { name: 'Neon Arcade', bg: '#0a0c1c', bg2: '#121630', panel: '#10142c', edge: '#40e0ff', ink: '#e0f2ff', muted: '#80a8d0', accent: '#ff40a0', accent2: '#40e0ff', seal: '#ff40a0', sealTx: '#fff0fa', light: false },
  9: { name: 'Rune Monolith', bg: '#2c322e', bg2: '#1e2220', panel: '#424a44', edge: '#e88c40', ink: '#e0e6d6', muted: '#9ca698', accent: '#e88c40', accent2: '#ffbe78', seal: '#b44618', sealTx: '#fad696', light: false },
  10: { name: 'Crimson Court', bg: '#420c16', bg2: '#2c0810', panel: '#601622', edge: '#d4a856', ink: '#f4e2ce', muted: '#c69c92', accent: '#d4a856', accent2: '#e8dcc8', seal: '#8c1824', sealTx: '#f4d696', light: false },
};
const FALLBACK_STYLE = 2; // Golden Arcanum reads best for money

function paletteFor(style) {
  const n = parseInt(style, 10);
  if (PALETTES[n]) return PALETTES[n];
  try {
    const d = require('../meta/profileCardRenderer').getDefaultStyle();
    if (PALETTES[d]) return PALETTES[d];
  } catch (e) { /* default below */ }
  return PALETTES[FALLBACK_STYLE];
}

// metals: [highlight, light, mid, dark, edge]
const METAL = {
  gold: { label: 'GOLD', hi: '#fff6c2', lt: '#f2cf5b', mid: '#d9a521', dk: '#8d6212', edge: '#5e3f08', ink: '#6b4708' },
  silver: { label: 'SILVER', hi: '#ffffff', lt: '#dfe4ea', mid: '#b4bcc6', dk: '#6f7782', edge: '#454b54', ink: '#4a515b' },
  bronze: { label: 'BRONZE', hi: '#f7c79b', lt: '#d98f55', mid: '#b36a31', dk: '#6c3a16', edge: '#3f200a', ink: '#4c2a10' },
};

function fit(c, text, fontFn, maxW, start, min) {
  let px = start;
  while (px > min) {
    c.font = fontFn(px);
    if (c.measureText(text).width <= maxW) break;
    px -= 1;
  }
  return px;
}

function rgba(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function rr(c, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

function spaced(c, text, cx, y, tracking) {
  const chars = Array.from(text);
  let total = -tracking;
  for (const ch of chars) total += c.measureText(ch).width + tracking;
  let x = cx - total / 2;
  const prev = c.textAlign;
  c.textAlign = 'left';
  for (const ch of chars) {
    c.fillText(ch, x, y);
    x += c.measureText(ch).width + tracking;
  }
  c.textAlign = prev;
}

function diamond(c, x, y, s, fill) {
  c.save();
  c.fillStyle = fill;
  c.translate(x, y);
  c.rotate(Math.PI / 4);
  c.fillRect(-s / 2, -s / 2, s, s);
  c.restore();
}

function background(c, W, H, P) {
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, P.bg2);
  g.addColorStop(0.5, P.bg);
  g.addColorStop(1, P.bg2);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // woven hairline pattern
  c.save();
  c.strokeStyle = rgba(P.edge, P.light ? 0.07 : 0.09);
  c.lineWidth = 1;
  for (let i = -H; i < W; i += 28) {
    c.beginPath();
    c.moveTo(i, 0);
    c.lineTo(i + H, H);
    c.stroke();
  }
  c.restore();
  // vignette
  const v = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, P.light ? 'rgba(40,24,8,0.28)' : 'rgba(0,0,0,0.5)');
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
}

function frame(c, x, y, w, h, P) {
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.45)';
  c.shadowBlur = 26;
  c.shadowOffsetY = 8;
  rr(c, x, y, w, h, 26);
  c.fillStyle = P.panel;
  c.fill();
  c.restore();
  // soft inner sheen
  const sh = c.createLinearGradient(0, y, 0, y + h);
  sh.addColorStop(0, P.light ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.07)');
  sh.addColorStop(0.5, 'rgba(255,255,255,0)');
  sh.addColorStop(1, 'rgba(0,0,0,0.12)');
  rr(c, x, y, w, h, 26);
  c.fillStyle = sh;
  c.fill();
  rr(c, x, y, w, h, 26);
  c.lineWidth = 4;
  c.strokeStyle = P.edge;
  c.stroke();
  rr(c, x + 14, y + 14, w - 28, h - 28, 18);
  c.lineWidth = 1.5;
  c.strokeStyle = rgba(P.accent, 0.7);
  c.stroke();
  for (const [cx, cy] of [[x + 14, y + 14], [x + w - 14, y + 14], [x + 14, y + h - 14], [x + w - 14, y + h - 14]]) {
    diamond(c, cx, cy, 11, P.accent);
  }
}

function divider(c, x, y, w, P) {
  c.save();
  const g = c.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, rgba(P.accent, 0));
  g.addColorStop(0.2, rgba(P.accent, 0.9));
  g.addColorStop(0.8, rgba(P.accent, 0.9));
  g.addColorStop(1, rgba(P.accent, 0));
  c.strokeStyle = g;
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + w, y);
  c.stroke();
  diamond(c, x + w / 2, y, 10, P.accent);
  diamond(c, x + w / 2 - 22, y, 5, rgba(P.accent, 0.8));
  diamond(c, x + w / 2 + 22, y, 5, rgba(P.accent, 0.8));
  c.restore();
}

// Face-on embossed coin with a reeded rim and a per-metal emblem.
function coin(c, cx, cy, r, kind) {
  const m = METAL[kind];
  c.save();
  // ground shadow
  c.fillStyle = 'rgba(0,0,0,0.32)';
  c.beginPath();
  c.ellipse(cx + r * 0.06, cy + r * 1.02, r * 0.92, r * 0.17, 0, 0, Math.PI * 2);
  c.fill();
  // body
  const body = c.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r * 1.05);
  body.addColorStop(0, m.hi);
  body.addColorStop(0.35, m.lt);
  body.addColorStop(0.75, m.mid);
  body.addColorStop(1, m.dk);
  c.fillStyle = body;
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
  // reeded rim
  c.strokeStyle = rgba(m.edge, 0.55);
  c.lineWidth = Math.max(1, r * 0.022);
  const ticks = 56;
  for (let i = 0; i < ticks; i++) {
    const a = (i / ticks) * Math.PI * 2;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
    c.lineTo(cx + Math.cos(a) * r * 0.99, cy + Math.sin(a) * r * 0.99);
    c.stroke();
  }
  c.lineWidth = Math.max(2, r * 0.05);
  c.strokeStyle = m.edge;
  c.beginPath();
  c.arc(cx, cy, r - c.lineWidth / 2, 0, Math.PI * 2);
  c.stroke();
  // inner field (slightly recessed)
  const field = c.createRadialGradient(cx + r * 0.25, cy + r * 0.3, r * 0.05, cx, cy, r * 0.78);
  field.addColorStop(0, m.mid);
  field.addColorStop(1, m.lt);
  c.fillStyle = field;
  c.beginPath();
  c.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = Math.max(1.5, r * 0.035);
  c.strokeStyle = rgba(m.edge, 0.8);
  c.stroke();
  c.strokeStyle = rgba(m.hi, 0.65);
  c.beginPath();
  c.arc(cx, cy, r * 0.74, Math.PI * 1.05, Math.PI * 1.7);
  c.stroke();

  // emblem
  c.fillStyle = m.ink;
  c.strokeStyle = m.ink;
  c.lineJoin = 'round';
  if (kind === 'gold') {
    // sun: disc + 12 rays
    c.beginPath();
    c.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
    c.fill();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const long = i % 2 === 0;
      const r0 = r * 0.27;
      const r1 = r * (long ? 0.55 : 0.42);
      c.lineWidth = r * (long ? 0.075 : 0.05);
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      c.stroke();
    }
  } else if (kind === 'silver') {
    // crescent moon (even-odd cut-out) + small star
    c.beginPath();
    c.arc(cx - r * 0.04, cy, r * 0.42, 0, Math.PI * 2);
    c.moveTo(cx + r * 0.16 + r * 0.36, cy - r * 0.05);
    c.arc(cx + r * 0.16, cy - r * 0.05, r * 0.36, 0, Math.PI * 2);
    c.fill('evenodd');
    c.fillStyle = m.ink;
    const sx = cx + r * 0.3;
    const sy = cy - r * 0.02;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const rad = i % 2 ? r * 0.04 : r * 0.13;
      c.lineTo(sx + Math.cos(a) * rad, sy + Math.sin(a) * rad);
    }
    c.closePath();
    c.fill();
  } else {
    // shield with chevron
    c.beginPath();
    c.moveTo(cx - r * 0.3, cy - r * 0.38);
    c.lineTo(cx + r * 0.3, cy - r * 0.38);
    c.lineTo(cx + r * 0.3, cy + r * 0.05);
    c.quadraticCurveTo(cx + r * 0.3, cy + r * 0.34, cx, cy + r * 0.48);
    c.quadraticCurveTo(cx - r * 0.3, cy + r * 0.34, cx - r * 0.3, cy + r * 0.05);
    c.closePath();
    c.lineWidth = r * 0.07;
    c.stroke();
    c.lineWidth = r * 0.075;
    c.beginPath();
    c.moveTo(cx - r * 0.2, cy - r * 0.1);
    c.lineTo(cx, cy + r * 0.08);
    c.lineTo(cx + r * 0.2, cy - r * 0.1);
    c.stroke();
    c.beginPath();
    c.arc(cx, cy - r * 0.24, r * 0.05, 0, Math.PI * 2);
    c.fill();
  }
  // gloss
  const gloss = c.createLinearGradient(cx - r, cy - r, cx + r * 0.2, cy + r * 0.2);
  gloss.addColorStop(0, 'rgba(255,255,255,0.55)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gloss;
  c.beginPath();
  c.arc(cx, cy, r * 0.97, Math.PI * 0.95, Math.PI * 1.62);
  c.quadraticCurveTo(cx - r * 0.1, cy - r * 0.25, cx - r * 0.9, cy + r * 0.2);
  c.closePath();
  c.fill();
  c.restore();
}

// A little fan of coins behind the lead coin to suggest quantity.
function coinHeap(c, cx, cy, r, kind, count) {
  const extra = count >= 50 ? 4 : count >= 10 ? 3 : count >= 3 ? 2 : count >= 2 ? 1 : 0;
  const step = r * 0.13;
  const shift = (extra * step) / 2;
  for (let i = extra; i >= 1; i--) coin(c, cx + shift - i * step, cy - i * r * 0.04, r, kind);
  coin(c, cx + shift, cy, r, kind);
}

function pouch(c, cx, cy, s, P) {
  c.save();
  c.translate(cx, cy);
  c.fillStyle = P.accent;
  c.beginPath();
  c.moveTo(-s * 0.28, -s * 0.34);
  c.quadraticCurveTo(-s * 0.7, s * 0.05, -s * 0.56, s * 0.42);
  c.quadraticCurveTo(0, s * 0.62, s * 0.56, s * 0.42);
  c.quadraticCurveTo(s * 0.7, s * 0.05, s * 0.28, -s * 0.34);
  c.closePath();
  c.fill();
  c.fillStyle = P.light ? P.edge : P.panel;
  c.fillRect(-s * 0.32, -s * 0.4, s * 0.64, s * 0.1);
  c.strokeStyle = P.light ? P.edge : P.panel;
  c.lineWidth = s * 0.05;
  c.beginPath();
  c.moveTo(-s * 0.28, -s * 0.4);
  c.quadraticCurveTo(-s * 0.5, -s * 0.62, -s * 0.34, -s * 0.66);
  c.moveTo(s * 0.28, -s * 0.4);
  c.quadraticCurveTo(s * 0.5, -s * 0.62, s * 0.34, -s * 0.66);
  c.stroke();
  diamond(c, 0, s * 0.12, s * 0.2, P.light ? P.edge : P.panel);
  c.restore();
}

function split(bronze) {
  return require('./economy').splitCoins(Math.max(0, Math.floor(Number(bronze) || 0)));
}

function header(c, W, P, title, sub) {
  pouch(c, 110, 112, 74, P);
  c.textAlign = 'center';
  c.fillStyle = P.accent;
  c.font = LABEL(20);
  spaced(c, title, W / 2, 88, 9);
  c.fillStyle = P.ink;
  const text = String(sub || 'Adventurer').slice(0, 24);
  c.font = TITLE(fit(c, text, TITLE, W - 420, 52, 26));
  c.fillText(text, W / 2, 144);
}

function column(c, cx, top, kind, count, P) {
  const m = METAL[kind];
  const cw = 270;
  const ch = 330;
  const x = cx - cw / 2;
  // pocket
  rr(c, x, top, cw, ch, 20);
  c.fillStyle = P.light ? 'rgba(255,255,255,0.32)' : 'rgba(0,0,0,0.28)';
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = rgba(P.accent, 0.55);
  c.stroke();
  // metal tab
  rr(c, x + 18, top + 16, cw - 36, 34, 12);
  const tg = c.createLinearGradient(0, top + 16, 0, top + 50);
  tg.addColorStop(0, m.lt);
  tg.addColorStop(1, m.dk);
  c.fillStyle = tg;
  c.fill();
  c.fillStyle = m.edge;
  c.font = LABEL(19);
  c.textAlign = 'center';
  spaced(c, m.label, cx, top + 40, 6);
  // coins
  coinHeap(c, cx, top + 138, 70, kind, count);
  // count
  c.fillStyle = count > 0 ? P.ink : P.muted;
  const txt = count.toLocaleString('en-US');
  c.font = TITLE(fit(c, txt, TITLE, cw - 50, 66, 30));
  c.textAlign = 'center';
  c.fillText(txt, cx, top + 290);
  if (count === 0) {
    c.fillStyle = P.muted;
    c.font = BODY(20);
    c.fillText('none yet', cx, top + 316);
  }
}

function renderPurse(o) {
  ensureFonts();
  const P = paletteFor(o.style);
  try {
    const themed = require('./purseThemes').render(P, o);
    if (themed) return themed;
  } catch (e) { console.error('[purseThemes] fallback to default card:', e.message); }
  const W = 1000;
  const H = 800;
  const cv = createCanvas(W, H);
  const c = cv.getContext('2d');
  background(c, W, H, P);
  frame(c, 34, 34, W - 68, H - 68, P);
  header(c, W, P, 'COIN PURSE', o.name);
  divider(c, 130, 176, W - 260, P);

  const total = Math.max(0, Math.floor(Number(o.coins) || 0));
  const s = split(total);
  const economy = require('./economy');
  // total banner
  rr(c, 130, 200, W - 260, 78, 16);
  c.fillStyle = P.light ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.3)';
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = rgba(P.accent, 0.6);
  c.stroke();
  c.textAlign = 'left';
  c.fillStyle = P.muted;
  c.font = LABEL(15);
  c.fillText('TOTAL WEALTH', 156, 232);
  c.fillStyle = P.accent;
  c.font = TITLE(34);
  c.fillText(economy.formatCoins(total), 156, 266);
  c.textAlign = 'right';
  c.fillStyle = P.muted;
  c.font = BODY(22);
  c.fillText(`worth ${total.toLocaleString('en-US')} bronze`, W - 156, 262);

  const gap = 20;
  const colW = 270;
  const x0 = (W - (colW * 3 + gap * 2)) / 2 + colW / 2;
  column(c, x0, 304, 'gold', s.gold, P);
  column(c, x0 + colW + gap, 304, 'silver', s.silver, P);
  column(c, x0 + (colW + gap) * 2, 304, 'bronze', s.bronze, P);

  // progress to next gold
  const sg = economy.COIN_GOLD;
  const into = total % sg;
  const pct = Math.max(0, Math.min(1, into / sg));
  const bx = 130;
  const bw = W - 260;
  const by = 660;
  c.textAlign = 'left';
  c.fillStyle = P.muted;
  c.font = LABEL(14);
  c.fillText('PROGRESS TO NEXT GOLD', bx, by - 12);
  c.textAlign = 'right';
  c.fillText(`${Math.floor(pct * 100)}%`, bx + bw, by - 12);
  rr(c, bx, by, bw, 18, 9);
  c.fillStyle = P.light ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.1)';
  c.fill();
  if (pct > 0) {
    rr(c, bx, by, Math.max(18, bw * pct), 18, 9);
    const pg = c.createLinearGradient(bx, 0, bx + bw, 0);
    pg.addColorStop(0, METAL.gold.mid);
    pg.addColorStop(1, METAL.gold.hi);
    c.fillStyle = pg;
    c.fill();
  }
  c.textAlign = 'center';
  c.fillStyle = P.muted;
  c.font = BODY(21);
  c.fillText(`1 silver = ${economy.COIN_SILVER} bronze   \u2022   1 gold = ${economy.COIN_GOLD / economy.COIN_SILVER} silver`, W / 2, 724);
  return cv.toBuffer('image/jpeg', { quality: 0.93 });
}

function amountRow(c, y, W, amt, P) {
  const s = split(amt);
  const parts = [];
  if (s.gold) parts.push(['gold', s.gold]);
  if (s.silver) parts.push(['silver', s.silver]);
  if (s.bronze || !parts.length) parts.push(['bronze', s.bronze]);
  const gap = 250;
  const total = (parts.length - 1) * gap;
  let x = W / 2 - total / 2;
  for (const [kind, n] of parts) {
    coin(c, x - 78, y, 44, kind);
    c.textAlign = 'left';
    c.fillStyle = P.ink;
    c.font = TITLE(60);
    c.fillText(n.toLocaleString('en-US'), x - 20, y + 14);
    c.fillStyle = P.muted;
    c.font = LABEL(15);
    c.fillText(METAL[kind].label, x - 20, y + 42);
    x += gap;
  }
  c.textAlign = 'center';
}

function seal(c, cx, cy, P, glyph) {
  c.save();
  c.fillStyle = P.seal;
  c.beginPath();
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const r = i % 2 ? 46 : 54;
    c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  c.closePath();
  c.fill();
  c.strokeStyle = P.sealTx;
  c.globalAlpha = 0.7;
  c.lineWidth = 2.5;
  c.beginPath();
  c.arc(cx, cy, 35, 0, Math.PI * 2);
  c.stroke();
  c.globalAlpha = 1;
  c.fillStyle = P.sealTx;
  c.textAlign = 'center';
  c.font = TITLE(36);
  c.fillText(glyph || 'C', cx, cy + 13);
  c.restore();
}

function party(c, x, label, name, P) {
  c.textAlign = 'center';
  c.fillStyle = P.accent;
  c.font = LABEL(17);
  spaced(c, label, x, 196, 6);
  c.fillStyle = P.ink;
  const t = String(name || '?').slice(0, 20);
  c.font = TITLE(fit(c, t, TITLE, 300, 36, 18));
  c.fillText(t, x, 240);
}

function renderTransfer(o) {
  ensureFonts();
  const P = paletteFor(o.style);
  const W = 1000;
  const H = 700;
  const cv = createCanvas(W, H);
  const c = cv.getContext('2d');
  background(c, W, H, P);
  frame(c, 34, 34, W - 68, H - 68, P);
  c.textAlign = 'center';
  c.fillStyle = P.ink;
  c.font = TITLE(46);
  c.fillText('COIN TRANSFER', W / 2, 112);
  divider(c, 130, 142, W - 260, P);
  party(c, W / 2 - 235, 'FROM', o.from, P);
  party(c, W / 2 + 235, 'TO', o.to, P);
  c.strokeStyle = P.accent;
  c.lineWidth = 5;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(W / 2 - 50, 226);
  c.lineTo(W / 2 + 50, 226);
  c.moveTo(W / 2 + 28, 206);
  c.lineTo(W / 2 + 52, 226);
  c.lineTo(W / 2 + 28, 246);
  c.stroke();
  divider(c, 130, 278, W - 260, P);
  amountRow(c, 372, W, o.amount, P);
  c.fillStyle = P.muted;
  c.font = BODY(24);
  c.textAlign = 'center';
  c.fillText(`worth ${Math.max(0, Math.floor(Number(o.amount) || 0)).toLocaleString('en-US')} bronze`, W / 2, 452);
  divider(c, 130, 494, W - 260, P);
  c.fillStyle = P.ink;
  c.font = LABEL(21);
  c.fillText(`YOUR PURSE AFTER:  ${o.leftText || ''}`, W / 2, 546);
  seal(c, W - 140, H - 130, P, 'C');
  return cv.toBuffer('image/jpeg', { quality: 0.93 });
}

// Trade offer / receipt: one side coins, the other Zeni.
function zeniGem(c, cx, cy, r, P) {
  c.save();
  const g = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, '#d8f6ff');
  g.addColorStop(0.5, P.accent2);
  g.addColorStop(1, '#2a4a66');
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(cx, cy - r);
  c.lineTo(cx + r * 0.85, cy - r * 0.1);
  c.lineTo(cx, cy + r);
  c.lineTo(cx - r * 0.85, cy - r * 0.1);
  c.closePath();
  c.fill();
  c.strokeStyle = 'rgba(255,255,255,0.7)';
  c.lineWidth = 2;
  c.stroke();
  c.beginPath();
  c.moveTo(cx - r * 0.85, cy - r * 0.1);
  c.lineTo(cx + r * 0.85, cy - r * 0.1);
  c.moveTo(cx, cy - r);
  c.lineTo(cx - r * 0.3, cy - r * 0.1);
  c.lineTo(cx, cy + r);
  c.moveTo(cx, cy - r);
  c.lineTo(cx + r * 0.3, cy - r * 0.1);
  c.lineTo(cx, cy + r);
  c.stroke();
  c.restore();
}

function tradeSide(c, cx, top, w, h, heading, who, side, P, economy) {
  rr(c, cx - w / 2, top, w, h, 18);
  c.fillStyle = P.light ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.28)';
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = rgba(P.accent, 0.55);
  c.stroke();
  c.textAlign = 'center';
  c.fillStyle = P.accent;
  c.font = LABEL(16);
  spaced(c, heading, cx, top + 36, 6);
  c.fillStyle = P.ink;
  const t = String(who || '?').slice(0, 18);
  c.font = BODY(fit(c, t, BODY, w - 40, 30, 16));
  c.fillText(t, cx, top + 74);
  if (side.kind === 'zeni') {
    zeniGem(c, cx - 90, top + 150, 34, P);
    c.textAlign = 'left';
    c.fillStyle = P.ink;
    const txt = Math.floor(side.amount).toLocaleString('en-US');
    c.font = TITLE(fit(c, txt, TITLE, w - 170, 52, 22));
    c.fillText(txt, cx - 44, top + 164);
    c.fillStyle = P.muted;
    c.font = LABEL(15);
    c.fillText('ZENI', cx - 44, top + 192);
  } else {
    const s = split(side.amount);
    const parts = [];
    if (s.gold) parts.push(['gold', s.gold]);
    if (s.silver) parts.push(['silver', s.silver]);
    if (s.bronze || !parts.length) parts.push(['bronze', s.bronze]);
    const shown = parts.slice(0, 3);
    const step = Math.min(120, (w - 40) / shown.length);
    let x = cx - (step * (shown.length - 1)) / 2;
    for (const [kind, n] of shown) {
      coin(c, x, top + 140, 30, kind);
      c.textAlign = 'center';
      c.fillStyle = P.ink;
      c.font = TITLE(26);
      c.fillText(n.toLocaleString('en-US'), x, top + 196);
      x += step;
    }
    c.fillStyle = P.muted;
    c.font = BODY(18);
    c.textAlign = 'center';
    c.fillText(economy.formatCoins(side.amount), cx, top + h - 16);
  }
}

function renderTrade(o) {
  ensureFonts();
  const economy = require('./economy');
  const P = paletteFor(o.style);
  const W = 1000;
  const H = 640;
  const cv = createCanvas(W, H);
  const c = cv.getContext('2d');
  background(c, W, H, P);
  frame(c, 34, 34, W - 68, H - 68, P);
  c.textAlign = 'center';
  c.fillStyle = P.ink;
  c.font = TITLE(44);
  c.fillText(o.done ? 'TRADE COMPLETE' : 'TRADE OFFER', W / 2, 108);
  divider(c, 130, 136, W - 260, P);
  tradeSide(c, W / 2 - 235, 168, 340, 250, 'GIVES', o.fromName, o.give, P, economy);
  tradeSide(c, W / 2 + 235, 168, 340, 250, 'GIVES', o.toName, o.get, P, economy);
  // swap arrows
  c.strokeStyle = P.accent;
  c.lineWidth = 5;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(W / 2 - 34, 270);
  c.lineTo(W / 2 + 34, 270);
  c.moveTo(W / 2 + 16, 254);
  c.lineTo(W / 2 + 36, 270);
  c.lineTo(W / 2 + 16, 286);
  c.moveTo(W / 2 + 34, 320);
  c.lineTo(W / 2 - 34, 320);
  c.moveTo(W / 2 - 16, 304);
  c.lineTo(W / 2 - 36, 320);
  c.lineTo(W / 2 - 16, 336);
  c.stroke();
  divider(c, 130, 452, W - 260, P);
  c.fillStyle = P.ink;
  c.font = LABEL(19);
  c.fillText(o.footer || '', W / 2 - 60, 500, 700);
  c.fillStyle = P.muted;
  c.font = BODY(21);
  c.fillText(o.sub || '', W / 2 - 60, 540, 700);
  seal(c, W - 130, H - 112, P, o.done ? '\u2713' : '?');
  return cv.toBuffer('image/jpeg', { quality: 0.93 });
}

module.exports = { _h: { METAL, coin, coinHeap, rr, fit, spaced, rgba, TITLE, LABEL, BODY, split, diamond }, renderPurse, renderTransfer, renderTrade, paletteFor, PALETTES };
