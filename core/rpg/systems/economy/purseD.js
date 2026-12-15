'use strict';
// Purse designs 2 (Golden Arcanum), 3 (Retro Court), 8 (Neon Arcade), 9 (Rune Monolith), 10 (Crimson Court).
// Built on the owner-supplied coin / stack / pouch art (core/rpgasset/coins). Loaded after purseA/B/C so these replace the
// older versions of the same style numbers; styles 1, 4, 5, 6, 7 are untouched.
//   coin_<metal>_1..5   single coin -> scatter -> stack -> tall stack with leaning coins -> big pile
//   stack_<metal>_1..5  1 coin -> 2 -> 5 -> 10 -> cluster of four stacks
//   pouch_<metal>_1..5  empty pouch -> small -> tied -> large -> overflowing (used from 100 coins of a type)
const fs = require('fs');
const path = require('path');
const { Image, createCanvas } = require('canvas');

const DIR = path.join(__dirname, '..', '..', '..', 'rpgasset', 'coins');
const imgCache = new Map();
function img(kind, metal, tier) {
  const key = `${kind}_${metal}_${tier}`;
  if (imgCache.has(key)) return imgCache.get(key);
  let im = null;
  try { im = new Image(); im.src = fs.readFileSync(path.join(DIR, key + '.png')); } catch (e) { im = null; }
  imgCache.set(key, im);
  return im;
}
const coinTier = (n) => (n <= 0 ? 0 : n < 2 ? 1 : n < 5 ? 2 : n < 10 ? 3 : n < 25 ? 4 : 5);
// silver and bronze can never pass 99 (100 of them become the next metal), gold has no ceiling, so the pouch tiers differ
const pouchTier = (n, metal) => (metal === 'gold'
  ? (n >= 1000 ? 5 : n >= 250 ? 4 : n >= 100 ? 3 : n >= 40 ? 2 : 0)
  : (n >= 95 ? 5 : n >= 80 ? 4 : n >= 60 ? 3 : n >= 40 ? 2 : 0));
const METALS = ['silver', 'gold', 'bronze'];

module.exports = function (M) {
  const { K, designs } = M;
  const { mk, out, T, TF, rnd, RR, softShadow, vignette, speckle, glowBlob, sparkle, cmpact, rgba, n, clamp } = K;

  // ---------- sprite drawing ----------
  /** draw a sprite bottom-centred at (cx, baseY) at k x native size; returns its box */
  function put(D, im, cx, baseY, k, o) {
    if (!im) return null;
    const opt = o || {}, c = D.c, w = im.width * k, h = im.height * k;
    if (opt.shadow !== false) softShadow(c, cx, baseY - 2, w * 0.46, Math.max(5, h * 0.06), opt.shadowA == null ? 0.42 : opt.shadowA);
    c.save();
    if (opt.alpha != null) c.globalAlpha = opt.alpha;
    if (opt.glow) { c.shadowColor = opt.glow; c.shadowBlur = opt.glowBlur || 26; }
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    if (opt.flip) { c.translate(cx, 0); c.scale(-1, 1); c.drawImage(im, -w / 2, baseY - h, w, h); } else c.drawImage(im, cx - w / 2, baseY - h, w, h);
    c.restore();
    return { x: cx - w / 2, y: baseY - h, w, h };
  }
  /** one denomination: pouch once it is 100+, otherwise coins growing with the amount. mode 'pile' | 'stack'. */
  function hoard(D, metal, count, cx, baseY, k, o) {
    const opt = o || {};
    const pt = pouchTier(count, metal);
    if (pt) {
      const box = put(D, img('pouch', metal, pt), cx, baseY, k * (opt.pouchK || 1), opt);
      if (pt < 5 && opt.side !== false) put(D, img('stack', metal, pt >= 3 ? 4 : 3), cx + (opt.sideDx || 150) * k, baseY + 4, k * 0.9, opt);
      return box;
    }
    const t = coinTier(count);
    if (!t) {
      if (opt.empty) return opt.empty(cx, baseY, k);
      return put(D, img('pouch', metal, 1), cx, baseY, k * 0.9, Object.assign({}, opt, { alpha: 0.35, shadowA: 0.2 }));   // an empty pouch lying flat
    }
    return put(D, img(opt.mode === 'stack' ? 'stack' : 'coin', metal, t), cx, baseY, k, opt);
  }
  const topMetal = (D) => (D.s.gold > 0 ? 'gold' : D.s.silver > 0 ? 'silver' : 'bronze');
  const amount = (D, m) => D.s[m] || 0;
  const rankHearts = (r) => ({ F: 1, E: 2, D: 2, C: 3, B: 4, A: 4, S: 5, SS: 5, SSS: 5 }[String(r || '').toUpperCase()] || 1);

  // =====================================================================================================================
  // 10  CRIMSON COURT - red velvet court, ornate gold frame, crowned title, a purse on a tasselled cushion
  // =====================================================================================================================
  designs[10] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const GL = '#e2bb55', GD = '#9a7424', GH = '#fff0b0';
    // velvet wall with a faint damask
    const bg = c.createRadialGradient(W / 2, 430, 80, W / 2, 470, 800); bg.addColorStop(0, '#a01a2e'); bg.addColorStop(0.55, '#6e0e1e'); bg.addColorStop(1, '#2e050c');
    c.fillStyle = bg; c.fillRect(0, 0, W, Ht);
    c.save(); c.globalAlpha = 0.10; c.strokeStyle = GL; c.lineWidth = 2;
    for (let y = 70; y < Ht; y += 84) for (let x = ((y / 84) % 2) * 42 + 40; x < W; x += 84) {
      c.beginPath(); c.moveTo(x, y - 20); c.bezierCurveTo(x + 16, y - 6, x + 16, y + 8, x, y + 22); c.bezierCurveTo(x - 16, y + 8, x - 16, y - 6, x, y - 20); c.stroke();
      c.beginPath(); c.arc(x, y + 1, 3, 0, Math.PI * 2); c.stroke();
    }
    c.restore();
    // double gold frame with scrolled corners
    const gold = (x0, y0, x1, y1) => { const g = c.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, GH); g.addColorStop(0.35, GL); g.addColorStop(0.7, GD); g.addColorStop(1, GL); return g; };
    c.lineWidth = 9; c.strokeStyle = gold(0, 0, W, Ht); RR(c, 26, 26, W - 52, Ht - 52, 16); c.stroke();
    c.lineWidth = 3; c.strokeStyle = GL; RR(c, 48, 48, W - 96, Ht - 96, 10); c.stroke();
    for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      c.save(); c.translate(sx ? W : 0, sy ? Ht : 0); c.scale(sx ? -1 : 1, sy ? -1 : 1);
      c.strokeStyle = gold(0, 0, 160, 160); c.lineWidth = 5; c.lineCap = 'round';
      c.beginPath(); c.moveTo(60, 150); c.bezierCurveTo(60, 100, 90, 70, 150, 62); c.stroke();
      c.beginPath(); c.moveTo(150, 62); c.bezierCurveTo(184, 58, 196, 86, 172, 94); c.bezierCurveTo(156, 98, 150, 84, 162, 80); c.stroke();
      c.beginPath(); c.moveTo(60, 150); c.bezierCurveTo(58, 184, 84, 196, 92, 172); c.bezierCurveTo(96, 156, 82, 150, 78, 162); c.stroke();
      c.fillStyle = gold(0, 0, 80, 80); c.beginPath(); c.moveTo(70, 70); c.lineTo(94, 78); c.lineTo(78, 94); c.closePath(); c.fill();
      for (let i = 0; i < 3; i++) { c.beginPath(); c.ellipse(110 + i * 30, 54 - i * 4, 9, 5, -0.5 + i * 0.2, 0, Math.PI * 2); c.fill(); }
      c.restore();
    }
    for (const [x, y] of [[W / 2, 38], [W / 2, Ht - 38], [38, Ht / 2], [W - 38, Ht / 2]]) { c.fillStyle = gold(x - 14, y - 14, x + 14, y + 14); c.beginPath(); c.moveTo(x, y - 14); c.lineTo(x + 14, y); c.lineTo(x, y + 14); c.lineTo(x - 14, y); c.closePath(); c.fill(); }
    // crown
    const crown = (cx, cy, s) => {
      c.save(); c.translate(cx, cy); c.scale(s, s);
      c.beginPath(); c.moveTo(-60, 22); c.lineTo(-68, -26); c.lineTo(-34, -2); c.lineTo(-18, -40); c.lineTo(0, -4); c.lineTo(18, -40); c.lineTo(34, -2); c.lineTo(68, -26); c.lineTo(60, 22); c.closePath();
      c.fillStyle = gold(-60, -40, 60, 22); c.fill(); c.strokeStyle = GD; c.lineWidth = 2.5; c.stroke();
      c.fillStyle = '#3d0a14'; c.fillRect(-60, 14, 120, 12); c.fillStyle = gold(-60, 14, 60, 26); c.fillRect(-60, 12, 120, 5);
      for (const [gx, gy, col] of [[-68, -28, '#e8c860'], [0, -8, '#5ad0ff'], [68, -28, '#e8c860'], [-18, -42, '#ff5a6e'], [18, -42, '#ff5a6e']]) { c.fillStyle = col; c.beginPath(); c.arc(gx, gy, 6, 0, Math.PI * 2); c.fill(); c.strokeStyle = GD; c.lineWidth = 1.5; c.stroke(); }
      c.restore();
    };
    crown(W / 2, 102, 1.15);
    // title
    const cx = W / 2;
    T(D, 'THE COIN PURSE OF', cx, 178, h.LABEL(26), GL);
    TF(D, D.name, cx, 262, (px) => `700 ${px}px "Cinzel Deco", serif`, 560, 84, 34, '#f8e8b0');
    if (D.sub) TF(D, D.sub, cx, 306, (px) => `italic ${px}px "IM Fell Italic", serif`, 520, 30, 16, '#f0cfa8');
    c.strokeStyle = GL; c.lineWidth = 2; c.beginPath(); c.moveTo(250, 326); c.lineTo(W - 250, 326); c.stroke(); sparkle(c, cx, 326, 12, GL);
    // laurels: a curved stem with leaf pairs set along its tangent
    for (const side of [-1, 1]) {
      c.save(); c.translate(cx + side * 398, 560); c.scale(side, 1);
      const B = (t) => { const u = 1 - t, X = [0, -78, -78, 0], Y = [170, 100, -100, -170]; return [u * u * u * X[0] + 3 * u * u * t * X[1] + 3 * u * t * t * X[2] + t * t * t * X[3], u * u * u * Y[0] + 3 * u * u * t * Y[1] + 3 * u * t * t * Y[2] + t * t * t * Y[3], 3 * u * u * (X[1] - X[0]) + 6 * u * t * (X[2] - X[1]) + 3 * t * t * (X[3] - X[2]), 3 * u * u * (Y[1] - Y[0]) + 6 * u * t * (Y[2] - Y[1]) + 3 * t * t * (Y[3] - Y[2])]; };
      c.strokeStyle = GD; c.lineWidth = 5; c.lineCap = 'round'; c.beginPath(); for (let t = 0; t <= 1.001; t += 0.05) { const [x, y] = B(t); t === 0 ? c.moveTo(x, y) : c.lineTo(x, y); } c.stroke();
      for (let t = 0.06; t < 0.97; t += 0.085) {
        const [x, y, dx, dy] = B(t), ang = Math.atan2(dy, dx), len = 30 - Math.abs(t - 0.5) * 16;
        for (const sgn of [-1, 1]) { c.save(); c.translate(x, y); c.rotate(ang + sgn * 0.75); c.fillStyle = gold(0, -10, len, 10); c.beginPath(); c.ellipse(len * 0.5, 0, len * 0.5, 8.5, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = GD; c.lineWidth = 1.5; c.stroke(); c.restore(); }
      }
      c.fillStyle = '#d83a4a'; for (let k = 0; k < 3; k++) { const [x, y] = B(0.92 - k * 0.1); c.beginPath(); c.arc(x + 12, y + 6, 6, 0, Math.PI * 2); c.fill(); }
      c.restore();
    }
    // velvet cushion with gold piping + tassels
    const cy = 700;
    softShadow(c, cx, cy + 34, 380, 36, 0.6);
    const cush = () => { c.beginPath(); c.moveTo(cx - 330, cy - 6); c.bezierCurveTo(cx - 250, cy - 52, cx + 250, cy - 52, cx + 330, cy - 6); c.bezierCurveTo(cx + 350, cy + 20, cx + 350, cy + 36, cx + 330, cy + 58); c.bezierCurveTo(cx + 200, cy + 86, cx - 200, cy + 86, cx - 330, cy + 58); c.bezierCurveTo(cx - 350, cy + 36, cx - 350, cy + 20, cx - 330, cy - 6); c.closePath(); };
    cush(); const cg = c.createLinearGradient(0, cy - 50, 0, cy + 86); cg.addColorStop(0, '#d02a42'); cg.addColorStop(0.5, '#8e1426'); cg.addColorStop(1, '#4a0814'); c.fillStyle = cg; c.fill();
    c.lineWidth = 5; c.strokeStyle = gold(cx - 330, 0, cx + 330, 0); c.stroke();
    c.save(); cush(); c.clip(); c.strokeStyle = 'rgba(255,140,150,0.16)'; c.lineWidth = 3; for (let i = -6; i <= 6; i++) { c.beginPath(); c.moveTo(cx + i * 56, cy - 40); c.quadraticCurveTo(cx + i * 40, cy + 20, cx + i * 62, cy + 86); c.stroke(); } c.restore();
    for (const sx of [-1, 1]) { const tx = cx + sx * 340; c.fillStyle = gold(tx - 12, cy, tx + 12, cy + 60); c.beginPath(); c.arc(tx, cy + 22, 12, 0, Math.PI * 2); c.fill(); c.beginPath(); c.moveTo(tx - 8, cy + 30); c.lineTo(tx + 8, cy + 30); c.lineTo(tx + 14, cy + 84); c.lineTo(tx - 14, cy + 84); c.closePath(); c.fill(); c.strokeStyle = GD; c.lineWidth = 1.5; for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(tx + i * 4, cy + 36); c.lineTo(tx + i * 5.5, cy + 82); c.stroke(); } }
    // the purse itself sits centre; each denomination dresses the cushion around it
    const top = topMetal(D), cnt = amount(D, top);
    const base = cy + 8, nothing = () => null;
    // centre: THE purse, sized by total wealth; sides: each metal in its own spot (nothing is drawn for a metal you do not have)
    put(D, img('pouch', top, pouchTier(cnt, top) || Math.max(3, Math.min(4, coinTier(cnt) + 1))), cx - 20, base + 8, 1.28);
    hoard(D, 'silver', amount(D, 'silver'), cx - 262, base + 14, 0.95, { mode: 'stack', sideDx: -125, empty: nothing });
    hoard(D, 'gold', amount(D, 'gold'), cx + 150, base + 34, 0.74, { mode: 'stack', side: false, empty: nothing });
    hoard(D, 'bronze', amount(D, 'bronze'), cx + 280, base + 12, 0.95, { mode: 'stack', sideDx: 125, empty: nothing });
    // denomination plaques
    [['silver', 'SILVER', 258, 168], ['gold', 'GOLD', 512, 192], ['bronze', 'BRONZE', 766, 168]].forEach(([k, lab, x, w]) => {
      const y = 790, hh = 100;
      softShadow(c, x, y + hh + 6, w * 0.6, 10, 0.45);
      RR(c, x - w / 2, y, w, hh, 12); const pg = c.createLinearGradient(0, y, 0, y + hh); pg.addColorStop(0, '#5e0e1c'); pg.addColorStop(1, '#350610'); c.fillStyle = pg; c.fill();
      c.lineWidth = 5; c.strokeStyle = gold(x - w / 2, y, x + w / 2, y + hh); c.stroke(); c.lineWidth = 1.5; c.strokeStyle = 'rgba(255,230,160,0.55)'; RR(c, x - w / 2 + 8, y + 8, w - 16, hh - 16, 8); c.stroke();
      T(D, lab, x, y + 29, h.LABEL(17), GL);
      TF(D, n(amount(D, k)), x, y + 80, (px) => `700 ${px}px "Cinzel", serif`, w - 34, 54, 22, k === top ? '#fff0b8' : '#f6e2c4');
    });
    // ribbon with the total
    const ry = 944; c.beginPath(); c.moveTo(312, ry - 26); c.lineTo(W - 312, ry - 26); c.lineTo(W - 280, ry); c.lineTo(W - 312, ry + 26); c.lineTo(312, ry + 26); c.lineTo(280, ry); c.closePath();
    c.fillStyle = gold(312, ry - 26, W - 312, ry + 26); c.fill(); c.strokeStyle = GD; c.lineWidth = 3; c.stroke();
    TF(D, cmpact(D), cx, ry + 12, (px) => `700 ${px}px "Cinzel", serif`, 360, 40, 20, '#4a0a14');
    if (D.rank) { c.beginPath(); c.arc(112, 930, 40, 0, Math.PI * 2); c.fillStyle = gold(72, 890, 152, 970); c.fill(); c.strokeStyle = GD; c.lineWidth = 3; c.stroke(); c.beginPath(); c.arc(112, 930, 31, 0, Math.PI * 2); c.fillStyle = '#6a0e1c'; c.fill(); T(D, D.rank.slice(0, 2), 112, 942, `700 32px "Cinzel Deco", serif`, '#f6e2a0'); }
    vignette(c, W, Ht, 0.34);
    return out(D);
  };

  // ---------- pixel sprites (Retro Court): shrink the art, flatten to a small palette, add a dark outline ----------
  const pxCache = new Map();
  function pxSprite(kind, metal, tier, tw, levels0) {
    const levels = levels0 || 7;
    const key = `${kind}_${metal}_${tier}_${tw}_${levels}`;
    if (pxCache.has(key)) return pxCache.get(key);
    const im = img(kind, metal, tier); if (!im) { pxCache.set(key, null); return null; }
    const th = Math.max(2, Math.round(im.height * tw / im.width));
    const cv = createCanvas(tw + 2, th + 2), g = cv.getContext('2d');
    g.imageSmoothingEnabled = true; g.drawImage(im, 1, 1, tw, th);
    const d = g.getImageData(0, 0, tw + 2, th + 2), a = d.data, W2 = tw + 2, H2 = th + 2, q = 255 / (levels - 1);
    const solid = new Uint8Array(W2 * H2);
    for (let i = 0; i < W2 * H2; i++) { const on = a[i * 4 + 3] > 110; solid[i] = on ? 1 : 0; a[i * 4 + 3] = on ? 255 : 0; if (on) for (let k = 0; k < 3; k++) a[i * 4 + k] = Math.round(a[i * 4 + k] / q) * q; }
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
      const i = y * W2 + x; if (solid[i]) continue;
      if ((x > 0 && solid[i - 1]) || (x < W2 - 1 && solid[i + 1]) || (y > 0 && solid[i - W2]) || (y < H2 - 1 && solid[i + W2])) { a[i * 4] = 18; a[i * 4 + 1] = 12; a[i * 4 + 2] = 30; a[i * 4 + 3] = 255; }
    }
    g.putImageData(d, 0, 0); pxCache.set(key, cv); return cv;
  }
  function pxPut(c, cv, cx, baseY) { if (!cv) return; c.drawImage(cv, Math.round(cx - cv.width / 2), Math.round(baseY - cv.height)); }
  const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
  function pxHeart(c, x, y, fill, dark) { HEART.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === 'X') { c.fillStyle = (j < 2 && i < 3) ? '#ffffff' : fill; c.fillRect(x + i, y + j, 1, 1); } })); c.fillStyle = dark; for (let i = 0; i < 7; i++) { if (HEART[5][i] === 'X') c.fillRect(x + i, y + 6, 1, 1); } }

  // =====================================================================================================================
  // 3  RETRO COURT - an 8-bit RPG inventory screen (drawn on a 256x256 grid, scaled up with hard pixels)
  // =====================================================================================================================
  designs[3] = function (P, o) {
    const D = mk(o, 256, 256); const { c, W, Ht } = D; c.antialias = 'none'; c.patternQuality = 'nearest'; c.imageSmoothingEnabled = false;
    const PX = (px) => `${px}px "Press Start 2P", monospace`;
    // dithered night-blue panel inside a riveted steel frame
    c.fillStyle = '#0a1432'; c.fillRect(0, 0, W, Ht);
    for (let y = 0; y < Ht; y += 2) for (let x = (y / 2) % 2; x < W; x += 2) { c.fillStyle = y < 140 ? '#10204a' : '#0d1a3e'; c.fillRect(x, y, 1, 1); }
    c.fillStyle = '#6a7898'; c.fillRect(0, 0, W, Ht); c.fillStyle = '#2c3552'; c.fillRect(3, 3, W - 6, Ht - 6); c.fillStyle = '#9aa8c8'; c.fillRect(0, 0, W, 2); c.fillRect(0, 0, 2, Ht); c.fillStyle = '#3a4466'; c.fillRect(0, Ht - 2, W, 2); c.fillRect(W - 2, 0, 2, Ht);
    c.fillStyle = '#0c1736'; c.fillRect(7, 7, W - 14, Ht - 14);
    for (let y = 7; y < Ht - 7; y += 2) for (let x = 7 + ((y / 2) % 2); x < W - 7; x += 2) { c.fillStyle = y < 150 ? '#12275a' : '#0e1c44'; c.fillRect(x, y, 1, 1); }
    for (const [x, y] of [[4, 4], [W - 6, 4], [4, Ht - 6], [W - 6, Ht - 6]]) { c.fillStyle = '#c8d2ea'; c.fillRect(x, y, 2, 2); c.fillStyle = '#4a5578'; c.fillRect(x + 1, y + 1, 1, 1); }
    // title plaque
    c.fillStyle = '#0a1a3c'; c.fillRect(14, 11, W - 28, 34); c.fillStyle = '#5b86d6'; c.fillRect(14, 11, W - 28, 1); c.fillRect(14, 44, W - 28, 1); c.fillRect(14, 11, 1, 34); c.fillRect(W - 15, 11, 1, 34); c.fillStyle = '#233f7a'; c.fillRect(15, 12, W - 30, 1);
    T(D, 'THE COIN PURSE OF', W / 2, 22, PX(6), '#9cc0ff');
    TF(D, D.name.toUpperCase(), W / 2, 34, PX, W - 52, 10, 6, '#ffffff');
    if (D.sub) TF(D, D.sub, W / 2, 42, PX, W - 52, 6, 6, '#7fa4e0');
    // hearts (rank) + a power bar (wealth)
    const hearts = rankHearts(D.rank);
    for (let i = 0; i < 5; i++) pxHeart(c, 17 + i * 9, 50, i < hearts ? '#ff3b4a' : '#4a2a44', '#7a1020');
    const lv = clamp(Math.log10(D.total + 10) / 6.5, 0.08, 1);
    c.fillStyle = '#05102a'; c.fillRect(176, 51, 62, 7); c.fillStyle = '#6aa0ff'; c.fillRect(176, 51, 62, 1); c.fillRect(176, 57, 62, 1);
    for (let i = 0; i < 15; i++) { c.fillStyle = i / 15 < lv ? (i < 5 ? '#3ddc6a' : i < 10 ? '#ffd23a' : '#ff6a3a') : '#1a2a58'; c.fillRect(178 + i * 4, 53, 3, 3); }
    // the room: back wall, wooden table
    c.fillStyle = '#0a1738'; c.fillRect(14, 64, W - 28, 62);
    for (let y = 64; y < 126; y += 8) for (let x = 14 + ((y / 8) % 2) * 8; x < W - 14; x += 16) { c.fillStyle = '#12285a'; c.fillRect(x, y, 15, 1); c.fillRect(x, y, 1, 8); }
    for (const tx of [30, 226]) { c.fillStyle = '#5a3a1e'; c.fillRect(tx - 1, 78, 3, 10); c.fillStyle = '#ffd24a'; c.fillRect(tx - 1, 73, 3, 5); c.fillStyle = '#ff7a2a'; c.fillRect(tx, 71, 1, 3); }   // wall torches
    const TY = 124; c.fillStyle = '#d29a58'; c.fillRect(12, TY, W - 24, 5); c.fillStyle = '#f0c27a'; c.fillRect(12, TY, W - 24, 1); c.fillStyle = '#9a6a38'; c.fillRect(12, TY + 5, W - 24, 15); c.fillStyle = '#7a4e28'; c.fillRect(12, TY + 12, W - 24, 8);
    for (let x = 28; x < W - 14; x += 44) { c.fillStyle = '#6a4222'; c.fillRect(x, TY + 5, 1, 15); }
    c.fillStyle = '#4a2e16'; c.fillRect(24, TY + 20, 8, 12); c.fillRect(W - 32, TY + 20, 8, 12);
    // coins on the table: pouch once a metal is plentiful
    const lvlK = (m) => amount(D, m);
    const show = (metal, cx, tw) => {
      const cnt = lvlK(metal); const pt = pouchTier(cnt, metal);
      if (pt) { pxPut(c, pxSprite('pouch', metal, pt, 38), cx, TY + 2); return; }
      const t = coinTier(cnt);
      if (!t) { c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(cx - 9, TY - 1, 18, 2); return; }
      pxPut(c, pxSprite('stack', metal, t, t === 5 ? 46 : t === 4 ? 22 : t === 3 ? 22 : 24), cx, TY + 2);
    };
    const top = topMetal(D), cnt = amount(D, top);
    pxPut(c, pxSprite('pouch', top, pouchTier(cnt, top) || Math.max(3, Math.min(4, coinTier(cnt) + 1)), 54), 124, TY + 3);
    show('silver', 58, 28); show('gold', 184, 28); show('bronze', 224, 28);
    // denomination boxes
    [['SILVER', 'silver', 14, '#c9d4ee'], ['GOLD', 'gold', 92, '#ffcf3a'], ['BRONZE', 'bronze', 170, '#ff7a54']].forEach(([lab, k, x, col]) => {
      c.fillStyle = '#071230'; c.fillRect(x, 158, 72, 34); c.fillStyle = col; c.fillRect(x, 158, 72, 2); c.fillRect(x, 190, 72, 2); c.fillRect(x, 158, 2, 34); c.fillRect(x + 70, 158, 2, 34);
      c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(x + 2, 160, 68, 1);
      T(D, lab, x + 36, 172, PX(6), col); TF(D, n(amount(D, k)), x + 36, 186, PX, 62, 12, 6, '#ffffff');
    });
    // total plate
    c.fillStyle = '#2a3452'; c.fillRect(50, 202, W - 100, 24); c.fillStyle = '#8c9ac0'; c.fillRect(50, 202, W - 100, 2); c.fillRect(50, 202, 2, 24); c.fillStyle = '#141c34'; c.fillRect(50, 224, W - 100, 2); c.fillRect(W - 52, 202, 2, 24);
    c.fillStyle = '#060d22'; c.fillRect(56, 207, W - 112, 14); TF(D, cmpact(D), W / 2, 218, PX, W - 124, 9, 5, '#ffe27a');
    if (D.rank) { c.fillStyle = '#7a1020'; c.fillRect(205, 202, 34, 24); c.fillStyle = '#ff5a6a'; c.fillRect(205, 202, 34, 2); T(D, 'RANK', 222, 213, PX(6), '#ffd0d6'); T(D, D.rank.slice(0, 2), 222, 222, PX(8), '#ffffff'); }
    T(D, 'PRESS START', W / 2, 242, PX(6), '#5b86d6');
    // scale up with hard pixels
    const big = createCanvas(1024, 1024), bc = big.getContext('2d'); bc.imageSmoothingEnabled = false; bc.drawImage(D.cv, 0, 0, 1024, 1024);
    const sc = bc.createLinearGradient(0, 0, 0, 1024); bc.fillStyle = 'rgba(0,0,0,0.10)'; for (let y = 0; y < 1024; y += 4) bc.fillRect(0, y, 1024, 1); void sc;
    return big.toBuffer('image/jpeg', { quality: 0.95 });
  };

  const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
  const MCOL = { gold: '255,214,100', silver: '190,215,255', bronze: '255,160,100' };

  // =====================================================================================================================
  // 2  GOLDEN ARCANUM - an arcane observatory: three levitating rune pedestals under a gold astrolabe dome
  // =====================================================================================================================
  designs[2] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const R = rnd(21); const GL = '#e6c15a', GD = '#8f6c1c', GH = '#fff1b4'; const cx = W / 2;
    const bg = c.createRadialGradient(cx, 330, 40, cx, 420, 900); bg.addColorStop(0, '#3a2480'); bg.addColorStop(0.5, '#1a0f48'); bg.addColorStop(1, '#070420'); c.fillStyle = bg; c.fillRect(0, 0, W, Ht);
    glowBlob(c, 190, 250, 330, '130,80,230', 0.28); glowBlob(c, 850, 420, 300, '40,170,190', 0.20); glowBlob(c, 520, 760, 380, '200,120,255', 0.16);
    speckle(c, 0, 0, W, Ht, 220, 2, '255,245,210', 0.2, 0.9);
    for (let i = 0; i < 26; i++) sparkle(c, R() * W, R() * 620, 3 + R() * 6, `rgba(255,240,190,${0.35 + R() * 0.5})`);
    // astrolabe dome behind the title: concentric gold arcs with ticks and small planets
    c.save(); c.translate(cx, 330);
    for (const [r, lw, a] of [[330, 5, 0.9], [300, 2, 0.7], [262, 3, 0.8], [210, 2, 0.5]]) { c.strokeStyle = `rgba(230,193,90,${a})`; c.lineWidth = lw; c.beginPath(); c.arc(0, 0, r, Math.PI * 1.04, Math.PI * 1.96); c.stroke(); }
    for (let i = 0; i <= 48; i++) { const ang = Math.PI * 1.04 + (i / 48) * Math.PI * 0.92, r0 = 300, r1 = i % 4 === 0 ? 276 : 288; c.strokeStyle = 'rgba(230,193,90,0.8)'; c.lineWidth = i % 4 === 0 ? 3 : 1.5; c.beginPath(); c.moveTo(Math.cos(ang) * r0, Math.sin(ang) * r0); c.lineTo(Math.cos(ang) * r1, Math.sin(ang) * r1); c.stroke(); }
    for (const [ang, r, col, sz] of [[1.2, 262, '#8cf0e0', 11], [1.5, 300, '#ffd66e', 14], [1.78, 262, '#ff9ad8', 10], [1.35, 210, '#b8a0ff', 8]]) { const x = Math.cos(Math.PI * ang) * r, y = Math.sin(Math.PI * ang) * r; glowBlob(c, x, y, sz * 3.2, '255,235,170', 0.5); c.fillStyle = col; c.beginPath(); c.arc(x, y, sz, 0, Math.PI * 2); c.fill(); c.strokeStyle = GH; c.lineWidth = 2; c.stroke(); }
    c.restore();
    c.save(); c.font = h.LABEL(22); c.textAlign = 'center'; c.lineJoin = 'round'; c.lineWidth = 9; c.strokeStyle = 'rgba(14,8,48,0.95)'; c.strokeText('T H E   A R C A N E   T R E A S U R Y', cx, 108); c.fillStyle = GL; c.fillText('T H E   A R C A N E   T R E A S U R Y', cx, 108); c.restore();
    TF(D, D.name, cx, 196, (px) => `700 ${px}px "Cinzel Deco", serif`, 560, 92, 36, '#fdeec0');
    if (D.sub) TF(D, D.sub, cx, 244, (px) => `italic ${px}px "IM Fell Italic", serif`, 520, 30, 16, '#d6c6ff');
    c.strokeStyle = GL; c.lineWidth = 2; c.beginPath(); c.moveTo(290, 268); c.lineTo(W - 290, 268); c.stroke(); sparkle(c, cx, 268, 12, GH);
    // pedestals + levitating hoards
    const ped = (k, x, y, rx, big) => {
      const col = MCOL[k], cnt = amount(D, k), lit = cnt > 0 ? clamp(0.5 + Math.log10(cnt + 1) / 4, 0.5, 1) : 0.25;
      // light beam
      const bm = c.createLinearGradient(0, y - 420, 0, y); bm.addColorStop(0, `rgba(${col},0)`); bm.addColorStop(1, `rgba(${col},${0.16 * lit})`);
      c.fillStyle = bm; c.beginPath(); c.moveTo(x - rx * 0.7, y); c.lineTo(x - rx * 0.28, y - 400); c.lineTo(x + rx * 0.28, y - 400); c.lineTo(x + rx * 0.7, y); c.closePath(); c.fill();
      // stone disc
      softShadow(c, x, y + 34, rx * 1.1, 20, 0.55);
      const dg = c.createLinearGradient(0, y - 12, 0, y + 46); dg.addColorStop(0, '#5c4a98'); dg.addColorStop(1, '#241a4e');
      c.fillStyle = dg; c.beginPath(); c.ellipse(x, y + 22, rx, rx * 0.26, 0, 0, Math.PI * 2); c.fill(); c.fillRect(x - rx, y, rx * 2, 22);
      c.fillStyle = '#2c2062'; c.beginPath(); c.ellipse(x, y + 22, rx, rx * 0.26, 0, 0, Math.PI); c.fill();
      c.fillStyle = dg; c.beginPath(); c.ellipse(x, y, rx, rx * 0.26, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = GL; c.lineWidth = 3; c.beginPath(); c.ellipse(x, y, rx, rx * 0.26, 0, 0, Math.PI * 2); c.stroke();
      // rune ring
      c.save(); c.shadowColor = `rgba(${col},0.9)`; c.shadowBlur = 14; c.strokeStyle = `rgba(${col},${0.85 * lit})`; c.lineWidth = 2; c.beginPath(); c.ellipse(x, y, rx * 0.8, rx * 0.2, 0, 0, Math.PI * 2); c.stroke();
      c.font = `${Math.round(rx * 0.12)}px "Noto Runic", serif`; c.textAlign = 'center'; c.fillStyle = `rgba(${col},${lit})`;
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; c.fillText(RUNES[(i * 3 + Math.round(x)) % RUNES.length], x + Math.cos(a) * rx * 0.9, y + Math.sin(a) * rx * 0.24 + 4); }
      c.restore();
      // floating hoard
      const bob = big ? 0 : 8;
      hoard(D, k, cnt, x, y - 30 - bob, big ? 1.1 : 0.92, { mode: 'pile', glow: `rgba(${col},0.85)`, glowBlur: 30, shadow: false, empty: (ex, ey) => { c.save(); c.setLineDash([8, 8]); c.strokeStyle = `rgba(${col},0.5)`; c.lineWidth = 2; c.beginPath(); c.ellipse(ex, ey - 6, 62, 18, 0, 0, Math.PI * 2); c.stroke(); c.restore(); return null; }, sideDx: 0, side: false });
      for (let i = 0; i < 9; i++) sparkle(c, x + (R() - 0.5) * rx * 1.6, y - 40 - R() * 220, 2 + R() * 4, `rgba(${col},${0.4 + R() * 0.5})`);
    };
    ped('silver', 215, 742, 150, false); ped('bronze', 809, 742, 150, false); ped('gold', cx, 648, 190, true);
    // tablets
    [['silver', 'SILVER', 215, 188], ['gold', 'GOLD', cx, 214], ['bronze', 'BRONZE', 809, 188]].forEach(([k, lab, x, w]) => {
      const y = 806, hh = 100; const col = MCOL[k];
      RR(c, x - w / 2, y, w, hh, 16); const g = c.createLinearGradient(0, y, 0, y + hh); g.addColorStop(0, 'rgba(60,40,130,0.88)'); g.addColorStop(1, 'rgba(18,10,52,0.92)'); c.fillStyle = g; c.fill();
      c.lineWidth = 3.5; c.strokeStyle = GL; c.stroke(); c.lineWidth = 1.2; c.strokeStyle = `rgba(${col},0.7)`; RR(c, x - w / 2 + 7, y + 7, w - 14, hh - 14, 11); c.stroke();
      T(D, lab, x, y + 29, h.LABEL(17), `rgb(${col})`);
      TF(D, n(amount(D, k)), x, y + 80, (px) => `700 ${px}px "Cinzel", serif`, w - 34, 54, 22, '#fdeec0');
    });
    // total medallion
    const my = 958; c.save(); c.shadowColor = 'rgba(230,193,90,0.8)'; c.shadowBlur = 20; RR(c, cx - 190, my - 30, 380, 60, 30); const mg = c.createLinearGradient(0, my - 30, 0, my + 30); mg.addColorStop(0, '#fff1b4'); mg.addColorStop(0.5, '#e6c15a'); mg.addColorStop(1, '#a8801f'); c.fillStyle = mg; c.fill(); c.restore();
    c.strokeStyle = GD; c.lineWidth = 3; RR(c, cx - 190, my - 30, 380, 60, 30); c.stroke();
    TF(D, cmpact(D), cx, my + 14, (px) => `700 ${px}px "Cinzel", serif`, 330, 40, 20, '#2a1650');
    if (D.rank) { c.beginPath(); c.arc(100, 940, 44, 0, Math.PI * 2); c.fillStyle = '#1a0f48'; c.fill(); c.strokeStyle = GL; c.lineWidth = 4; c.stroke(); c.beginPath(); c.arc(100, 940, 36, 0, Math.PI * 2); c.strokeStyle = 'rgba(230,193,90,0.5)'; c.lineWidth = 1.5; c.stroke(); T(D, D.rank.slice(0, 2), 100, 954, `700 36px "Cinzel Deco", serif`, GH); }
    vignette(c, W, Ht, 0.38);
    return out(D);
  };

  // =====================================================================================================================
  // 8  NEON ARCADE - synthwave sunset behind three slot-reel windows, a marquee and an arcade score
  // =====================================================================================================================
  designs[8] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht } = D; const cx = W / 2; const PS = (px) => `${px}px "Press Start 2P", monospace`;
    const NEON = { silver: '#7ff0ff', gold: '#ffe14a', bronze: '#ff7ab8' };
    const sky = c.createLinearGradient(0, 0, 0, 560); sky.addColorStop(0, '#05010f'); sky.addColorStop(0.55, '#1c0642'); sky.addColorStop(1, '#5a0e6c'); c.fillStyle = sky; c.fillRect(0, 0, W, 560);
    speckle(c, 0, 0, W, 380, 90, 8, '255,255,255', 0.2, 0.8);
    // sun with slit stripes
    const sg = c.createLinearGradient(0, 250, 0, 560); sg.addColorStop(0, '#ffe45a'); sg.addColorStop(0.5, '#ff5aa6'); sg.addColorStop(1, '#a01cff');
    c.save(); c.beginPath(); c.arc(cx, 420, 250, Math.PI, Math.PI * 2); c.closePath(); c.clip(); c.fillStyle = sg; c.fillRect(0, 160, W, 400);
    for (let i = 0; i < 9; i++) { c.fillStyle = '#1c0642'; const yy = 380 + i * 22; c.fillRect(0, yy, W, 3 + i * 1.7); } c.restore();
    c.strokeStyle = '#2a0d5a'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, 548); for (let x = 0; x <= W; x += 32) c.lineTo(x, 548 - Math.abs(Math.sin(x * 0.011) * 60 + Math.sin(x * 0.029) * 26)); c.lineTo(W, 560); c.lineTo(0, 560); c.fillStyle = '#10042a'; c.fill();
    c.save(); c.shadowColor = '#ff3df0'; c.shadowBlur = 14; c.strokeStyle = '#ff3df0'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 548); for (let x = 0; x <= W; x += 32) c.lineTo(x, 548 - Math.abs(Math.sin(x * 0.011) * 60 + Math.sin(x * 0.029) * 26)); c.stroke(); c.restore();
    // perspective grid floor
    const fl = c.createLinearGradient(0, 560, 0, Ht); fl.addColorStop(0, '#12032c'); fl.addColorStop(1, '#06010f'); c.fillStyle = fl; c.fillRect(0, 560, W, Ht - 560);
    c.save(); c.shadowColor = '#37e8ff'; c.shadowBlur = 10; c.strokeStyle = 'rgba(55,232,255,0.8)'; c.lineWidth = 2;
    for (let i = -16; i <= 16; i++) { c.beginPath(); c.moveTo(cx + i * 16, 560); c.lineTo(cx + i * 150, Ht); c.stroke(); }
    for (let i = 0; i < 12; i++) { const y = 560 + Math.pow(i / 12, 2.1) * (Ht - 560); c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); } c.restore();
    // marquee
    RR(c, 90, 26, W - 180, 112, 22); c.fillStyle = '#0c0224'; c.fill(); c.save(); c.shadowColor = '#ff3df0'; c.shadowBlur = 20; c.strokeStyle = '#ff3df0'; c.lineWidth = 5; c.stroke(); c.restore();
    for (let i = 0; i < 30; i++) { const bx = 118 + i * ((W - 236) / 29); for (const by of [38, 126]) { c.fillStyle = i % 2 ? '#ffe14a' : '#ff7ab8'; c.beginPath(); c.arc(bx, by, 4, 0, Math.PI * 2); c.fill(); } }
    c.save(); c.shadowColor = '#37e8ff'; c.shadowBlur = 16; T(D, 'PLAYER 1', cx, 66, PS(15), '#7ff0ff'); c.restore();
    c.save(); c.shadowColor = '#ff3df0'; c.shadowBlur = 22; TF(D, D.name.toUpperCase(), cx, 112, PS, W - 260, 38, 16, '#ffd6fb'); c.restore();
    if (D.sub) TF(D, D.sub.toUpperCase(), cx, 160, PS, W - 260, 14, 9, '#9fe9ff');
    // three slot-reel windows
    [['silver', 'SILVER', 190], ['gold', 'GOLD', cx], ['bronze', 'BRONZE', 834]].forEach(([k, lab, x]) => {
      const col = NEON[k], cnt = amount(D, k), w = k === 'gold' ? 262 : 236, y0 = 200, hh = 330;
      c.save(); c.shadowColor = col; c.shadowBlur = 26; RR(c, x - w / 2, y0, w, hh, 22); c.fillStyle = '#07021a'; c.fill(); c.lineWidth = 6; c.strokeStyle = col; c.stroke(); c.restore();
      const gg = c.createLinearGradient(0, y0, 0, y0 + hh); gg.addColorStop(0, 'rgba(255,255,255,0.10)'); gg.addColorStop(0.5, 'rgba(255,255,255,0)'); gg.addColorStop(1, 'rgba(255,255,255,0.08)');
      c.save(); RR(c, x - w / 2 + 6, y0 + 6, w - 12, hh - 12, 17); c.clip(); const ig = c.createRadialGradient(x, y0 + hh * 0.6, 10, x, y0 + hh * 0.6, w); ig.addColorStop(0, `${col}55`); ig.addColorStop(1, '#07021a'); c.fillStyle = ig; c.fillRect(x - w / 2, y0, w, hh);
      c.fillStyle = gg; c.fillRect(x - w / 2, y0, w, hh);
      for (let yy = y0; yy < y0 + hh; yy += 5) { c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(x - w / 2, yy, w, 2); }
      c.restore();
      c.save(); c.shadowColor = col; c.shadowBlur = 10; T(D, lab, x, y0 + 38, PS(15), col); c.restore();
      c.strokeStyle = `${col}aa`; c.lineWidth = 2; c.setLineDash([10, 8]); c.beginPath(); c.moveTo(x - w / 2 + 14, y0 + hh * 0.56); c.lineTo(x + w / 2 - 14, y0 + hh * 0.56); c.stroke(); c.setLineDash([]);
      // holographic hoard: chromatic fringe + neon glow
      const by = y0 + hh - 34, kk = (k === 'gold' ? 1.0 : 0.88);
      for (const [dx, tint] of [[-5, '#ff2d95'], [5, '#2de6ff']]) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.3; hoard(D, k, cnt, x + dx, by, kk, { mode: 'stack', shadow: false, side: false, empty: () => null }); c.restore(); void tint; }
      hoard(D, k, cnt, x, by, kk, { mode: 'stack', glow: col, glowBlur: 24, shadow: false, side: false, empty: (ex, ey) => { c.save(); c.setLineDash([8, 8]); c.strokeStyle = `${col}99`; c.lineWidth = 3; c.beginPath(); c.ellipse(ex, ey - 8, 64, 18, 0, 0, Math.PI * 2); c.stroke(); c.restore(); return null; } });
      // credit counter under the reel
      RR(c, x - w / 2 + 10, y0 + hh + 14, w - 20, 74, 12); c.fillStyle = '#07021a'; c.fill(); c.save(); c.shadowColor = col; c.shadowBlur = 12; c.strokeStyle = col; c.lineWidth = 3.5; c.stroke(); c.restore();
      c.save(); c.shadowColor = col; c.shadowBlur = 14; TF(D, n(cnt).padStart(2, '0'), x, y0 + hh + 66, PS, w - 56, 36, 16, '#ffffff'); c.restore();
    });
    // arcade score strip
    const sy = 690; RR(c, 150, sy, W - 300, 118, 20); c.fillStyle = '#07021a'; c.fill(); c.save(); c.shadowColor = '#ff3df0'; c.shadowBlur = 22; c.strokeStyle = '#ff3df0'; c.lineWidth = 5; c.stroke(); c.restore();
    c.save(); c.shadowColor = '#37e8ff'; c.shadowBlur = 10; T(D, 'S C O R E', cx, sy + 36, PS(14), '#7ff0ff'); c.restore();
    c.save(); c.shadowColor = '#ffe14a'; c.shadowBlur = 20; TF(D, cmpact(D), cx, sy + 92, PS, W - 400, 44, 18, '#fff2a0'); c.restore();
    // equalizer bars either side (heights follow what you hold)
    [['silver', 60], ['gold', 100], ['bronze', 140]].forEach(([k, bx], i) => { const lvl = amount(D, k) > 0 ? clamp(0.25 + Math.log10(amount(D, k) + 1) / 3.2, 0.25, 1) : 0.12; for (let b = 0; b < 3; b++) { const hh2 = 118 * lvl * (0.55 + 0.45 * Math.abs(Math.sin(b * 1.7 + i))); c.fillStyle = NEON[k]; c.save(); c.shadowColor = NEON[k]; c.shadowBlur = 10; c.fillRect(bx - 38 + b * 10 - i * 0, sy + 118 - hh2, 7, hh2); c.restore(); } });
    c.save(); c.shadowColor = '#ff3df0'; c.shadowBlur = 16; T(D, 'INSERT COIN', cx, 888, PS(26), '#ff9be8'); c.restore();
    c.save(); c.shadowColor = '#37e8ff'; c.shadowBlur = 8; T(D, `CREDIT ${String(Math.min(99, Math.floor(D.total / 100))).padStart(2, '0')}   RANK ${D.rank || '-'}`, cx, 950, PS(13), '#7ff0ff'); c.restore();
    for (let y = 0; y < Ht; y += 4) { c.fillStyle = 'rgba(0,0,0,0.13)'; c.fillRect(0, y, W, 1.5); }
    vignette(c, W, Ht, 0.36);
    return out(D);
  };

  // =====================================================================================================================
  // 9  RUNE MONOLITH - standing stones in a misty ruin; runes ignite with each fortune, offerings on the altar slabs
  // =====================================================================================================================
  designs[9] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const cx = W / 2; const R = rnd(91); const AM = '255,170,70';
    const sk = c.createLinearGradient(0, 0, 0, 700); sk.addColorStop(0, '#1d3a40'); sk.addColorStop(0.6, '#142a2e'); sk.addColorStop(1, '#0b1719'); c.fillStyle = sk; c.fillRect(0, 0, W, Ht);
    glowBlob(c, 922, 112, 230, '170,230,220', 0.30); c.fillStyle = 'rgba(230,248,240,0.9)'; c.beginPath(); c.arc(922, 112, 38, 0, Math.PI * 2); c.fill(); c.fillStyle = 'rgba(160,190,185,0.35)'; c.beginPath(); c.arc(910, 104, 12, 0, Math.PI * 2); c.fill();
    // far pines
    for (let i = 0; i < 34; i++) { const x = i * 32 + R() * 14, hgt = 90 + R() * 120, base = 640; c.fillStyle = i % 2 ? '#0d2024' : '#0a1a1d'; c.beginPath(); c.moveTo(x - 24, base); c.lineTo(x, base - hgt); c.lineTo(x + 24, base); c.closePath(); c.fill(); }
    const gr = c.createLinearGradient(0, 630, 0, Ht); gr.addColorStop(0, '#223a30'); gr.addColorStop(0.3, '#16281f'); gr.addColorStop(1, '#0a130f'); c.fillStyle = gr; c.fillRect(0, 636, W, Ht - 636);
    for (let i = 0; i < 6; i++) { c.fillStyle = `rgba(220,240,235,${0.05 + R() * 0.05})`; c.beginPath(); c.ellipse(R() * W, 650 + i * 52, 380, 30, 0, 0, Math.PI * 2); c.fill(); }
    // carved title tablet
    const stone = (x, y, w, hh, r) => { RR(c, x, y, w, hh, r); const g = c.createLinearGradient(0, y, 0, y + hh); g.addColorStop(0, '#7d8a82'); g.addColorStop(0.5, '#5c6963'); g.addColorStop(1, '#3e4944'); c.fillStyle = g; c.fill(); c.save(); RR(c, x, y, w, hh, r); c.clip(); speckle(c, x, y, w, hh, Math.round(w * hh / 260), Math.round(x + y), '20,30,26', 0.10, 0.34); speckle(c, x, y, w, hh, Math.round(w * hh / 520), Math.round(x * 3 + y), '220,235,226', 0.07, 0.2); c.restore(); c.lineWidth = 3; c.strokeStyle = '#26302c'; RR(c, x, y, w, hh, r); c.stroke(); c.strokeStyle = 'rgba(230,245,236,0.25)'; c.lineWidth = 1.5; RR(c, x + 4, y + 4, w - 8, hh - 8, r - 2); c.stroke(); };
    stone(190, 34, W - 380, 168, 18);
    const engr = (str, x, y, font, glow) => { c.font = font; c.textAlign = 'center'; c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillText(str, x + 2, y + 2); c.fillStyle = 'rgba(230,245,236,0.35)'; c.fillText(str, x - 1, y - 1); c.save(); if (glow) { c.shadowColor = `rgba(${AM},0.9)`; c.shadowBlur = 14; } c.fillStyle = glow ? '#ffc070' : '#2a342f'; c.fillText(str, x, y); c.restore(); };
    engr('THE COIN PURSE OF', cx, 82, h.LABEL(24), false);
    { const px = D.h.fit(c, D.name, (p) => `700 ${p}px "Cinzel Deco", serif`, W - 460, 80, 34); engr(D.name, cx, 150, `700 ${px}px "Cinzel Deco", serif`, true); }
    if (D.sub) { const px = D.h.fit(c, D.sub, (p) => `italic ${p}px "IM Fell Italic", serif`, W - 470, 28, 15); engr(D.sub, cx, 186, `italic ${px}px "IM Fell Italic", serif`, false); }
    // monoliths
    const MON = [['silver', 'SILVER', 205, 168, 380], ['gold', 'GOLD', cx, 214, 450], ['bronze', 'BRONZE', 819, 168, 350]];
    const GROUND = 668;
    MON.forEach(([k, lab, x, w, hgt]) => {
      const cnt = amount(D, k), lit = cnt <= 0 ? 0 : clamp(0.2 + Math.log10(cnt + 1) / 3.6, 0.2, 1);
      const top = GROUND - hgt; softShadow(c, x, GROUND + 6, w * 0.8, 20, 0.55);
      c.beginPath(); c.moveTo(x - w / 2, GROUND); c.lineTo(x - w / 2 + 6, top + 40); c.lineTo(x - w * 0.18, top); c.lineTo(x + w * 0.3, top + 10); c.lineTo(x + w / 2 - 4, top + 52); c.lineTo(x + w / 2, GROUND); c.closePath();
      const mg = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0); mg.addColorStop(0, '#46524c'); mg.addColorStop(0.45, '#7a877f'); mg.addColorStop(1, '#3a4540'); c.fillStyle = mg; c.fill();
      c.save(); c.clip(); speckle(c, x - w / 2, top, w, hgt, 260, Math.round(x), '15,25,20', 0.1, 0.38); speckle(c, x - w / 2, top, w, hgt, 90, Math.round(x) + 5, '230,240,232', 0.06, 0.2);
      c.strokeStyle = 'rgba(0,0,0,0.38)'; c.lineWidth = 2; for (let i = 0; i < 4; i++) { let px = x - w * 0.3 + R() * w * 0.6, py = top + 60 + R() * hgt * 0.7; c.beginPath(); c.moveTo(px, py); for (let j = 0; j < 4; j++) { px += (R() - 0.5) * 22; py += 14 + R() * 20; c.lineTo(px, py); } c.stroke(); }
      c.fillStyle = 'rgba(80,130,60,0.55)'; c.beginPath(); c.ellipse(x - w * 0.2, GROUND - 4, w * 0.4, 26, 0, Math.PI, Math.PI * 2); c.fill(); c.beginPath(); c.ellipse(x + w * 0.3, GROUND - 6, w * 0.22, 18, 0, Math.PI, Math.PI * 2); c.fill();
      c.restore(); c.strokeStyle = '#1f2a26'; c.lineWidth = 3; c.stroke();
      // runes: more ignite as the fortune grows
      const rows = Math.max(1, Math.floor((500 - (top + 92)) / 46) + 1), total = rows * 3, on = Math.round(total * lit);
      c.font = `30px "Noto Runic", serif`; c.textAlign = 'center';
      for (let r = 0; r < rows; r++) for (let q = 0; q < 3; q++) {
        const idx = r * 3 + q, glyph = RUNES[(idx * 7 + Math.round(x)) % RUNES.length], gx = x + (q - 1) * (w * 0.26), gy = top + 92 + r * 46;
        if (idx < on) { c.save(); c.shadowColor = `rgba(${AM},1)`; c.shadowBlur = 18; c.fillStyle = '#ffd08a'; c.fillText(glyph, gx, gy); c.restore(); } else { c.fillStyle = 'rgba(20,30,26,0.55)'; c.fillText(glyph, gx, gy); }
      }
      if (lit > 0) glowBlob(c, x, top + hgt * 0.5, w * 1.1, AM, 0.10 + lit * 0.12);
      // altar slab + offering
      const ay = GROUND + 34; softShadow(c, x, ay + 24, w * 0.95, 20, 0.5);
      c.fillStyle = '#58645d'; c.beginPath(); c.ellipse(x, ay + 14, w * 0.78, 30, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = '#323c37'; c.beginPath(); c.ellipse(x, ay + 24, w * 0.78, 26, 0, 0, Math.PI); c.fill(); c.fillRect(x - w * 0.78, ay + 14, w * 1.56, 10);
      c.fillStyle = '#7b8880'; c.beginPath(); c.ellipse(x, ay + 8, w * 0.78, 30, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(255,170,70,0.5)'; c.lineWidth = 2; c.beginPath(); c.ellipse(x, ay + 8, w * 0.6, 20, 0, 0, Math.PI * 2); c.stroke();
      hoard(D, k, cnt, x, ay + 14, k === 'gold' ? 0.96 : 0.82, { mode: 'pile', glow: `rgba(${AM},0.55)`, glowBlur: 20, side: false, empty: () => null });
    });
    // carved count tablets
    MON.forEach(([k, lab, x, w]) => { const y = 810, tw = Math.max(w + 16, 190); stone(x - tw / 2, y, tw, 100, 12); engr(lab, x, y + 30, h.LABEL(17), false); const px = D.h.fit(c, n(amount(D, k)), (p) => `700 ${p}px "Cinzel", serif`, tw - 36, 54, 22); engr(n(amount(D, k)), x, y + 80, `700 ${px}px "Cinzel", serif`, amount(D, k) > 0); });
    // total rune ring
    const ty = 950; c.save(); c.shadowColor = `rgba(${AM},0.8)`; c.shadowBlur = 18; RR(c, cx - 200, ty - 34, 400, 66, 33); const tg = c.createLinearGradient(0, ty - 34, 0, ty + 32); tg.addColorStop(0, '#6c7a72'); tg.addColorStop(1, '#3a4540'); c.fillStyle = tg; c.fill(); c.restore(); c.strokeStyle = '#ffb860'; c.lineWidth = 3; RR(c, cx - 200, ty - 34, 400, 66, 33); c.stroke();
    { const px = D.h.fit(c, cmpact(D), (p) => `700 ${p}px "Cinzel", serif`, 340, 40, 20); engr(cmpact(D), cx, ty + 14, `700 ${px}px "Cinzel", serif`, true); }
    if (D.rank) { c.beginPath(); c.arc(96, 952, 40, 0, Math.PI * 2); c.fillStyle = '#46524c'; c.fill(); c.strokeStyle = '#ffb860'; c.lineWidth = 3; c.stroke(); engr(D.rank.slice(0, 2), 96, 966, `700 34px "Cinzel Deco", serif`, true); }
    for (let i = 0; i < 26; i++) { const fx = R() * W, fy = 330 + R() * 560; glowBlob(c, fx, fy, 14 + R() * 10, AM, 0.7); c.fillStyle = '#ffe2b0'; c.beginPath(); c.arc(fx, fy, 1.8, 0, Math.PI * 2); c.fill(); }
    vignette(c, W, Ht, 0.42);
    return out(D);
  };

  M._d = { put, hoard, img, topMetal, amount, rankHearts, coinTier, pouchTier, METALS };
};
