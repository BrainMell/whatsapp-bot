'use strict';
const { createCanvas, loadImage } = require('canvas');
const axios = require('axios');
const sharp = require('sharp');
const { spawn } = require('child_process');
const { encode } = require('../../../games/clipEncode');

const S = 560;
const FPS = 20;
const SPIN_FRAMES = 70;
const HOLD_FRAMES = 30;
const UI = '"Poppins","DejaVu Sans",sans-serif';
const TIER_COL = { '5': '#38bdf8', '6': '#f5b301' };

const artCache = new Map();

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 4);
const back = (t) => { t = clamp(t); const k = 1.70158; return 1 + (k + 1) * Math.pow(t - 1, 3) + k * Math.pow(t - 1, 2); };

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

function drawWheel(slots, cards, arts) {
  const SEG = (Math.PI * 2) / slots.length;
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
    c.fillStyle = card ? (String(card.tier) === '6' ? '#2a1b05' : '#0b2233') : (i % 2 ? '#1b1f2a' : '#222735');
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
      c.fillStyle = col;
      c.beginPath();
      c.arc(R - 16, 0, 7, 0, Math.PI * 2);
      c.fill();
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
  c.arc(0, 0, R, 0, Math.PI * 2);
  c.lineWidth = 8;
  c.strokeStyle = '#f5b301';
  c.stroke();
  const hub = c.createRadialGradient(0, 0, 4, 0, 0, 46);
  hub.addColorStop(0, '#fff3b0');
  hub.addColorStop(1, '#b8860b');
  c.beginPath();
  c.arc(0, 0, 44, 0, Math.PI * 2);
  c.fillStyle = hub;
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = '#05070c';
  c.stroke();
  return cv;
}

function pointer(c, x, y) {
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.moveTo(-18, -22);
  c.lineTo(18, -22);
  c.lineTo(0, 30);
  c.closePath();
  c.fillStyle = '#ef4444';
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = '#fff';
  c.stroke();
  c.restore();
}

function backdrop(c, t) {
  const g = c.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S * 0.75);
  g.addColorStop(0, '#1a2140');
  g.addColorStop(1, '#05070c');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  c.save();
  c.translate(S / 2, S / 2);
  c.rotate(t * 0.25);
  c.fillStyle = 'rgba(255,255,255,0.035)';
  for (let i = 0; i < 12; i++) {
    c.rotate((Math.PI * 2) / 12);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(520, -40);
    c.lineTo(520, 40);
    c.closePath();
    c.fill();
  }
  c.restore();
}

function title(c, text, y, size, fill, stroke) {
  c.font = `bold ${size}px ${UI}`;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  c.lineJoin = 'round';
  c.lineWidth = Math.max(5, size / 6);
  c.strokeStyle = stroke;
  c.strokeText(text, S / 2, y);
  c.fillStyle = fill;
  c.fillText(text, S / 2, y);
}

async function loadArts(cards, ids) {
  const arts = {};
  await Promise.all(ids.map(async (id) => { arts[id] = await fetchArt(cards[id]); }));
  return arts;
}

async function spinClip({ cardIds, cards, target, slotCount }) {
  const slots = layout(cardIds, slotCount);
  const SEG = (Math.PI * 2) / slots.length;
  const arts = await loadArts(cards, cardIds);
  const wheel = drawWheel(slots, cards, arts);
  const idx = target.kind === 'card'
    ? slots.findIndex((s) => s.kind === 'card' && s.id === target.id)
    : slots.findIndex((s) => s.kind === 'null' && s.n === target.n);
  const jitter = (Math.random() - 0.5) * SEG * 0.6;
  const finalRot = Math.PI * 2 * 6 - (idx + 0.5) * SEG + jitter;
  const winCard = target.kind === 'card' ? cards[target.id] : null;
  const winArt = winCard ? arts[target.id] : null;
  const cv = createCanvas(S, S);
  const c = cv.getContext('2d');
  const total = SPIN_FRAMES + HOLD_FRAMES;
  const frames = function* () {
    for (let f = 0; f < total; f++) {
      const t = f / FPS;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      backdrop(c, t);
      const sp = clamp(f / SPIN_FRAMES);
      const rot = finalRot * easeOut(sp);
      c.save();
      c.translate(S / 2, S / 2 + 22);
      c.rotate(rot);
      c.drawImage(wheel, -wheel.width / 2, -wheel.height / 2);
      c.restore();
      pointer(c, S / 2, 44);
      title(c, 'THE WHEEL', 22, 18, '#fff', '#05070c');
      if (f >= SPIN_FRAMES) {
        const k = (f - SPIN_FRAMES) / HOLD_FRAMES;
        c.fillStyle = `rgba(0,0,0,${0.78 * clamp(k * 3)})`;
        c.fillRect(0, 0, S, S);
        const pop = back(k * 2.2);
        if (winCard) {
          const col = TIER_COL[String(winCard.tier)] || '#fff';
          const w = 230 * pop;
          const h = 320 * pop;
          c.save();
          c.translate(S / 2, S / 2 - 10);
          c.shadowColor = col;
          c.shadowBlur = 40;
          rrect(c, -w / 2, -h / 2, w, h, 14);
          c.fillStyle = '#10151f';
          c.fill();
          c.shadowBlur = 0;
          c.save();
          rrect(c, -w / 2, -h / 2, w, h, 14);
          c.clip();
          if (winArt) cover(c, winArt, -w / 2, -h / 2, w, h);
          c.restore();
          c.lineWidth = 6;
          c.strokeStyle = col;
          rrect(c, -w / 2, -h / 2, w, h, 14);
          c.stroke();
          c.restore();
          c.save();
          c.translate(0, 0);
          title(c, `TIER ${winCard.tier} PULL!`, 64, 40 * clamp(pop, 0.2, 1.1), col, '#05070c');
          title(c, String(winCard.cardName).slice(0, 26), S - 22, 28, '#fff', '#05070c');
          c.restore();
        } else {
          c.save();
          c.translate(S / 2, S / 2);
          c.scale(clamp(pop, 0.2, 1.1), clamp(pop, 0.2, 1.1));
          c.translate(-S / 2, -S / 2);
          title(c, 'NOTHING', S / 2 + 6, 70, '#94a3b8', '#05070c');
          title(c, 'try again tomorrow', S / 2 + 56, 26, '#cbd5e1', '#05070c');
          c.restore();
        }
      }
      yield cv.toBuffer('raw');
    }
  };
  return encode(frames, { W: S, H: S, FPS, crf: 24, prefix: 'spin' });
}

async function chestClip({ card, name }) {
  const art = await fetchArt(card);
  const cv = createCanvas(S, S);
  const c = cv.getContext('2d');
  const total = 96;
  const frames = function* () {
    for (let f = 0; f < total; f++) {
      const t = f / FPS;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
      c.fillStyle = '#05030a';
      c.fillRect(0, 0, S, S);
      const open = clamp((f - 22) / 24);
      const rise = clamp((f - 40) / 30);
      c.save();
      c.translate(S / 2, S / 2 + 90);
      if (open > 0) {
        c.rotate(t * 0.5);
        for (let i = 0; i < 18; i++) {
          c.rotate((Math.PI * 2) / 18);
          c.fillStyle = `hsla(${(i * 20 + t * 220) % 360},95%,60%,${0.28 * open})`;
          c.beginPath();
          c.moveTo(0, 0);
          c.lineTo(700, -60);
          c.lineTo(700, 60);
          c.closePath();
          c.fill();
        }
      }
      c.restore();
      const shake = f < 22 ? Math.sin(f * 1.8) * 4 * (f / 22) : 0;
      c.save();
      c.translate(S / 2 + shake, S / 2 + 120);
      c.fillStyle = '#7c4a1d';
      rrect(c, -110, 0, 220, 110, 10);
      c.fill();
      c.lineWidth = 6;
      c.strokeStyle = '#f5b301';
      c.stroke();
      c.fillStyle = '#f5b301';
      c.fillRect(-14, 20, 28, 34);
      c.restore();
      if (rise > 0 && card) {
        const cw = 190;
        const ch = 266;
        const y = S / 2 + 110 - (rise * (ch * 0.9 + 70));
        c.save();
        c.translate(S / 2, y);
        c.shadowColor = `hsl(${(t * 260) % 360},100%,65%)`;
        c.shadowBlur = 40;
        rrect(c, -cw / 2, -ch / 2, cw, ch, 12);
        c.fillStyle = '#10151f';
        c.fill();
        c.shadowBlur = 0;
        c.save();
        rrect(c, -cw / 2, -ch / 2, cw, ch, 12);
        c.clip();
        if (art) cover(c, art, -cw / 2, -ch / 2, cw, ch);
        c.restore();
        c.lineWidth = 5;
        c.strokeStyle = `hsl(${(t * 260 + 90) % 360},100%,65%)`;
        rrect(c, -cw / 2, -ch / 2, cw, ch, 12);
        c.stroke();
        c.restore();
      }
      c.save();
      c.translate(S / 2, S / 2 + 120);
      c.translate(-110, 0);
      c.fillStyle = '#9a5e25';
      c.translate(0, 0);
      c.rotate(-open * 1.9);
      rrect(c, 0, -46, 220, 46, 10);
      c.fill();
      c.lineWidth = 6;
      c.strokeStyle = '#f5b301';
      c.stroke();
      c.restore();
      const a = clamp((f - 8) / 10);
      c.globalAlpha = a;
      title(c, 'LEGENDARY TOKEN', 62, 38, `hsl(${(t * 200) % 360},100%,70%)`, '#05030a');
      c.globalAlpha = clamp((f - 50) / 14);
      title(c, 'TIER 5 UNLOCKED', 108, 28, '#ffffff', '#05030a');
      title(c, String(card ? card.cardName : '').slice(0, 26), S - 24, 30, '#ffffff', '#05030a');
      c.globalAlpha = 1;
      yield cv.toBuffer('raw');
    }
  };
  return encode(frames, { W: S, H: S, FPS, crf: 24, prefix: 'legend' });
}

async function wheelStill({ cardIds, cards, slotCount }) {
  const slots = layout(cardIds, slotCount);
  const arts = await loadArts(cards, cardIds);
  const wheel = drawWheel(slots, cards, arts);
  const cv = createCanvas(S, S);
  const c = cv.getContext('2d');
  backdrop(c, 0);
  c.save();
  c.translate(S / 2, S / 2 + 22);
  c.drawImage(wheel, -wheel.width / 2, -wheel.height / 2);
  c.restore();
  pointer(c, S / 2, 44);
  title(c, 'THE WHEEL', 22, 18, '#fff', '#05070c');
  return cv.toBuffer('image/png');
}

module.exports = { spinClip, chestClip, wheelStill, layout };
