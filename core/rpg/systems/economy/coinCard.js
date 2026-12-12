'use strict';
const { createCanvas } = require('canvas');
const { ensureFonts } = require('../combat/endCardNode');

const TITLE = (px) => `900 ${px}px "Cinzel Deco", "Cinzel", serif`;
const LABEL = (px) => `700 ${px}px "Cinzel", serif`;
const BODY = (px) => `${px}px "IM Fell Italic", "Cinzel", serif`;

const METAL = {
  gold: { face: '#b8923f', rim: '#7d6128', shade: '#5e4818', shine: '#d2b46a', label: 'GOLD' },
  silver: { face: '#a4a8ab', rim: '#6b6f73', shade: '#4a4d50', shine: '#c9ccce', label: 'SILVER' },
  bronze: { face: '#9a6a3c', rim: '#6a431f', shade: '#47290f', shine: '#bd8c5c', label: 'BRONZE' },
};

const INK = '#2b1d10';
const INK_SOFT = '#5a4528';
const PARCH = '#d8c8a2';
const PARCH_DARK = '#c9b78c';
const WOOD = '#2a1c11';
const BRASS = '#6e5630';

function fit(c, text, fontFn, maxW, start, min) {
  let px = start;
  while (px > min) {
    c.font = fontFn(px);
    if (c.measureText(text).width <= maxW) break;
    px -= 1;
  }
  return px;
}

function wood(c, W, H) {
  c.fillStyle = WOOD;
  c.fillRect(0, 0, W, H);
  c.save();
  c.globalAlpha = 0.18;
  c.strokeStyle = '#120a04';
  c.lineWidth = 2;
  for (let y = 10; y < H; y += 26) {
    c.beginPath();
    c.moveTo(0, y);
    for (let x = 0; x <= W; x += 40) c.lineTo(x, y + Math.sin((x + y) * 0.02) * 4);
    c.stroke();
  }
  c.restore();
}

function parchment(c, x, y, w, h) {
  c.fillStyle = PARCH;
  c.fillRect(x, y, w, h);
  c.save();
  c.globalAlpha = 0.12;
  c.fillStyle = PARCH_DARK;
  for (let i = 0; i < 90; i++) {
    const px = x + ((i * 97) % w);
    const py = y + ((i * 53) % h);
    c.beginPath();
    c.arc(px, py, 6 + (i % 5) * 4, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
  c.lineWidth = 6;
  c.strokeStyle = BRASS;
  c.strokeRect(x + 3, y + 3, w - 6, h - 6);
  c.lineWidth = 2;
  c.strokeStyle = '#8f7a4e';
  c.strokeRect(x + 14, y + 14, w - 28, h - 28);
  c.fillStyle = BRASS;
  for (const [cx, cy] of [[x + 14, y + 14], [x + w - 14, y + 14], [x + 14, y + h - 14], [x + w - 14, y + h - 14]]) {
    c.beginPath();
    c.arc(cx, cy, 6, 0, Math.PI * 2);
    c.fill();
  }
}

function coin(c, cx, cy, r, m) {
  c.save();
  c.fillStyle = m.shade;
  c.beginPath();
  c.ellipse(cx, cy + r * 0.22, r, r * 0.42, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = m.rim;
  c.beginPath();
  c.ellipse(cx, cy + r * 0.1, r, r * 0.42, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = m.face;
  c.beginPath();
  c.ellipse(cx, cy, r, r * 0.42, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = m.rim;
  c.lineWidth = Math.max(1.5, r * 0.06);
  c.beginPath();
  c.ellipse(cx, cy, r * 0.74, r * 0.3, 0, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = m.shine;
  c.globalAlpha = 0.55;
  c.beginPath();
  c.ellipse(cx - r * 0.3, cy - r * 0.1, r * 0.22, r * 0.07, -0.2, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function stack(c, cx, baseY, n, r, m) {
  const shown = Math.max(0, Math.min(n, 7));
  for (let i = 0; i < shown; i++) coin(c, cx + ((i % 2) ? 2 : -2), baseY - i * (r * 0.3), r, m);
  if (!shown) {
    c.save();
    c.globalAlpha = 0.35;
    c.strokeStyle = INK_SOFT;
    c.setLineDash([6, 6]);
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(cx, baseY, r, r * 0.42, 0, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
}

function divider(c, x, y, w) {
  c.save();
  c.strokeStyle = '#8f7a4e';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + w / 2 - 18, y);
  c.moveTo(x + w / 2 + 18, y);
  c.lineTo(x + w, y);
  c.stroke();
  c.fillStyle = '#8f7a4e';
  c.save();
  c.translate(x + w / 2, y);
  c.rotate(Math.PI / 4);
  c.fillRect(-6, -6, 12, 12);
  c.restore();
  c.restore();
}

function split(bronze) {
  const n = Math.max(0, Math.floor(Number(bronze) || 0));
  return { gold: Math.floor(n / 100), silver: Math.floor((n % 100) / 10), bronze: n % 10 };
}

function column(c, cx, top, kind, count, W) {
  const m = METAL[kind];
  stack(c, cx, top + 172, Math.min(count, 7), 60, m);
  c.textAlign = 'center';
  c.fillStyle = INK;
  const txt = count.toLocaleString('en-US');
  const px = fit(c, txt, TITLE, 190, 56, 26);
  c.font = TITLE(px);
  c.fillText(txt, cx, top + 254);
  c.fillStyle = INK_SOFT;
  c.font = LABEL(20);
  c.fillText(`${m.label} COINS`, cx, top + 288);
}

function renderPurse(o) {
  ensureFonts();
  const W = 900;
  const H = 660;
  const cv = createCanvas(W, H);
  const c = cv.getContext('2d');
  wood(c, W, H);
  parchment(c, 36, 36, W - 72, H - 72);
  c.textAlign = 'center';
  c.fillStyle = INK;
  c.font = TITLE(46);
  c.fillText('COIN PURSE', W / 2, 108);
  const name = String(o.name || 'Adventurer').slice(0, 24);
  c.fillStyle = INK_SOFT;
  const np = fit(c, name, BODY, W - 220, 30, 18);
  c.font = BODY(np);
  c.fillText(name, W / 2, 148);
  divider(c, 120, 172, W - 240);
  const s = split(o.coins);
  const colW = (W - 120) / 3;
  const x0 = 60;
  column(c, x0 + colW * 0.5, 190, 'gold', s.gold, W);
  column(c, x0 + colW * 1.5, 190, 'silver', s.silver, W);
  column(c, x0 + colW * 2.5, 190, 'bronze', s.bronze, W);
  divider(c, 120, 508, W - 240);
  c.fillStyle = INK;
  c.font = LABEL(24);
  c.fillText(`WORTH ${Math.max(0, Math.floor(Number(o.coins) || 0)).toLocaleString('en-US')} BRONZE`, W / 2, 550);
  c.fillStyle = INK_SOFT;
  c.font = BODY(22);
  c.fillText('10 bronze = 1 silver  ·  10 silver = 1 gold', W / 2, 590);
  return cv.toBuffer('image/jpeg', { quality: 0.92 });
}

function amountRow(c, y, W, amt) {
  const s = split(amt);
  const parts = [];
  if (s.gold) parts.push(['gold', s.gold]);
  if (s.silver) parts.push(['silver', s.silver]);
  if (s.bronze) parts.push(['bronze', s.bronze]);
  if (!parts.length) parts.push(['bronze', 0]);
  const gap = 230;
  const total = (parts.length - 1) * gap;
  let x = W / 2 - total / 2;
  for (const [kind, n] of parts) {
    const m = METAL[kind];
    coin(c, x - 70, y, 34, m);
    c.textAlign = 'left';
    c.fillStyle = INK;
    c.font = TITLE(52);
    c.fillText(n.toLocaleString('en-US'), x - 22, y + 12);
    c.fillStyle = INK_SOFT;
    c.font = LABEL(15);
    c.fillText(m.label, x - 22, y + 38);
    x += gap;
  }
  c.textAlign = 'center';
}

function seal(c, cx, cy) {
  c.save();
  c.fillStyle = '#6e2c26';
  c.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = i % 2 ? 44 : 50;
    c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  c.closePath();
  c.fill();
  c.strokeStyle = '#4a1b17';
  c.lineWidth = 3;
  c.beginPath();
  c.arc(cx, cy, 32, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = '#c9a99f';
  c.textAlign = 'center';
  c.font = TITLE(34);
  c.fillText('C', cx, cy + 12);
  c.restore();
}

function renderTransfer(o) {
  ensureFonts();
  const W = 900;
  const H = 640;
  const cv = createCanvas(W, H);
  const c = cv.getContext('2d');
  wood(c, W, H);
  parchment(c, 36, 36, W - 72, H - 72);
  c.textAlign = 'center';
  c.fillStyle = INK;
  c.font = TITLE(44);
  c.fillText('COIN TRANSFER', W / 2, 106);
  divider(c, 120, 132, W - 240);
  c.fillStyle = INK_SOFT;
  c.font = LABEL(18);
  c.fillText('FROM', W / 2 - 220, 190);
  c.fillText('TO', W / 2 + 220, 190);
  c.fillStyle = INK;
  const a = String(o.from || 'Sender').slice(0, 20);
  const b = String(o.to || 'Receiver').slice(0, 20);
  c.font = BODY(fit(c, a, BODY, 300, 34, 18));
  c.fillText(a, W / 2 - 220, 232);
  c.font = BODY(fit(c, b, BODY, 300, 34, 18));
  c.fillText(b, W / 2 + 220, 232);
  c.fillStyle = BRASS;
  c.font = TITLE(40);
  c.fillText('→', W / 2, 228);
  divider(c, 120, 266, W - 240);
  amountRow(c, 350, W, o.amount);
  c.fillStyle = INK_SOFT;
  c.font = BODY(24);
  c.fillText(`worth ${Math.max(0, Math.floor(Number(o.amount) || 0)).toLocaleString('en-US')} bronze`, W / 2, 428);
  divider(c, 120, 470, W - 240);
  c.fillStyle = INK;
  c.font = LABEL(20);
  c.fillText(`YOUR PURSE AFTER:  ${o.leftText || ''}`, W / 2, 520);
  seal(c, W - 130, H - 120);
  return cv.toBuffer('image/jpeg', { quality: 0.92 });
}

module.exports = { renderPurse, renderTransfer };
