'use strict';
const path = require('path');

const DIR = path.join(__dirname, '../../../../assets/spin');
const FRAME_COUNT = 12;
const CX = 280;
const CY = 300;
const PURPLE = ['#c084fc', '#a855f7', '#e9d5ff', '#7c3aed', '#fde68a'];

let framesP = null;
let tokenP = null;

function loadAssets(loadImage) {
  if (!framesP) {
    framesP = Promise.all(Array.from({ length: FRAME_COUNT }, (_, i) => loadImage(path.join(DIR, 'chest', `f${String(i).padStart(2, '0')}.jpg`)))).catch((e) => { framesP = null; throw e; });
  }
  if (!tokenP) tokenP = loadImage(path.join(DIR, 'legend_token.png')).catch((e) => { tokenP = null; throw e; });
  return Promise.all([framesP, tokenP]);
}

function build(h) {
  const { S, FPS, createCanvas, loadImage, clamp, easeOut, back, backdrop, makeStars, title, burst, drawBurst, cardFace, encode, ENC, TAU } = h;

  const glow = (c, x, y, r, a, col = '168,85,247') => {
    c.save();
    c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${col},${a})`);
    g.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.restore();
  };

  const rays = (c, x, y, t, a, n = 14, len = 520) => {
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.translate(x, y);
    c.rotate(t * 0.5);
    for (let i = 0; i < n; i++) {
      c.rotate(TAU / n);
      const g = c.createLinearGradient(0, 0, len, 0);
      g.addColorStop(0, `rgba(216,180,254,${a})`);
      g.addColorStop(1, 'rgba(168,85,247,0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(len, -26);
      c.lineTo(len, 26);
      c.closePath();
      c.fill();
    }
    c.restore();
  };

  const drawChest = (c, frames, idx, shakeAmp, f) => {
    const i0 = Math.floor(clamp(idx, 0, FRAME_COUNT - 1));
    const i1 = Math.min(FRAME_COUNT - 1, i0 + 1);
    const k = clamp(idx - i0);
    const sx = shakeAmp ? Math.sin(f * 2.9) * shakeAmp : 0;
    const sy = shakeAmp ? Math.cos(f * 3.7) * shakeAmp * 0.6 : 0;
    c.save();
    c.translate(S / 2 + sx, S / 2 + sy);
    c.scale(1.05, 1.05);
    c.translate(-S / 2, -S / 2);
    c.globalAlpha = 1;
    c.drawImage(frames[i0], 0, 0, S, S);
    if (k > 0 && i1 !== i0) {
      c.globalAlpha = k;
      c.drawImage(frames[i1], 0, 0, S, S);
    }
    c.restore();
    c.globalAlpha = 1;
  };

  const drawToken = (c, img, x, y, hgt, t, a = 1, rot = 0) => {
    const w = hgt * (img.width / img.height);
    c.save();
    c.globalAlpha = a;
    c.translate(x, y);
    c.rotate(rot + Math.sin(t * 2.2) * 0.035);
    c.shadowColor = 'rgba(192,132,252,0.95)';
    c.shadowBlur = 34 + Math.sin(t * 5) * 8;
    c.drawImage(img, -w / 2, -hgt / 2, w, hgt);
    c.shadowBlur = 0;
    c.restore();
    c.globalAlpha = 1;
  };

  const heading = (c, f, t, sub) => {
    c.globalAlpha = clamp((f - 4) / 8);
    title(c, 'LEGENDARY TOKEN', 50, 36, '#e9d5ff', '#1a0536');
    c.globalAlpha = clamp((f - 12) / 8) * (sub ? 1 : 0);
    if (sub) title(c, sub, 86, 22, '#ffffff', '#1a0536');
    c.globalAlpha = 1;
  };

  async function tokenClip() {
    const [frames, tok] = await loadAssets(loadImage);
    const stars = makeStars(40, 29);
    const sparks = burst(57, 46, 230, 1.7);
    const cv = createCanvas(S, S);
    const c = cv.getContext('2d');
    const total = 84;
    const frameGen = function* () {
      for (let f = 0; f < total; f++) {
        const t = f / FPS;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalAlpha = 1;
        const idx = f < 14 ? 0 : clamp((f - 14) / 20) * (FRAME_COUNT - 1);
        const shake = f < 14 ? 1 + f * 0.28 : f < 22 ? 4 : 0;
        drawChest(c, frames, idx, shake, f);
        const lit = f < 14 ? clamp(f / 14) * 0.5 : 0.5 + clamp((f - 14) / 14) * 0.5;
        glow(c, CX, CY - 10, 150 + lit * 120, 0.35 + lit * 0.4);
        if (f >= 18) rays(c, CX, CY - 20, t, clamp((f - 18) / 10) * 0.28, 12, 420);
        if (f >= 22) {
          const k = easeOut((f - 22) / 26);
          const ty = CY - 6 - k * 92 + Math.sin(t * 3.2) * 5 * clamp((f - 40) / 10);
          const th = 90 + k * 190;
          drawToken(c, tok, CX, ty, th, t, clamp((f - 22) / 6));
        }
        if (f > 20) drawBurst(c, sparks, CX, CY - 20, (f - 20) / FPS, PURPLE);
        heading(c, f, t, 'a guaranteed Tier 5');
        yield cv.toBuffer('raw');
      }
    };
    return { buf: await encode(frameGen, { W: S, H: S, FPS, crf: 26, prefix: 'tok', ...ENC }), complete: true };
  }

  async function chestClip({ card, art }) {
    const [frames, tok] = await loadAssets(loadImage);
    const sparks = burst(21, 70, 320, 1.9);
    const coins = burst(31, 40, 240, 2.3);
    const embers = burst(77, 36, 180, 1.6);
    const cv = createCanvas(S, S);
    const c = cv.getContext('2d');
    const total = 124;
    const frameGen = function* () {
      for (let f = 0; f < total; f++) {
        const t = f / FPS;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalAlpha = 1;
        const openStart = 52;
        const idx = f < openStart ? 0 : clamp((f - openStart) / 22) * (FRAME_COUNT - 1);
        let shake = 0;
        if (f >= 32 && f < openStart) shake = 1.5 + (f - 32) * 0.32;
        if (f >= 28 && f < 32) shake = 3;
        drawChest(c, frames, idx, shake, f);
        const leak = f < 28 ? 0 : clamp((f - 28) / 24);
        const open = clamp((f - openStart) / 14);
        glow(c, CX, CY - 10, 120 + leak * 160 + open * 90, 0.12 + leak * 0.4 + open * 0.3);
        if (f >= openStart) rays(c, CX, CY - 20, t, clamp((f - openStart) / 8) * 0.34 * (1 - clamp((f - 100) / 24) * 0.4), 14, 560);
        if (f < 30) {
          const fall = f < 14 ? 0 : easeOut((f - 14) / 16);
          const ty = 226 + fall * (CY - 226) + Math.sin(t * 3) * 6 * (1 - fall);
          const th = 280 - fall * 200;
          drawToken(c, tok, CX, ty, th, t, 1 - clamp((f - 26) / 4), 0);
          if (f >= 14) glow(c, CX, ty, 140, 0.35 * (1 - fall * 0.6), '192,132,252');
        }
        if (f >= 28 && f < 36) glow(c, CX, CY - 10, 260, (1 - (f - 28) / 8) * 0.7, '233,213,254');
        if (f >= 28 && f < 54) drawBurst(c, embers, CX, CY - 10, (f - 28) / FPS, PURPLE);
        if (f >= openStart - 2 && f < openStart + 4) {
          c.globalAlpha = (1 - (f - openStart + 2) / 6) * 0.85;
          c.fillStyle = '#f5e9ff';
          c.fillRect(0, 0, S, S);
          c.globalAlpha = 1;
        }
        if (f >= openStart) {
          drawBurst(c, sparks, CX, CY - 20, (f - openStart) / FPS, PURPLE);
          drawBurst(c, coins, CX, CY - 10, (f - openStart - 3) / FPS, ['#f5b301', '#fff3b0', '#ff9f1c']);
        }
        const rise = easeOut((f - 62) / 34);
        if (rise > 0 && card) {
          const cw = 180;
          const ch = 252;
          const y = CY - 10 - rise * (CY - 10 - 232) + Math.sin(t * 3) * 3 * rise;
          const flip = clamp((rise - 0.5) / 0.4);
          const sc = 0.35 + 0.65 * rise;
          c.save();
          c.translate(CX, y);
          c.scale(Math.max(0.01, Math.abs(Math.cos((1 - flip) * Math.PI / 2))) * sc, sc);
          cardFace(c, cw, ch, art, `hsl(${(t * 160) % 360},90%,70%)`, card, 50);
          c.restore();
        }
        heading(c, f, t, f < 30 ? 'unlocking Tier 5...' : '');
        if (f >= 78) {
          c.globalAlpha = clamp((f - 78) / 10);
          title(c, 'TIER 5 UNLOCKED', 86, 24, '#ffffff', '#1a0536');
          title(c, String(card ? card.cardName : '').slice(0, 26), S - 34, 30, '#ffffff', '#1a0536');
          c.globalAlpha = 1;
        }
        yield cv.toBuffer('raw');
      }
    };
    return { buf: await encode(frameGen, { W: S, H: S, FPS, crf: 26, prefix: 'legend', ...ENC }), complete: !!art };
  }

  return { tokenClip, chestClip };
}

module.exports = { build };
