'use strict';
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage } = require('canvas');

const RPGASSET = path.join(__dirname, '..', '..', '..', 'rpgasset');
const ENV_DIR = path.join(RPGASSET, 'environment');
const FONT_DIR = path.join(RPGASSET, 'fonts');
const facing = require('./enemySpriteResolver');
const W = 1000;
const H = 1180;

let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  fontsReady = true;
  try {
    const canvas = require('canvas');
    const reg = canvas.registerFont;
    if (!reg) return;
    const real = (p) => {
      try {
        if (!fs.existsSync(p)) return false;
        const head = fs.readFileSync(p).slice(0, 4);
        return head.equals(Buffer.from([0x00, 0x01, 0x00, 0x00])) || head.toString('latin1') === 'OTTO' || head.toString('latin1') === 'true';
      } catch (e) { return false; }
    };
    for (const [file, opts] of [
      ['CinzelDecorative-Black.ttf', { family: 'Cinzel Deco' }],
      ['Cinzel-Variable.ttf', { family: 'Cinzel' }],
      ['IMFellEnglish-Italic.ttf', { family: 'IM Fell Italic' }],
    ]) {
      const p = path.join(FONT_DIR, file);
      if (real(p)) { try { reg(p, opts); } catch (e) { /* skip */ } }
    }
  } catch (e) { /* fonts are cosmetic */ }
}

const TITLE_FONT = (px) => `900 ${px}px "Cinzel Deco", "Cinzel", serif`;
const LABEL_FONT = (px) => `700 ${px}px "Cinzel", serif`;
const BODY_FONT = (px) => `${px}px "IM Fell Italic", "Cinzel", serif`;

const THEME = {
  win: {
    sky: ['#2a1a08', '#0d0803'],
    wash: 'rgba(255,170,40,0.20)',
    rays: [255, 214, 120],
    title: ['#fff7d1', '#ffd45a', '#c27a12'],
    titleStroke: '#3a2100',
    accent: '#ffd45a',
    accentDim: '#a67c2e',
    panel: 'rgba(14,9,3,0.78)',
    panelEdge: '#d8a83a',
    chip: 'rgba(255,214,120,0.12)',
    text: '#fff2cc',
    sub: '#e9c46a',
  },
  lose: {
    sky: ['#1c0a0c', '#050203'],
    wash: 'rgba(160,20,30,0.30)',
    rays: [200, 40, 50],
    title: ['#ffd5d5', '#e04a4a', '#7a0f1a'],
    titleStroke: '#1a0003',
    accent: '#e8665f',
    accentDim: '#8a3a3a',
    panel: 'rgba(12,4,6,0.82)',
    panelEdge: '#9b2f33',
    chip: 'rgba(232,102,95,0.12)',
    text: '#f4d9d5',
    sub: '#d98a84',
  },
};

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const rnd = (seed) => { let t = seed >>> 0; return () => { t = (t + 0x6D2B79F5) >>> 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; };

function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function fitText(c, text, font, maxW, startPx, minPx) {
  let px = startPx;
  c.font = font(px);
  while (px > minPx && c.measureText(text).width > maxW) { px -= 2; c.font = font(px); }
  return px;
}

let _groundMap = null;
function groundMap() {
  if (_groundMap) return _groundMap;
  try { _groundMap = JSON.parse(fs.readFileSync(path.join(RPGASSET, 'groundmap.json'), 'utf8')); } catch (e) { _groundMap = { backgrounds: {}, defaults: {} }; }
  return _groundMap;
}

// The room combat drew: the fight's own background file, else env1.png (the deterministic fallback the Go renderer uses).
// Never a random room - that is what made the victory/defeat card disagree with the battle.
function resolveBackgroundName(wanted) {
  const w = wanted ? path.basename(String(wanted)) : '';
  if (w && fs.existsSync(path.join(ENV_DIR, w))) return w;
  return 'env1.png';
}
async function backgroundFor(wanted) {
  const name = resolveBackgroundName(wanted);
  try { return { name, img: await loadImage(path.join(ENV_DIR, name)) }; } catch (e) { return { name, img: null }; }
}

function cover(c, img, w, h) {
  const s = Math.max(w / img.width, h / img.height);
  const dw = img.width * s;
  const dh = img.height * s;
  c.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function desaturate(c, x, y, w, h, amount) {
  c.save();
  c.globalCompositeOperation = 'saturation';
  c.globalAlpha = amount;
  c.fillStyle = '#808080';
  c.fillRect(x, y, w, h);
  c.restore();
}

function sunburst(c, cx, cy, rgb, seed) {
  const r = rnd(seed);
  c.save();
  c.globalCompositeOperation = 'lighter';
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.08;
    const half = 0.035 + r() * 0.03;
    const g = c.createRadialGradient(cx, cy, 20, cx, cy, 900);
    g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.30)`);
    g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(cx, cy);
    c.lineTo(cx + Math.cos(a - half) * 1100, cy + Math.sin(a - half) * 1100);
    c.lineTo(cx + Math.cos(a + half) * 1100, cy + Math.sin(a + half) * 1100);
    c.closePath();
    c.fill();
  }
  const core = c.createRadialGradient(cx, cy, 0, cx, cy, 420);
  core.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.55)`);
  core.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
  c.fillStyle = core;
  c.fillRect(0, 0, W, H);
  c.restore();
}

function motes(c, rgb, count, seed, down) {
  const r = rnd(seed);
  c.save();
  for (let i = 0; i < count; i++) {
    const x = r() * W;
    const y = 90 + r() * 760;
    const s = 1 + r() * 3.2;
    c.globalAlpha = 0.25 + r() * 0.6;
    c.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
    if (down) {
      c.beginPath();
      c.ellipse(x, y, s, s * 1.6, 0.5, 0, Math.PI * 2);
      c.fill();
    } else {
      c.beginPath();
      c.moveTo(x, y - s * 2);
      c.lineTo(x + s * 0.7, y);
      c.lineTo(x, y + s * 2);
      c.lineTo(x - s * 0.7, y);
      c.closePath();
      c.fill();
    }
  }
  c.restore();
}

function cracks(c, seed) {
  const r = rnd(seed);
  c.save();
  c.strokeStyle = 'rgba(0,0,0,0.55)';
  c.lineCap = 'round';
  for (let k = 0; k < 5; k++) {
    let x = 60 + r() * (W - 120);
    let y = 0;
    c.lineWidth = 2 + r() * 2.5;
    c.beginPath();
    c.moveTo(x, y);
    const len = 160 + r() * 260;
    for (let s = 0; s < 9; s++) {
      x += (r() - 0.5) * 60;
      y += len / 9;
      c.lineTo(x, y);
    }
    c.stroke();
  }
  c.restore();
}

function vignette(c, strength) {
  const g = c.createRadialGradient(W / 2, H * 0.46, H * 0.28, W / 2, H * 0.46, H * 0.78);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
}

function goldGradient(c, x0, y0, x1, y1, stops) {
  const g = c.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, stops[0]);
  g.addColorStop(0.5, stops[1]);
  g.addColorStop(1, stops[2]);
  return g;
}

function title(c, text, theme, cy, win) {
  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const px = fitText(c, text, TITLE_FONT, W - 140, 142, 80);
  c.font = TITLE_FONT(px);
  c.shadowColor = win ? 'rgba(255,190,60,0.75)' : 'rgba(220,40,40,0.7)';
  c.shadowBlur = 42;
  c.lineWidth = 12;
  c.strokeStyle = theme.titleStroke;
  c.lineJoin = 'round';
  c.strokeText(text, W / 2, cy);
  c.shadowBlur = 0;
  c.fillStyle = goldGradient(c, 0, cy - px / 2, 0, cy + px / 2, theme.title);
  c.fillText(text, W / 2, cy);
  c.restore();
}

function ribbonRule(c, theme, y, label) {
  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = LABEL_FONT(26);
  const tw = Math.min(c.measureText(label).width, W - 300);
  const half = tw / 2 + 44;
  c.strokeStyle = theme.accentDim;
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(70, y);
  c.lineTo(W / 2 - half, y);
  c.moveTo(W / 2 + half, y);
  c.lineTo(W - 70, y);
  c.stroke();
  for (const sx of [W / 2 - half, W / 2 + half]) {
    c.fillStyle = theme.accent;
    c.beginPath();
    c.moveTo(sx, y - 6);
    c.lineTo(sx + 6, y);
    c.lineTo(sx, y + 6);
    c.lineTo(sx - 6, y);
    c.closePath();
    c.fill();
  }
  const px = fitText(c, label, LABEL_FONT, W - 300, 26, 16);
  c.font = LABEL_FONT(px);
  const bw = c.measureText(label).width + 44;
  rr(c, W / 2 - bw / 2, y - 24, bw, 48, 24);
  c.fillStyle = 'rgba(6,3,2,0.66)';
  c.fill();
  c.lineWidth = 1.5;
  c.strokeStyle = theme.accentDim;
  c.stroke();
  c.fillStyle = theme.sub;
  c.fillText(label, W / 2, y + 1);
  c.restore();
}

function coin(c, x, y, r, theme) {
  c.save();
  const g = c.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, '#fff3b0');
  g.addColorStop(1, '#c78a12');
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = '#7a4d05';
  c.stroke();
  c.fillStyle = '#7a4d05';
  c.font = LABEL_FONT(Math.round(r * 1.1));
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('Z', x, y + 1);
  c.restore();
  void theme;
}

function star(c, x, y, r, color) {
  c.save();
  c.fillStyle = color;
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    c.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  c.closePath();
  c.fill();
  c.restore();
}

function skull(c, x, y, r, color) {
  c.save();
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y - r * 0.15, r * 0.82, Math.PI, 0);
  c.lineTo(x + r * 0.55, y + r * 0.55);
  c.lineTo(x - r * 0.55, y + r * 0.55);
  c.closePath();
  c.fill();
  c.fillStyle = 'rgba(0,0,0,0.85)';
  c.beginPath();
  c.arc(x - r * 0.32, y - r * 0.1, r * 0.2, 0, Math.PI * 2);
  c.arc(x + r * 0.32, y - r * 0.1, r * 0.2, 0, Math.PI * 2);
  c.fill();
  c.fillRect(x - r * 0.12, y + r * 0.2, r * 0.24, r * 0.22);
  c.restore();
}

function tile(c, theme, x, y, w, h, label, value, draw) {
  c.save();
  rr(c, x, y, w, h, 18);
  c.fillStyle = theme.chip;
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = theme.accentDim;
  c.stroke();
  draw(c, x + 44, y + h / 2);
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillStyle = theme.sub;
  c.font = LABEL_FONT(17);
  c.fillText(label, x + 84, y + h / 2 - 22);
  c.fillStyle = theme.text;
  const px = fitText(c, value, LABEL_FONT, w - 100, 38, 20);
  c.font = LABEL_FONT(px);
  c.fillText(value, x + 84, y + h / 2 + 14);
  c.restore();
}

function chips(c, theme, items, x, y, maxW, maxRows) {
  c.save();
  c.font = LABEL_FONT(20);
  c.textBaseline = 'middle';
  let cx = x;
  let cy = y;
  let rows = 1;
  let drawn = 0;
  for (const item of items) {
    const label = item.length > 26 ? `${item.slice(0, 25)}…` : item;
    const w = c.measureText(label).width + 36;
    if (cx + w > x + maxW) {
      if (rows >= maxRows) break;
      rows += 1;
      cx = x;
      cy += 46;
    }
    rr(c, cx, cy, w, 36, 18);
    c.fillStyle = theme.chip;
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = theme.accentDim;
    c.stroke();
    c.fillStyle = theme.text;
    c.textAlign = 'left';
    c.fillText(label, cx + 18, cy + 19);
    cx += w + 10;
    drawn += 1;
  }
  if (drawn < items.length) {
    c.fillStyle = theme.sub;
    c.font = LABEL_FONT(18);
    c.fillText(`+${items.length - drawn} more`, cx + 4, cy + 19);
  }
  c.restore();
}

function medal(c, theme, cx, cy, text, win) {
  c.save();
  const r = 62;
  c.shadowColor = win ? 'rgba(255,190,60,0.8)' : 'rgba(200,40,40,0.7)';
  c.shadowBlur = 24;
  const g = c.createRadialGradient(cx - 18, cy - 20, 8, cx, cy, r);
  g.addColorStop(0, win ? '#ffeaa0' : '#f2a3a0');
  g.addColorStop(0.6, win ? '#d9a02c' : '#a8363a');
  g.addColorStop(1, win ? '#7a4d05' : '#4a0f14');
  c.fillStyle = g;
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
  c.shadowBlur = 0;
  c.lineWidth = 5;
  c.strokeStyle = win ? '#fff1b8' : '#f1b3ae';
  c.stroke();
  c.lineWidth = 2;
  c.strokeStyle = 'rgba(0,0,0,0.45)';
  c.beginPath();
  c.arc(cx, cy, r - 12, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = win ? '#3a2100' : '#1a0003';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const px = fitText(c, text, TITLE_FONT, r * 1.3, 58, 22);
  c.font = TITLE_FONT(px);
  c.fillText(text, cx, cy + 2);
  c.restore();
}

function classLabel(p) {
  const raw = String(p.classId || '').replace(/_/g, ' ').trim();
  return raw ? raw.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase()) : '';
}

async function partyArt(p) {
  try {
    const pr = require('../meta/profileCardRenderer');
    const key = String(p.classId || '').toUpperCase();
    const list = (pr.CLASS_SPRITE_SETS && (pr.CLASS_SPRITE_SETS[key] || pr.CLASS_SPRITE_SETS.FIGHTER)) || [];
    const file = list.length ? list[Math.max(0, Math.floor(Number(p.spriteIndex) || 0)) % list.length] : null;
    if (!file) return null;
    for (const dir of [path.join(RPGASSET, 'characters', 'clean'), path.join(RPGASSET, 'characters')]) {
      if (fs.existsSync(path.join(dir, file))) return { dir, file };
    }
  } catch (e) { /* none */ }
  return null;
}

async function enemyArt(enemy) {
  try {
    const scene = require('../adventures/abyssScene');
    if (enemy.species) {
      const sp = await scene.resolveSummonArt(enemy.species);
      if (sp) return sp;
    }
    // same name / level / index rules the Go combat renderer uses, so the card shows the enemy the fight showed
    const same = facing.resolveEnemyArtLikeCombat({ name: enemy.name, level: enemy.level, spriteIndex: enemy.spriteIndex, position: enemy.position, isBoss: enemy.isBoss });
    if (same) return same;
    return scene.resolveEnemyArt(enemy.entity || { name: enemy.name, spriteIndex: enemy.spriteIndex, isBoss: enemy.isBoss, bossId: enemy.bossId }) || null;
  } catch (e) { return null; }
}

function grayAndDim(layer, amount) {
  const c = layer.getContext('2d');
  c.save();
  c.globalCompositeOperation = 'source-atop';
  c.globalAlpha = amount == null ? 0.85 : amount;
  c.fillStyle = '#4a4a52';
  c.fillRect(0, 0, layer.width, layer.height);
  c.restore();
}

async function drawActor(c, art, cx, gy, h, opts = {}) {
  if (!art) return null;
  const scene = require('../adventures/abyssScene');
  const layer = createCanvas(W, H);
  const lc = layer.getContext('2d');
  const d = await scene.drawActorGrounded(lc, art, cx, gy, h, { flip: !!opts.flip, shadowBoost: 1.6, shadowRyMin: 12, shadowWide: true, pixelSnap: false });
  if (opts.gray) grayAndDim(layer, typeof opts.gray === 'number' ? opts.gray : undefined);
  c.save();
  c.globalAlpha = opts.alpha == null ? 1 : opts.alpha;
  if (opts.fallen) {
    // knocked down: pivot on the feet and lay the sprite on the ground
    c.translate(cx, gy);
    c.rotate(-(opts.fallen) * (Math.PI / 2));
    c.translate(-cx, -gy);
  }
  c.drawImage(layer, 0, 0);
  c.restore();
  return d;
}

async function coreOrb(c, lead, cx, cy, r) {
  try {
    const { coreSpriteFor } = require('./combatImageGenerator');
    if (typeof coreSpriteFor !== 'function') return;
    const s = coreSpriteFor(lead);
    if (!s || !s.sprite) return;
    const img = await loadImage(Buffer.from(s.sprite, 'base64'));
    const glow = s.glow || [180, 140, 255];
    c.save();
    c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(cx, cy, 2, cx, cy, r * 1.6);
    g.addColorStop(0, `rgba(${glow[0]},${glow[1]},${glow[2]},0.55)`);
    g.addColorStop(1, `rgba(${glow[0]},${glow[1]},${glow[2]},0)`);
    c.fillStyle = g;
    c.fillRect(cx - r * 2, cy - r * 2, r * 4, r * 4);
    c.restore();
    c.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  } catch (e) { /* cosmetic */ }
}

function ground(c, theme, cx, gy, rx, win) {
  c.save();
  const g = c.createRadialGradient(cx, gy, 6, cx, gy, rx);
  g.addColorStop(0, win ? 'rgba(255,214,120,0.40)' : 'rgba(180,30,40,0.38)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.beginPath();
  c.ellipse(cx, gy, rx, rx * 0.2, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
  void theme;
}

function coinText(n) {
  const { gold: g, silver: sv, bronze: b } = require('../economy/economy').splitCoins(n);
  const parts = [];
  if (g) parts.push(`${g.toLocaleString('en-US')}g`);
  if (sv) parts.push(`${sv}s`);
  if (b || !parts.length) parts.push(`${b}b`);
  return parts.join(' ');
}

async function renderEndCard(o = {}) {
  ensureFonts();
  const win = !!o.victory;
  const T = win ? THEME.win : THEME.lose;
  const party = (Array.isArray(o.party) ? o.party : []).slice(0, 4);
  const lead = party[0] || {};
  const enemy = o.enemy || {};
  const seed = hash(`${enemy.name || ''}${lead.name || ''}${o.floor || 0}${o.rank || ''}`);
  const cv = createCanvas(W, H);
  const c = cv.getContext('2d');

  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, T.sky[0]);
  g.addColorStop(1, T.sky[1]);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // Stage: the fight's own room at one uniform scale, with the standing line (row 0 of the ground map) landing on STAGE_FEET.
  const STAGE_SCALE = 1.1;
  const STAGE_FEET = 640;
  const bgRes = await backgroundFor(o.background);
  const gm = groundMap();
  const gmEntry = (gm.backgrounds && gm.backgrounds[bgRes.name]) || {};
  const def = gm.defaults || {};
  const cw = (gm.canvas && gm.canvas.w) || 1024;
  const baseRow = ((gmEntry.playerRows || def.playerRows || [440])[0]) || 440;
  const offX = (W - cw * STAGE_SCALE) / 2;
  const offY = STAGE_FEET - baseRow * STAGE_SCALE;
  const mapX = (x) => x * STAGE_SCALE + offX;
  const mapY = (y) => STAGE_FEET + (y - baseRow) * STAGE_SCALE;
  if (bgRes.img) {
    const iw = bgRes.img.width, ih = bgRes.img.height;
    const ds = (cw * STAGE_SCALE) / iw;            // same cover rule as combat: scale to the 1024-wide canvas
    const dh = ih * ds;
    c.save();
    // sky above the room: stretch the top edge so there is no seam under the title
    if (offY > 0) c.drawImage(bgRes.img, 0, 0, iw, 2, offX, 0, iw * ds, offY + 2);
    c.drawImage(bgRes.img, offX, offY, iw * ds, dh);
    c.restore();
    c.fillStyle = 'rgba(0,0,0,0.22)';          // combat lays a dark overlay on the room too
    c.fillRect(0, 0, W, offY + dh);
    if (!win) desaturate(c, 0, 0, W, H, 0.8);
  }
  c.fillStyle = T.wash;
  c.fillRect(0, 0, W, H);
  const fade = c.createLinearGradient(0, 0, 0, H);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(0.46, 'rgba(0,0,0,0)');
  fade.addColorStop(0.78, T.sky[1]);
  fade.addColorStop(1, T.sky[1]);
  c.fillStyle = fade;
  c.fillRect(0, 0, W, H);

  if (win) { c.save(); c.globalAlpha = 0.5; sunburst(c, W / 2, 470, T.rays, seed); c.restore(); }
  else {
    const low = c.createRadialGradient(W / 2, 760, 20, W / 2, 760, 520);
    low.addColorStop(0, 'rgba(200,40,50,0.45)');
    low.addColorStop(1, 'rgba(200,40,50,0)');
    c.fillStyle = low;
    c.fillRect(0, 0, W, H);
  }
  motes(c, T.rays, win ? 70 : 90, seed ^ 0x9e37, !win);
  if (!win) cracks(c, seed ^ 0x51);
  vignette(c, win ? 0.6 : 0.78);

  const enemyName = String(enemy.name || '').trim();
  const earth = await Promise.all(party.slice(0, 3).map(partyArt));
  const enemyImg = enemyName || enemy.species ? await enemyArt(enemy) : null;
  const pRows = (gmEntry.playerRows || def.playerRows || [440, 390, 340]).slice(0, 3);
  const eRows = (gmEntry.enemyRows || def.enemyRows || [440, 390, 340]);
  const pZone = (gmEntry.formation && gmEntry.formation.playerZone) || { x0: 160, x1: 470 };
  const eZone = (gmEntry.formation && gmEntry.formation.enemyZone) || { x0: 620, x1: 950 };
  const nP = Math.min(3, party.length);
  const pHeight = nP === 1 ? 340 : nP === 2 ? 310 : 280;
  const eHeight = enemy.isBoss ? 430 : 300;
  const ex = mapX((eZone.x0 + eZone.x1) / 2);
  const eFeet = mapY(eRows[0]);
  const eFlip = !!(enemyImg && enemyImg.file && facing.flipForEnemy(enemyImg.file));
  const pFlip = (art) => !!(art && art.file && facing.flipForPlayer(art.file));

  // party slots: evenly spaced around the player zone centre (170px apart, zigzag rows), drawn back-to-front
  const SPACING = 170;
  const zoneMid = mapX((pZone.x0 + pZone.x1) / 2);
  const midX = Math.max(150 + ((nP - 1) * SPACING) / 2, Math.min(560, zoneMid));
  const slots = [];
  for (let i = 0; i < nP; i++) {
    slots.push({ i, x: midX + (i - (nP - 1) / 2) * SPACING, y: mapY(pRows[i % 2 === 0 ? 0 : Math.min(1, pRows.length - 1)]) + (i % 2 === 0 ? 0 : -6) });
  }
  slots.sort((a2, b2) => a2.y - b2.y);

  if (win) {
    if (enemyImg) {
      ground(c, T, ex, eFeet, 170, false);
      await drawActor(c, enemyImg, ex, eFeet, eHeight * 0.85, { flip: eFlip, gray: true, alpha: 0.42, fallen: 0.0 });
    }
    for (const sl of slots) {
      ground(c, T, sl.x, sl.y, 170, true);
      await drawActor(c, earth[sl.i], sl.x, sl.y, pHeight, { flip: pFlip(earth[sl.i]) });
    }
    if (lead && lead.hasCore !== false && slots.length) {
      const front = slots.find((q) => q.i === 0) || slots[0];
      await coreOrb(c, o.leadEntity, front.x + 10, front.y - pHeight - 30, 32);
    }
  } else {
    ground(c, T, ex, eFeet, 250, false);
    if (enemyImg) await drawActor(c, enemyImg, ex, eFeet, eHeight * 1.2, { flip: eFlip });
    for (const sl of slots) {
      const hh = pHeight * 0.9;
      // the sprite pivots on its feet and falls to the left, so shift the pivot right to keep the body in frame
      await drawActor(c, earth[sl.i], sl.x + hh * 0.45, sl.y, hh, { flip: pFlip(earth[sl.i]), gray: 0.45, alpha: 0.95, fallen: 0.94 });
    }
    if (slots.length) skull(c, slots[0].x, slots[0].y - 120, 26, 'rgba(255,220,215,0.55)');
  }

  const heading = win ? 'VICTORY' : 'DEFEATED';
  title(c, heading, T, 148, win);

  let sub;
  if (win) {
    if (o.floor > 0) sub = `FLOOR ${o.floor} CLEARED`;
    else if (enemyName) sub = `${enemyName.toUpperCase()} HAS FALLEN`;
    else sub = 'THE FIELD IS YOURS';
  } else {
    sub = enemyName ? `SLAIN BY ${enemyName.toUpperCase()}` : 'THE DUNGEON KEEPS ITS DEAD';
  }
  ribbonRule(c, T, 262, sub);

  const px = 40;
  const py = 760;
  const pw = W - 80;
  const ph = 400;
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.7)';
  c.shadowBlur = 30;
  rr(c, px, py, pw, ph, 26);
  c.fillStyle = T.panel;
  c.fill();
  c.restore();
  c.save();
  rr(c, px, py, pw, ph, 26);
  c.lineWidth = 3;
  c.strokeStyle = T.panelEdge;
  c.stroke();
  rr(c, px + 8, py + 8, pw - 16, ph - 16, 20);
  c.lineWidth = 1;
  c.strokeStyle = 'rgba(255,255,255,0.12)';
  c.stroke();
  c.restore();

  const medalText = win ? String(o.rank || '').toUpperCase().slice(0, 3) : (lead.level > 0 ? `LV${lead.level}` : '');
  if (medalText) medal(c, T, W - 112, py - 8, medalText, win);

  const tw = (pw - 60 - 20 * 2) / 3;
  const ty = py + 62;
  const gold = Math.floor(Number(o.gold) || 0);
  const xp = Math.floor(Number(o.xp) || 0);
  tile(c, T, px + 30, ty, tw, 100, win ? 'COINS EARNED' : 'COINS LOST', win ? `+${coinText(gold)}` : '0', (cc, x, y) => coin(cc, x, y, 24, T));
  tile(c, T, px + 30 + tw + 20, ty, tw, 100, 'EXPERIENCE', win ? `+${xp.toLocaleString('en-US')}` : '0', (cc, x, y) => star(cc, x, y, 26, T.accent));
  const third = win
    ? (o.floor > 0 ? ['DEPTH', `FLOOR ${o.floor}`] : ['RANK', `${String(o.rank || '-').toUpperCase()}-RANK`])
    : (o.floor > 0 ? ['FELL ON', `FLOOR ${o.floor}`] : ['FELL AT', lead.level > 0 ? `LEVEL ${lead.level}` : 'UNKNOWN']);
  tile(c, T, px + 30 + (tw + 20) * 2, ty, tw - 56, 100, third[0], third[1], (cc, x, y) => (win ? star(cc, x, y, 22, T.sub) : skull(cc, x, y, 22, T.sub)));

  c.save();
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillStyle = T.sub;
  c.font = LABEL_FONT(18);
  c.fillText(win ? 'SPOILS' : 'RECOVERED', px + 36, py + 196);
  c.restore();
  const items = String(o.items || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (win && items.length) chips(c, T, items, px + 36, py + 216, pw - 72, 2);
  else {
    c.save();
    c.fillStyle = T.text;
    c.globalAlpha = 0.8;
    c.font = BODY_FONT(26);
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(win ? 'No spoils this time.' : 'Nothing of value.', px + 36, py + 236);
    c.restore();
  }

  const names = party.map((p) => `${p.name}${classLabel(p) ? ` · ${classLabel(p)}` : ''}${p.level ? ` Lv${p.level}` : ''}`);
  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = T.text;
  c.globalAlpha = 0.95;
  const line = names.join('   •   ');
  const lp = fitText(c, line, LABEL_FONT, pw - 120, 22, 13);
  c.font = LABEL_FONT(lp);
  c.fillText(line, W / 2, py + ph - 66);
  c.fillStyle = T.sub;
  c.globalAlpha = 0.9;
  c.font = BODY_FONT(24);
  const cap = String(o.caption || '').trim() || (win ? 'the songs will remember this' : 'the dungeon keeps its dead');
  c.fillText(cap, W / 2, py + ph - 30);
  c.restore();

  return cv.toBuffer('image/jpeg', { quality: 0.9 });
}

module.exports = { renderEndCard, ensureFonts };
