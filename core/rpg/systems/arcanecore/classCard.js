'use strict';
// 🗡️ STARTER CLASS CARD for `.awaken` step 3: four class panels on one themed image (1010 x 1130, inside WhatsApp's no-crop ratio),
// the player's own Core in the header, and a "BEST FIT" ribbon on the class their Core resonates with most.
// Emblems: game-icons.net (CC BY 3.0) - lorc/crossed-swords, lorc/high-shot, lorc/wizard-staff, lorc/holy-symbol - see
// rpgasset/ASSET_LICENSES.md. Pure node-canvas, ~150 ms.
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage } = require('canvas');

const ICON_DIR = path.join(__dirname, '..', '..', '..', 'rpgasset', 'classcards');
const COLORS = { FIGHTER: [235, 98, 66], SCOUT: [62, 198, 168], APPRENTICE: [140, 124, 255], ACOLYTE: [255, 214, 94] };
const TAGLINE = { FIGHTER: 'Front line. Hits hard, takes harder.', SCOUT: 'Fast and precise. Strikes first.', APPRENTICE: 'Raw magic. Fragile, devastating.', ACOLYTE: 'Faith and healing. Keeps everyone alive.' };
// how strongly each starter class draws on each discipline (used for the recommendation)
const PROFILE = {
  FIGHTER: { DESTRUCTION: 0.4, DEFENSE: 0.35, MARTIAL: 0.25 },
  SCOUT: { MARTIAL: 0.5, SHADOW: 0.5 },
  APPRENTICE: { ELEMENTAL: 0.45, ARCANE: 0.4, TRANSFORM: 0.15 },
  ACOLYTE: { SUPPORT: 0.55, DEFENSE: 0.25, ARCANE: 0.2 },
};

/** -> { id, scores: {CLASS: n}, top: [discipline, discipline] } */
function recommend(core) {
  const w = (core && core.affinity && core.affinity.weights) || {};
  const scores = {};
  for (const [id, prof] of Object.entries(PROFILE)) scores[id] = Object.entries(prof).reduce((a, [d, k]) => a + k * (Number(w[d]) || 1), 0);
  const id = Object.keys(scores).sort((a, b) => scores[b] - scores[a])[0];
  const top = Object.entries(PROFILE[id]).sort((a, b) => (Number(w[b[0]]) || 1) * b[1] - (Number(w[a[0]]) || 1) * a[1]).slice(0, 2).map((x) => x[0]);
  return { id, scores, top };
}

const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function wrap(ctx, text, maxW) { const words = String(text).split(' '); const lines = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; } if (cur) lines.push(cur); return lines; }
const cap = (s) => String(s || '').charAt(0) + String(s || '').slice(1).toLowerCase();

async function tinted(file, size, color) {
  const img = await loadImage(fs.readFileSync(path.join(ICON_DIR, file)));
  const c = createCanvas(size, size), x = c.getContext('2d');
  x.drawImage(img, 0, 0, size, size); x.globalCompositeOperation = 'source-in'; x.fillStyle = rgb(color); x.fillRect(0, 0, size, size);
  return c;
}

/** classes: array of STARTER_CLASSES entries; corePng: optional Buffer of the player's Core sprite */
async function renderClassCard({ core, classes, rec, corePng }) {
  const W = 1010, H = 1130;
  const cv = createCanvas(W, H), ctx = cv.getContext('2d');
  const P = (core && core.palette) || {}, glow = P.glow || [255, 225, 170], pri = P.primary || [150, 130, 255], deep = P.deep || [18, 16, 40];
  const bg = ctx.createRadialGradient(W / 2, 260, 40, W / 2, 500, 760);
  bg.addColorStop(0, rgb(mix(deep, pri, 0.28))); bg.addColorStop(0.6, rgb(mix(deep, [8, 8, 18], 0.65))); bg.addColorStop(1, '#05050c');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  // faint sigil ring + stars
  ctx.strokeStyle = rgb(glow, 0.08); ctx.lineWidth = 2;
  for (const r of [260, 340, 430]) { ctx.beginPath(); ctx.arc(W / 2, 560, r, 0, Math.PI * 2); ctx.stroke(); }
  for (let i = 0; i < 70; i++) { const x = (i * 197) % W, y = (i * 389) % H; ctx.fillStyle = `rgba(255,255,255,${0.08 + (i % 5) * 0.05})`; ctx.fillRect(x, y, 2, 2); }
  // header
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = rgb(mix(glow, [255, 255, 255], 0.35)); ctx.font = 'bold 60px sans-serif'; ctx.fillText('CHOOSE YOUR PATH', 40, 88);
  ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.font = 'bold 30px sans-serif'; ctx.fillText(core && core.name ? core.name : 'Your Core', 40, 138);
  ctx.fillStyle = rgb(glow, 0.95); ctx.font = '26px sans-serif';
  const aff = (core && core.affinity) || {};
  ctx.fillText(`Resonance: ${[aff.primary, aff.secondary].filter(Boolean).map(cap).join('  ·  ')}`, 40, 178);
  ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '22px sans-serif'; ctx.fillText('Your Core has weighed each path. The star marks its pick.', 40, 214);
  if (corePng) { try { const im = await loadImage(corePng); ctx.globalAlpha = 0.98; ctx.drawImage(im, W - 250, 12, 220, 220); ctx.globalAlpha = 1; } catch (e) { /* header art is optional */ } }

  const maxStat = { hp: 120, atk: 12, mag: 18, spd: 16 };
  const pos = [[25, 262], [510, 262], [25, 690], [510, 690]];
  for (let i = 0; i < classes.length && i < 4; i++) {
    const c = classes[i], col = COLORS[c.id] || [200, 200, 200], [px, py] = pos[i], pw = 475, ph = 398, best = c.id === rec.id;
    if (best) { ctx.shadowColor = rgb([255, 214, 94], 0.85); ctx.shadowBlur = 34; }
    rr(ctx, px, py, pw, ph, 26);
    const pg = ctx.createLinearGradient(px, py, px, py + ph); pg.addColorStop(0, rgb(mix(col, [10, 10, 20], 0.72), 0.95)); pg.addColorStop(1, 'rgba(8,8,16,0.96)');
    ctx.fillStyle = pg; ctx.fill(); ctx.shadowBlur = 0;
    ctx.lineWidth = best ? 7 : 3; ctx.strokeStyle = best ? rgb([255, 214, 94]) : rgb(col, 0.75); rr(ctx, px, py, pw, ph, 26); ctx.stroke();
    // number badge
    ctx.fillStyle = rgb(col); ctx.beginPath(); ctx.arc(px + 44, py + 44, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#10101a'; ctx.font = 'bold 32px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), px + 44, py + 46);
    // emblem with glow
    const eg = ctx.createRadialGradient(px + 125, py + 140, 10, px + 125, py + 140, 120); eg.addColorStop(0, rgb(col, 0.38)); eg.addColorStop(1, rgb(col, 0));
    ctx.fillStyle = eg; ctx.fillRect(px, py + 20, 260, 260);
    try { ctx.drawImage(await tinted(`${c.id.toLowerCase()}.png`, 170, mix(col, [255, 255, 255], 0.25)), px + 40, py + 72, 170, 170); } catch (e) { /* icon missing: panel still works */ }
    // names
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    let nz = 46; ctx.font = `bold ${nz}px sans-serif`; while (ctx.measureText(c.name).width > pw - 255 && nz > 26) { nz -= 2; ctx.font = `bold ${nz}px sans-serif`; }
    ctx.fillStyle = '#ffffff'; ctx.fillText(c.name, px + 228, py + 118);
    ctx.fillStyle = rgb(col); ctx.font = 'bold 22px sans-serif'; ctx.fillText(String(c.role).replace('_', ' '), px + 230, py + 152);
    ctx.fillStyle = 'rgba(255,255,255,0.78)'; ctx.font = '22px sans-serif';
    wrap(ctx, TAGLINE[c.id] || '', pw - 250).slice(0, 3).forEach((ln, k) => ctx.fillText(ln, px + 230, py + 192 + k * 28));
    // stat bars
    const stats = [['HP', c.stats.hp, maxStat.hp], ['ATK', c.stats.atk, maxStat.atk], ['MAG', c.stats.mag, maxStat.mag], ['SPD', c.stats.spd, maxStat.spd]];
    stats.forEach(([lab, v, mx], k) => {
      const y = py + 268 + k * 33;
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = 'bold 20px sans-serif'; ctx.fillText(lab, px + 40, y + 14);
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; rr(ctx, px + 110, y, 270, 16, 8); ctx.fill();
      ctx.fillStyle = rgb(col); rr(ctx, px + 110, y, Math.max(14, 270 * Math.min(1, v / mx)), 16, 8); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px sans-serif'; ctx.fillText(String(v), px + 392, y + 14);
    });
    if (best) {
      ctx.fillStyle = rgb([255, 214, 94]); rr(ctx, px + pw - 228, py - 20, 204, 38, 19); ctx.fill();
      ctx.fillStyle = '#4a2a00'; ctx.font = 'bold 20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('★ BEST FIT FOR YOU', px + pw - 126, py);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
  }
  ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '21px sans-serif';
  ctx.fillText('Emblems: game-icons.net (CC BY 3.0) - Lorc', W / 2, H - 12);
  return cv.toBuffer('image/png');
}

module.exports = { renderClassCard, recommend, PROFILE, COLORS };
