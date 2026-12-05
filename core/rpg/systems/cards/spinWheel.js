'use strict';
const { createCanvas, loadImage } = require('canvas');
const axios = require('axios');
const sharp = require('sharp');
const { spawn } = require('child_process');
const path = require('path');
const { encode } = require('../../../games/clipEncode');

const S = 560;
const FPS = 20;
const SPIN_FRAMES = 62;
const HOLD_FRAMES = 30;
const ENC = { preset: 'ultrafast', timeoutMs: 120000 };
const UI = '"Poppins","DejaVu Sans",sans-serif';
const TIER_COL = { '5': '#38bdf8', '6': '#f5b301' };
const TAU = Math.PI * 2;

const artCache = new Map();
const tintCache = new Map();
let crownImg = null;

async function loadCrown() {
  if (!crownImg) crownImg = await loadImage(path.join(__dirname, '../../../../assets/spin/crown.png'));
  return crownImg;
}

function tinted(img, color, size) {
  const key = `${color}${size}`;
  if (tintCache.has(key)) return tintCache.get(key);
  const cv = createCanvas(size, size);
  const c = cv.getContext('2d');
  c.drawImage(img, 0, 0, size, size);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = color;
  c.fillRect(0, 0, size, size);
  tintCache.set(key, cv);
  return cv;
}

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 4);
const back = (t) => { t = clamp(t); const k = 1.70158; return 1 + (k + 1) * Math.pow(t - 1, 3) + k * Math.pow(t - 1, 2); };
const rainbow = (t, o = 0, l = 62) => `hsl(${((t * 220 + o) % 360 + 360) % 360},100%,${l}%)`;

function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function firstFrame(buf) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.env.FFMPEG_PATH || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1']);
    const out = [];
    p.stdout.on('data', (d) => out.push(d));
    p.stdin.on('error', () => {});
    p.on('error', reject);
    p.on('exit', (c) => (c === 0 && out.length ? resolve(Buffer.concat(out)) : reject(new Error('ffmpeg ' + c))));
    p.stdin.end(buf);
  });
}

async function fetchArt(card) {
  if (!card) return null;
  if (artCache.has(card.id)) return artCache.get(card.id);
  let img = null;
  try {
    const res = await axios.get(card.imageUrl, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } });
    const buf = Buffer.from(res.data);
    let png;
    try { png = await sharp(buf, { animated: false }).png().toBuffer(); } catch (e) { png = await firstFrame(buf); }
    img = await loadImage(png);
  } catch (e) {
    console.error('[spinWheel] art failed for', card.id, e && e.message);
  }
  if (img) artCache.set(card.id, img);
  return img;
}

function layout(cardIds, total = 20) {
  const n = Math.max(total, cardIds.length + 1);
  const slots = [];
  let ci = 0;
  let ni = 0;
  for (let i = 0; i < n; i++) {
    const isCard = Math.floor(((i + 1) * cardIds.length) / n) > Math.floor((i * cardIds.length) / n);
    slots.push(isCard ? { kind: 'card', id: cardIds[ci++] } : { kind: 'null', n: ni++ });
  }
  return slots;
}

function cover(c, img, x, y, w, h) {
  const r = Math.max(w / img.width, h / img.height);
  const sw = w / r;
  const sh = h / r;
  c.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

function rrect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function star(c, x, y, r, rot = 0) {
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = rot + (i * Math.PI) / 4;
    const rr = i % 2 ? r * 0.28 : r;
    c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.closePath();
  c.fill();
}

function drawWheel(slots, cards, arts, crown) {
  const SEG = TAU / slots.length;
  const D = 500;
  const cv = createCanvas(D, D);
  const c = cv.getContext('2d');
  const R = D / 2 - 6;
  c.translate(D / 2, D / 2);
  slots.forEach((slot, i) => {
    const a0 = -Math.PI / 2 + i * SEG;
    const a1 = a0 + SEG;
    const card = slot.kind === 'card' ? cards[slot.id] : null;
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, R, a0, a1);
    c.closePath();
    if (card) {
      const t6 = String(card.tier) === '6';
      const g = c.createRadialGradient(0, 0, 40, 0, 0, R);
      g.addColorStop(0, t6 ? '#5a3a05' : '#0e3a55');
      g.addColorStop(1, t6 ? '#1d1202' : '#06151f');
      c.fillStyle = g;
    } else {
      c.fillStyle = i % 2 ? '#171b28' : '#1f2434';
    }
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#05070c';
    c.stroke();
    const mid = a0 + SEG / 2;
    c.save();
    c.rotate(mid);
    if (card) {
      const col = TIER_COL[String(card.tier)] || '#fff';
      const bx = R * 0.5;
      const bw = R * 0.42;
      const bh = 62;
      c.save();
      c.shadowColor = col;
      c.shadowBlur = 14;
      rrect(c, bx, -bh / 2, bw, bh, 6);
      c.fillStyle = '#10151f';
      c.fill();
      c.restore();
      c.save();
      rrect(c, bx, -bh / 2, bw, bh, 6);
      c.clip();
      const img = arts[slot.id];
      if (img) {
        c.save();
        c.translate(bx + bw / 2, 0);
        c.rotate(Math.PI / 2);
        cover(c, img, -bh / 2, -bw / 2, bh, bw);
        c.restore();
      } else {
        c.fillStyle = '#10151f';
        c.fillRect(bx, -bh / 2, bw, bh);
        c.fillStyle = col;
        c.font = `bold 13px ${UI}`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(String(card.cardName).split(' ')[0].slice(0, 9), bx + bw / 2, 0);
      }
      c.restore();
      c.lineWidth = 3;
      c.strokeStyle = col;
      rrect(c, bx, -bh / 2, bw, bh, 6);
      c.stroke();
      if (String(card.tier) === '6' && crown) c.drawImage(tinted(crown, '#ffd84a', 24), R - 30, -12, 24, 24);
      else {
        c.fillStyle = col;
        star(c, R - 17, 0, 9, 0);
      }
    } else {
      c.strokeStyle = '#4b5565';
      c.lineWidth = 6;
      c.lineCap = 'round';
      const cx = R * 0.7;
      c.beginPath();
      c.moveTo(cx - 12, -12);
      c.lineTo(cx + 12, 12);
      c.moveTo(cx + 12, -12);
      c.lineTo(cx - 12, 12);
      c.stroke();
    }
    c.restore();
  });
  c.beginPath();
  c.arc(0, 0, R, 0, TAU);
  c.lineWidth = 10;
  c.strokeStyle = '#f5b301';
  c.stroke();
  c.lineWidth = 2;
  c.strokeStyle = '#fff3b0';
  c.beginPath();
  c.arc(0, 0, R - 6, 0, TAU);
  c.stroke();
  const hub = c.createRadialGradient(-10, -10, 4, 0, 0, 48);
  hub.addColorStop(0, '#fff3b0');
  hub.addColorStop(1, '#b8860b');
  c.beginPath();
  c.arc(0, 0, 46, 0, TAU);
  c.fillStyle = hub;
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = '#05070c';
  c.stroke();
  c.fillStyle = '#7a4f00';
  star(c, 0, 0, 24, Math.PI / 8);
  return cv;
}

function pointer(c, x, y, flick = 0) {
  c.save();
  c.translate(x, y - 10);
  c.rotate(-flick);
  c.shadowColor = '#ef4444';
  c.shadowBlur = 18;
  c.beginPath();
  c.moveTo(-19, -22);
  c.lineTo(19, -22);
  c.lineTo(0, 44);
  c.closePath();
  c.fillStyle = '#ef4444';
  c.fill();
  c.shadowBlur = 0;
  c.lineWidth = 4;
  c.strokeStyle = '#fff';
  c.stroke();
  c.beginPath();
  c.arc(0, -12, 5, 0, TAU);
  c.fillStyle = '#fff';
  c.fill();
  c.restore();
}

function makeStars(n, seed) {
  const r = rngOf(seed);
  return Array.from({ length: n }, () => ({ x: r() * S, y: r() * S, s: 1 + r() * 2.4, p: r() * TAU, v: 0.6 + r() * 1.8 }));
}

function backdrop(c, t, stars, hue = 230) {
  const g = c.createRadialGradient(S / 2, S / 2, 30, S / 2, S / 2, S * 0.78);
  g.addColorStop(0, `hsl(${hue},45%,17%)`);
  g.addColorStop(1, '#04050b');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  c.save();
  c.translate(S / 2, S / 2 + 20);
  c.rotate(t * 0.3);
  for (let i = 0; i < 12; i++) {
    c.rotate(TAU / 12);
    c.fillStyle = `hsla(${(hue + i * 12) % 360},90%,60%,0.05)`;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(520, -38);
    c.lineTo(520, 38);
    c.closePath();
    c.fill();
  }
  c.restore();
  c.fillStyle = '#fff';
  for (const s of stars) {
    c.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(t * s.v + s.p));
    c.fillRect(s.x, (s.y + t * 6 * s.v) % S, s.s, s.s);
  }
  c.globalAlpha = 1;
}

function bulbs(c, cx, cy, R, f, fast) {
  const n = 28;
  const step = fast ? 2 : 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU - Math.PI / 2;
    const on = (Math.floor(f / step) + i) % 2 === 0;
    c.fillStyle = on ? '#fff7c2' : '#7a5d12';
    c.shadowColor = on ? '#ffd84a' : 'transparent';
    c.shadowBlur = on ? 14 : 0;
    c.beginPath();
    c.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, on ? 5 : 3.6, 0, TAU);
    c.fill();
  }
  c.shadowBlur = 0;
}

function title(c, text, y, size, fill, stroke, x = S / 2) {
  c.font = `bold ${size}px ${UI}`;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.lineJoin = 'round';
  c.lineWidth = Math.max(5, size / 6);
  c.strokeStyle = stroke;
  c.strokeText(text, x, y);
  c.fillStyle = fill;
  c.fillText(text, x, y);
}

function burst(seed, n, speed, life) {
  const r = rngOf(seed);
  return Array.from({ length: n }, () => {
    const a = r() * TAU;
    const v = speed * (0.4 + r());
    return { a, v, s: 3 + r() * 5, l: life * (0.6 + r() * 0.6), h: r() * 360, g: 160 + r() * 120, rot: r() * TAU };
  });
}

function drawBurst(c, list, x, y, t, cols) {
  if (t < 0) return;
  for (const p of list) {
    if (t > p.l) continue;
    const k = t / p.l;
    const px = x + Math.cos(p.a) * p.v * t;
    const py = y + Math.sin(p.a) * p.v * t + 0.5 * p.g * t * t;
    c.globalAlpha = 1 - k;
    c.fillStyle = cols ? cols[Math.floor(p.h) % cols.length] : `hsl(${p.h},100%,65%)`;
    star(c, px, py, p.s * (1 - k * 0.4), p.rot + t * 6);
  }
  c.globalAlpha = 1;
}

function confetti(c, n, seed, t, cols) {
  const r = rngOf(seed);
  for (let i = 0; i < n; i++) {
    const x0 = r() * S;
    const v = 90 + r() * 200;
    const w = 5 + r() * 7;
    const sw = r() * 6;
    const rt = r() * 6;
    const y = ((-r() * S + v * t) % (S + 60)) - 20;
    c.save();
    c.translate(x0 + Math.sin(t * 3 + sw) * 24, y);
    c.rotate(rt + t * 5);
    c.fillStyle = cols[i % cols.length];
    c.fillRect(-w / 2, -w / 4, w, w / 2);
    c.restore();
  }
}

async function loadArts(cards, ids) {
  const arts = {};
  await Promise.all(ids.map(async (id) => { arts[id] = await fetchArt(cards[id]); }));
  return arts;
}

function cardFace(c, w, h, art, col, card, glow) {
  c.save();
  c.shadowColor = col;
  c.shadowBlur = glow;
  rrect(c, -w / 2, -h / 2, w, h, 14);
  c.fillStyle = '#10151f';
  c.fill();
  c.restore();
  c.save();
  rrect(c, -w / 2, -h / 2, w, h, 14);
  c.clip();
  if (art) cover(c, art, -w / 2, -h / 2, w, h);
  else {
    c.fillStyle = col;
    c.globalAlpha = 0.18;
    c.fillRect(-w / 2, -h / 2, w, h);
    c.globalAlpha = 1;
    c.font = `bold ${Math.max(8, Math.round(w / 8))}px ${UI}`;
    c.textAlign = 'center';
    c.fillStyle = '#fff';
    c.fillText(String(card.cardName).slice(0, 14), 0, 0);
  }
  c.restore();
  c.lineWidth = 6;
  c.strokeStyle = col;
  rrect(c, -w / 2, -h / 2, w, h, 14);
  c.stroke();
}

async function spinClip({ cardIds, cards, target, slotCount }) {
  const slots = layout(cardIds, slotCount);
  const SEG = TAU / slots.length;
  const arts = await loadArts(cards, cardIds);
  const crown = await loadCrown();
  const wheel = drawWheel(slots, cards, arts, crown);
  const idx = target.kind === 'card'
    ? slots.findIndex((s) => s.kind === 'card' && s.id === target.id)
    : slots.findIndex((s) => s.kind === 'null' && s.n === target.n);
  const jitter = (((idx * 7919) % 100) / 100 - 0.5) * SEG * 0.5;
  const finalRot = TAU * 7 - (idx + 0.5) * SEG + jitter;
  const winCard = target.kind === 'card' ? cards[target.id] : null;
  const winArt = winCard ? arts[target.id] : null;
  const col = winCard ? (TIER_COL[String(winCard.tier)] || '#fff') : '#94a3b8';
  const cols = winCard ? (String(winCard.tier) === '6' ? ['#f5b301', '#fff3b0', '#ff7a18', '#ffffff'] : ['#38bdf8', '#a5f3fc', '#ffffff', '#818cf8']) : ['#64748b', '#94a3b8'];
  const stars = makeStars(60, 7);
  const sparks = burst(11, 46, 260, 1.4);
  const cv = createCanvas(S, S);
  const c = cv.getContext('2d');
  const total = SPIN_FRAMES + HOLD_FRAMES;
  const complete = cardIds.every((id) => arts[id]);
  const cx = S / 2;
  const cy = S / 2 + 26;
  const R = 250;
  const frames = function* () {
    for (let f = 0; f < total; f++) {
      const t = f / FPS;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      backdrop(c, t, stars, winCard && f >= SPIN_FRAMES ? (String(winCard.tier) === '6' ? 40 : 200) : 235);
      const sp = clamp(f / SPIN_FRAMES);
      const rot = finalRot * easeOut(sp);
      const prev = finalRot * easeOut(clamp((f - 1) / SPIN_FRAMES));
      const speed = Math.abs(rot - prev);
      const landed = f >= SPIN_FRAMES;
      const lk = landed ? (f - SPIN_FRAMES) / FPS : 0;
      const shake = landed && lk < 0.4 ? Math.sin(lk * 90) * 7 * (1 - lk / 0.4) : 0;
      c.save();
      c.translate(shake, shake * 0.6);
      for (let g = 2; g >= 0; g--) {
        if (g > 0 && speed < 0.05) continue;
        c.save();
        c.translate(cx, cy);
        c.rotate(rot - g * speed * 0.7);
        c.globalAlpha = g === 0 ? 1 : 0.2;
        c.drawImage(wheel, -wheel.width / 2, -wheel.height / 2);
        c.restore();
      }
      c.globalAlpha = 1;
      bulbs(c, cx, cy, R + 6, f, !landed && speed > 0.05);
      const frac = ((rot / SEG) % 1 + 1) % 1;
      const flick = !landed && speed > 0.02 ? Math.max(0, 0.35 - frac) / 0.35 * 0.55 : 0;
      pointer(c, S / 2, 40, flick);
      c.restore();
      title(c, 'THE WHEEL', 24, 18, '#fff', '#05070c');
      if (!landed) {
        title(c, 'SPINNING...', S - 12, 20, '#fde68a', '#05070c');
      } else {
        const k = (f - SPIN_FRAMES) / HOLD_FRAMES;
        c.fillStyle = `rgba(2,3,8,${0.8 * clamp(k * 3)})`;
        c.fillRect(0, 0, S, S);
        if (winCard) {
          c.save();
          c.translate(S / 2, S / 2);
          c.rotate(lk * 0.5);
          for (let i = 0; i < 14; i++) {
            c.rotate(TAU / 14);
            c.fillStyle = col;
            c.globalAlpha = 0.12 * clamp(k * 3);
            c.beginPath();
            c.moveTo(0, 0);
            c.lineTo(520, -34);
            c.lineTo(520, 34);
            c.closePath();
            c.fill();
          }
          c.restore();
          c.globalAlpha = 1;
          const pop = back(k * 2.2);
          const flip = clamp(k * 3.2);
          const w = 230 * pop * Math.abs(Math.cos((1 - flip) * Math.PI / 2));
          const h = 320 * pop;
          c.save();
          c.translate(S / 2, S / 2 - 6 + Math.sin(t * 3) * 4);
          if (w > 2) cardFace(c, w, h, winArt, col, winCard, 46);
          c.restore();
          if (String(winCard.tier) === '6' && w > 2) {
            const cs = 78 * clamp(pop, 0, 1.1);
            c.save();
            c.shadowColor = '#f5b301';
            c.shadowBlur = 24;
            c.drawImage(tinted(crown, '#ffd84a', 128), S / 2 - cs / 2, S / 2 - 6 - h / 2 - cs * 0.62 + Math.sin(t * 4) * 4, cs, cs);
            c.restore();
          }
          drawBurst(c, sparks, S / 2, S / 2 - 6, lk, cols);
          confetti(c, 40, 99, lk, cols);
          const tp = clamp(back(k * 2.4), 0.2, 1.15);
          title(c, String(winCard.tier) === '6' ? 'JACKPOT!' : 'TIER 5 PULL!', 70, 46 * tp, col, '#05070c');
          title(c, String(winCard.cardName).slice(0, 26), S - 44, 28, '#fff', '#05070c');
        } else {
          drawBurst(c, sparks.slice(0, 16), S / 2, S / 2, lk, cols);
          const tp = clamp(back(k * 2.2), 0.2, 1.1);
          c.save();
          c.translate(S / 2, S / 2);
          c.scale(tp, tp);
          c.translate(-S / 2, -S / 2);
          title(c, 'NOTHING', S / 2 + 6, 70, '#94a3b8', '#05070c');
          title(c, 'the wheel gives nothing... this time', S / 2 + 52, 21, '#cbd5e1', '#05070c');
          c.restore();
          c.fillStyle = '#94a3b8';
          const r = rngOf(5);
          for (let i = 0; i < 26; i++) {
            const x = r() * S;
            const y = ((r() * S + lk * (40 + r() * 80)) % S);
            c.globalAlpha = 0.5;
            c.fillRect(x, y, 2, 7);
          }
          c.globalAlpha = 1;
        }
      }
      yield cv.toBuffer('raw');
    }
  };
  return { buf: await encode(frames, { W: S, H: S, FPS, crf: 26, prefix: 'spin', ...ENC }), complete };
}

async function chestClip({ card }) {
  const art = await fetchArt(card);
  const stars = makeStars(70, 3);
  const sparks = burst(21, 70, 300, 1.8);
  const coins = burst(31, 36, 220, 2.2);
  const cv = createCanvas(S, S);
  const c = cv.getContext('2d');
  const total = 100;
  const frames = function* () {
    for (let f = 0; f < total; f++) {
      const t = f / FPS;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      backdrop(c, t, stars, (t * 60) % 360);
      const open = clamp((f - 28) / 16);
      const rise = clamp((f - 46) / 34);
      const shake = f < 28 ? Math.sin(f * 2.2) * (2 + f / 4) : 0;
      if (open > 0) {
        c.save();
        c.translate(S / 2, S / 2 + 118);
        c.rotate(t * 0.55);
        for (let i = 0; i < 20; i++) {
          c.rotate(TAU / 20);
          c.fillStyle = rainbow(t, i * 18);
          c.globalAlpha = 0.34 * open;
          c.beginPath();
          c.moveTo(0, 0);
          c.lineTo(760, -58);
          c.lineTo(760, 58);
          c.closePath();
          c.fill();
        }
        c.restore();
        c.globalAlpha = 1;
        for (let r = 0; r < 3; r++) {
          const k = ((t - 1.2 + r * 0.35) % 1.05) / 1.05;
          if (k < 0 || t < 1.2) continue;
          c.strokeStyle = rainbow(t, r * 70);
          c.globalAlpha = (1 - k) * 0.7;
          c.lineWidth = 6;
          c.beginPath();
          c.arc(S / 2, S / 2 + 118, 40 + k * 300, 0, TAU);
          c.stroke();
        }
        c.globalAlpha = 1;
      }
      c.save();
      c.translate(S / 2 + shake, S / 2 + 122);
      const body = c.createLinearGradient(0, 0, 0, 112);
      body.addColorStop(0, '#9a5e25');
      body.addColorStop(1, '#5a3410');
      c.fillStyle = body;
      rrect(c, -112, 0, 224, 112, 12);
      c.fill();
      c.lineWidth = 6;
      c.strokeStyle = '#f5b301';
      c.stroke();
      c.fillStyle = '#f5b301';
      c.fillRect(-112, 40, 224, 8);
      c.fillRect(-16, 22, 32, 40);
      if (open > 0) {
        const gl = c.createRadialGradient(0, 0, 4, 0, 0, 150);
        gl.addColorStop(0, `rgba(255,255,255,${0.9 * open})`);
        gl.addColorStop(1, 'rgba(255,255,255,0)');
        c.fillStyle = gl;
        c.fillRect(-150, -80, 300, 160);
      }
      c.restore();
      if (rise > 0 && card) {
        const cw = 196;
        const ch = 274;
        const y = S / 2 + 114 - (rise * (ch * 0.92 + 78)) + Math.sin(t * 3) * 3 * rise;
        const flip = clamp((rise - 0.55) / 0.35);
        c.save();
        c.translate(S / 2, y);
        c.scale(Math.max(0.01, Math.abs(Math.cos((1 - flip) * Math.PI / 2))), 1);
        cardFace(c, cw, ch, art, rainbow(t, 90), card, 50);
        c.restore();
      }
      c.save();
      c.translate(S / 2 - 112 + shake, S / 2 + 122);
      c.rotate(-open * 1.95);
      c.fillStyle = '#b06f2a';
      rrect(c, 0, -48, 224, 48, 12);
      c.fill();
      c.lineWidth = 6;
      c.strokeStyle = '#f5b301';
      c.stroke();
      c.restore();
      if (f >= 36) {
        drawBurst(c, sparks, S / 2, S / 2 + 100, (f - 36) / FPS, null);
        drawBurst(c, coins, S / 2, S / 2 + 110, (f - 40) / FPS, ['#f5b301', '#fff3b0', '#ff9f1c']);
      }
      c.globalAlpha = clamp((f - 6) / 10);
      title(c, 'LEGENDARY TOKEN', 60, 38, rainbow(t, 0, 72), '#05030a');
      c.globalAlpha = clamp((f - 70) / 12);
      title(c, 'TIER 5 UNLOCKED', 106, 28, '#ffffff', '#05030a');
      title(c, String(card ? card.cardName : '').slice(0, 26), S - 40, 30, '#ffffff', '#05030a');
      c.globalAlpha = 1;
      yield cv.toBuffer('raw');
    }
  };
  return { buf: await encode(frames, { W: S, H: S, FPS, crf: 26, prefix: 'legend', ...ENC }), complete: !!art };
}

async function tokenClip({ kind }) {
  const legendary = kind === 'legendary';
  const stars = makeStars(50, 17);
  const sparks = burst(41, 40, 200, 1.6);
  const cv = createCanvas(S, S);
  const c = cv.getContext('2d');
  const total = 44;
  const frames = function* () {
    for (let f = 0; f < total; f++) {
      const t = f / FPS;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      backdrop(c, t, stars, legendary ? (t * 80) % 360 : 0);
      const drop = back(clamp(f / 14));
      const y = S / 2 - 10 - (1 - drop) * 320 + Math.sin(t * 4) * 6;
      c.save();
      c.translate(S / 2, S / 2 - 10);
      c.rotate(t * 0.4);
      for (let i = 0; i < 12; i++) {
        c.rotate(TAU / 12);
        c.fillStyle = legendary ? rainbow(t, i * 30) : '#ef4444';
        c.globalAlpha = 0.18;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(520, -32);
        c.lineTo(520, 32);
        c.closePath();
        c.fill();
      }
      c.restore();
      c.globalAlpha = 1;
      c.save();
      c.translate(S / 2, y);
      const sx = Math.cos(t * 5.2);
      c.scale(Math.abs(sx) < 0.08 ? 0.08 : sx, 1);
      c.shadowColor = legendary ? rainbow(t) : '#ef4444';
      c.shadowBlur = 50;
      const g = c.createRadialGradient(-30, -30, 10, 0, 0, 130);
      if (legendary) {
        g.addColorStop(0, rainbow(t, 0, 80));
        g.addColorStop(0.5, rainbow(t, 120, 60));
        g.addColorStop(1, rainbow(t, 240, 45));
      } else {
        g.addColorStop(0, '#fca5a5');
        g.addColorStop(0.5, '#ef4444');
        g.addColorStop(1, '#7f1d1d');
      }
      c.beginPath();
      c.arc(0, 0, 130, 0, TAU);
      c.fillStyle = g;
      c.fill();
      c.shadowBlur = 0;
      c.lineWidth = 12;
      c.strokeStyle = '#fff3b0';
      c.stroke();
      c.lineWidth = 3;
      c.strokeStyle = 'rgba(0,0,0,0.35)';
      c.beginPath();
      c.arc(0, 0, 104, 0, TAU);
      c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.92)';
      star(c, 0, 0, 70, Math.PI / 8);
      c.restore();
      if (f > 12) drawBurst(c, sparks, S / 2, S / 2 - 10, (f - 12) / FPS, legendary ? null : ['#ef4444', '#fca5a5', '#fff3b0']);
      title(c, legendary ? 'LEGENDARY TOKEN' : 'SPIN TOKEN', 70, 42, legendary ? rainbow(t, 0, 72) : '#fecaca', '#05030a');
      c.globalAlpha = clamp((f - 14) / 10);
      title(c, legendary ? 'a guaranteed Tier 5' : 'a spin on the wheel', 108, 24, '#ffffff', '#05030a');
      c.globalAlpha = 1;
      yield cv.toBuffer('raw');
    }
  };
  return { buf: await encode(frames, { W: S, H: S, FPS, crf: 27, prefix: 'tok', ...ENC }), complete: true };
}

async function wheelStill({ cardIds, cards, slotCount }) {
  const slots = layout(cardIds, slotCount);
  const arts = await loadArts(cards, cardIds);
  const crown = await loadCrown();
  const wheel = drawWheel(slots, cards, arts, crown);
  const cv = createCanvas(S, S);
  const c = cv.getContext('2d');
  backdrop(c, 1.5, makeStars(60, 7));
  c.save();
  c.translate(S / 2, S / 2 + 26);
  c.drawImage(wheel, -wheel.width / 2, -wheel.height / 2);
  c.restore();
  bulbs(c, S / 2, S / 2 + 26, 256, 0, false);
  pointer(c, S / 2, 40, 0);
  title(c, 'THE WHEEL', 24, 18, '#fff', '#05070c');
  return cv.toBuffer('image/png');
}

// OWNER 2026-12-05: the mod wheel-cards list as an IMAGE CARD — one tile per
// prize (art, name, id, tier border) with a gold WON banner on claimed cards.
// Same visual language as the wheel (backdrop / title / card tiles / crown).
async function wheelCardsStill({ ids6, ids5, cards, slotCount, won }) {
  const W = 1120;
  const PAD = 36;
  const COLS = 4;
  const GAP = 20;
  const TW = Math.floor((W - PAD * 2 - GAP * (COLS - 1)) / COLS);
  const ART = 208;
  const ROWH = ART + 68;
  const rows = (n) => Math.ceil(n / COLS);
  const H = 96 + 44 + rows(ids6.length) * ROWH + 44 + rows(ids5.length) * ROWH + 24;
  const cv = createCanvas(W, H);
  const c = cv.getContext('2d');

  // backdrop (same palette as wheelStill, scaled to the wide canvas)
  c.fillStyle = '#04050b';
  c.fillRect(0, 0, W, H);
  const g = c.createRadialGradient(W / 2, 60, 40, W / 2, H / 2, H * 0.85);
  g.addColorStop(0, 'hsl(230,45%,17%)');
  g.addColorStop(1, '#04050b');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const stars = makeStars(70, 7);
  for (const s of stars) {
    c.globalAlpha = 0.2 + 0.5 * Math.abs(Math.sin(s.p));
    c.fillStyle = '#fff';
    c.fillRect((s.x / S) * W, (s.y / S) * H, s.s, s.s);
  }
  c.globalAlpha = 1;

  const wonSet = won || new Set();
  const total = ids6.length + ids5.length;
  const trunc = (t, n) => (String(t || '').length > n ? `${String(t).slice(0, n - 1)}…` : String(t || ''));

  title(c, 'WHEEL CARDS', 62, 32, '#fff', '#05070c', W / 2);
  c.font = 'bold 15px ' + UI;
  c.fillStyle = '#9fb0c8';
  c.textAlign = 'right';
  c.fillText(`${slotCount} slots · ${wonSet.size}/${total} claimed`, W - PAD, 62);
  c.textAlign = 'left';

  const section = (y, label, col, crownImg, isCrown) => {
    if (isCrown && crownImg) c.drawImage(crownImg, PAD, y - 4, 26, 26);
    else {
      c.fillStyle = col;
      star(c, PAD + 13, y + 9, 13, -Math.PI / 2);
    }
    c.font = 'bold 20px ' + UI;
    c.fillStyle = col;
    c.fillText(label, PAD + 36, y + 14);
  };

  const tile = (x, y, card, art, col) => {
    const isWon = wonSet.has(card.id);
    rrect(c, x, y, TW, ROWH - 16, 14);
    c.fillStyle = '#10151f';
    c.fill();
    c.save();
    rrect(c, x, y, TW, ART, 12);
    c.clip();
    if (art) cover(c, art, x, y, TW, ART);
    if (isWon) {
      c.fillStyle = 'rgba(4,3,8,0.5)';
      c.fillRect(x, y, TW, ART);
    }
    c.restore();
    rrect(c, x, y, TW, ART, 12);
    c.lineWidth = 3;
    c.strokeStyle = col;
    c.stroke();
    if (isWon) {
      rrect(c, x + 10, y + 10, 64, 24, 12);
      c.fillStyle = '#f5b301';
      c.fill();
      c.fillStyle = '#1a1005';
      c.font = 'bold 13px ' + UI;
      c.textAlign = 'center';
      c.fillText('WON', x + 42, y + 27);
      c.textAlign = 'left';
    }
    c.fillStyle = '#fff';
    c.font = 'bold 16px ' + UI;
    c.fillText(trunc(card.cardName, 20), x + 12, y + ART + 26);
    c.fillStyle = col;
    c.font = 'bold 13px ' + UI;
    c.fillText(`${card.id} · T${card.tier}`, x + 12, y + ART + 48);
  };

  const crownImg = await loadCrown();
  const all = [...ids6, ...ids5];
  const arts = await loadArts(cards, all);
  let y = 96;
  section(y - 40, `TIER 6 — ${ids6.length} jackpot${ids6.length === 1 ? '' : 's'}`, TIER_COL['6'], crownImg, true);
  ids6.forEach((id, i) => tile(PAD + (i % COLS) * (TW + GAP), y + Math.floor(i / COLS) * ROWH, cards[id], arts[id], TIER_COL['6']));
  y += rows(ids6.length) * ROWH + 44;
  section(y - 40, `TIER 5 — ${ids5.length} prize${ids5.length === 1 ? '' : 's'}`, TIER_COL['5'], crownImg, false);
  ids5.forEach((id, i) => tile(PAD + (i % COLS) * (TW + GAP), y + Math.floor(i / COLS) * ROWH, cards[id], arts[id], TIER_COL['5']));
  return cv.toBuffer('image/png');
}

module.exports = { spinClip, chestClip, tokenClip, wheelStill, wheelCardsStill, layout };
