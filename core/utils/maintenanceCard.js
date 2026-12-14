'use strict';
// RPG "under maintenance" card: a barred dungeon door with a hammer-and-wrench sign, drawn as
// low-res pixel art (200x150) scaled up with nearest-neighbour, then crisp text on top.
// Original art generated in code: no third-party assets, nothing downloaded at runtime.
const { createCanvas } = require('canvas');

let cached = null;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function px(c, x, y, w, h, col) { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), w, h); }

function bricks(c, W, H, rand) {
  const palette = ['#2b2833', '#312d3a', '#27242e', '#352f3f', '#2e2a37'];
  const bh = 10;
  const bw = 20;
  for (let y = 0, row = 0; y < H; y += bh, row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let x = -bw; x < W + bw; x += bw) {
      px(c, x + off, y, bw - 1, bh - 1, palette[Math.floor(rand() * palette.length)]);
      px(c, x + off, y, bw - 1, 1, 'rgba(255,255,255,0.05)');
    }
  }
  px(c, 0, 0, W, H, 'rgba(8,6,14,0.35)');
}

function torch(c, x, y, t) {
  px(c, x - 1, y + 4, 3, 14, '#4a3524');
  px(c, x - 3, y + 2, 7, 3, '#6b4a2f');
  const flick = Math.sin(t) > 0 ? 1 : 0;
  px(c, x - 2, y - 4 - flick, 5, 7 + flick, '#d9541c');
  px(c, x - 1, y - 6 - flick, 3, 8 + flick, '#f59a2a');
  px(c, x, y - 4, 1, 5, '#fff2a8');
  // light pool on the wall
  for (let r = 22; r > 4; r -= 3) {
    c.fillStyle = `rgba(255,170,70,${0.022 + (22 - r) * 0.0014})`;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
}

function chain(c, x, y0, y1) {
  for (let y = y0; y < y1; y += 4) {
    px(c, x, y, 2, 3, '#8a8f99');
    px(c, x, y, 2, 1, '#c7ccd6');
  }
}

function hammer(c, cx, cy) {
  // handle (diagonal)
  for (let i = 0; i < 24; i++) px(c, cx - 12 + i, cy + 12 - i, 3, 3, i % 5 ? '#8a5a32' : '#a8703f');
  // head
  px(c, cx + 5, cy - 18, 14, 8, '#9aa0ab');
  px(c, cx + 5, cy - 18, 14, 2, '#d7dce6');
  px(c, cx + 5, cy - 11, 14, 1, '#5a606b');
}

function wrench(c, cx, cy) {
  for (let i = 0; i < 24; i++) px(c, cx + 12 - i, cy + 12 - i, 3, 3, i % 4 ? '#aeb4c0' : '#d7dce6');
  // open-end head with a notch cut into the plank colour
  px(c, cx - 19, cy - 19, 10, 10, '#aeb4c0');
  px(c, cx - 19, cy - 19, 10, 2, '#d7dce6');
  px(c, cx - 19, cy - 19, 4, 4, '#7a5230');
}

function hazard(c, y, W, h) {
  px(c, 0, y, W, h, '#1c1a14');
  for (let x = -h; x < W + h; x += 12) {
    c.fillStyle = '#f2c230';
    c.beginPath();
    c.moveTo(x, y + h);
    c.lineTo(x + 6, y + h);
    c.lineTo(x + 6 + h, y);
    c.lineTo(x + h, y);
    c.closePath();
    c.fill();
  }
}

function render(opts = {}) {
  const title = opts.title || 'UNDER MAINTENANCE';
  const sub = opts.sub || 'The RPG is being tuned. Testers and mods only for now.';
  const LW = 200;
  const LH = 150;
  const SCALE = 6;
  const low = createCanvas(LW, LH);
  const c = low.getContext('2d');
  const rand = rng(1217);
  bricks(c, LW, LH, rand);

  // floor
  px(c, 0, 122, LW, 28, '#1b1822');
  for (let x = 0; x < LW; x += 18) px(c, x, 122, 1, 28, '#14121a');
  px(c, 0, 122, LW, 1, '#403a4d');

  torch(c, 26, 52, 1);
  torch(c, 174, 52, 2);

  // sign board hanging on chains
  chain(c, 62, 0, 30);
  chain(c, 136, 0, 30);
  px(c, 34, 30, 132, 70, '#2a1a10');
  px(c, 36, 32, 128, 66, '#7a5230');
  for (let y = 32; y < 98; y += 11) px(c, 36, y, 128, 10, ((y / 11) | 0) % 2 ? '#835836' : '#6f4a2b');
  for (let y = 32; y < 98; y += 11) px(c, 36, y + 10, 128, 1, '#2a1a10');
  px(c, 36, 32, 128, 2, '#a9764a');
  for (const [nx, ny] of [[40, 36], [158, 36], [40, 92], [158, 92]]) { px(c, nx, ny, 3, 3, '#c7ccd6'); px(c, nx, ny + 2, 3, 1, '#5a606b'); }

  // crossed tools behind the text area
  hammer(c, 100, 52);
  wrench(c, 100, 52);

  // barred door slit + hazard tape
  hazard(c, 108, LW, 8);
  hazard(c, 140, LW, 8);

  // soft vignette
  const v = c.createRadialGradient(LW / 2, LH / 2, 40, LW / 2, LH / 2, 130);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.5)');
  c.fillStyle = v;
  c.fillRect(0, 0, LW, LH);

  const W = LW * SCALE;
  const H = LH * SCALE;
  const cv = createCanvas(W, H);
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(low, 0, 0, W, H);

  // text
  try { require('../rpg/systems/combat/endCardNode').ensureFonts(); } catch (e) { /* fallback fonts */ }
  g.textAlign = 'center';
  g.shadowColor = 'rgba(0,0,0,0.85)';
  g.shadowBlur = 10;
  g.shadowOffsetY = 4;
  g.fillStyle = '#f6e3b4';
  let px1 = 66;
  g.font = `900 ${px1}px "Cinzel Deco", "Cinzel", serif`;
  while (g.measureText(title).width > W - 340 && px1 > 30) { px1 -= 2; g.font = `900 ${px1}px "Cinzel Deco", "Cinzel", serif`; }
  g.fillText(title, W / 2, 486);
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;
  g.fillStyle = '#e8d6a8';
  g.font = '28px "IM Fell Italic", "Cinzel", serif';
  g.fillText(sub, W / 2, 540, W - 300);
  g.fillStyle = 'rgba(255,255,255,0.0)';
  return cv.toBuffer('image/jpeg', { quality: 0.92 });
}

// The owner-supplied pixel-art screen (2026-12-14) is the real maintenance image; the drawn card above
// stays as the fallback if that file is ever missing.
function getMaintenanceCard() {
  if (!cached) {
    try {
      const p = require('path').join(__dirname, '..', 'rpgasset', 'maintenance', 'rpg_maintenance.jpg');
      cached = require('fs').readFileSync(p);
    } catch (e) {
      cached = render();
    }
  }
  return cached;
}

module.exports = { getMaintenanceCard, render };
