'use strict';
const path = require('path');
const fs = require('fs');
const { Image, loadImage } = require('canvas');

const DIR = path.join(__dirname, '..', '..', '..', 'rpgasset', 'purse');
const cache = new Map();
const loaded = new Map();
function img(name) {
  if (loaded.has(name)) return loaded.get(name);
  if (cache.has(name)) return cache.get(name);
  let v = null;
  try { const i = new Image(); i.src = fs.readFileSync(path.join(DIR, name + '.png')); v = i; } catch (e) { v = null; }
  cache.set(name, v);
  return v;
}
try {
  if (typeof loadImage === 'function' && fs.existsSync(DIR)) {
    for (const f of fs.readdirSync(DIR)) {
      if (!f.endsWith('.png')) continue;
      loadImage(path.join(DIR, f)).then((i) => loaded.set(f.slice(0, -4), i)).catch(() => {});
    }
  }
} catch (e) { /* cosmetic */ }

module.exports = function (M) {
  const { K, designs } = M;
  const { mk, out, T, TF, RR, softShadow, vignette, sparkle, glowBlob, rgba, n, clamp, cmpact, rnd, glow } = K;

  function put(D, name, cx, baseY, th, alpha, drop) {
    const i = img(name); if (!i) return false;
    const w = i.width * th / i.height; const c = D.c;
    c.save(); if (alpha != null) c.globalAlpha = alpha;
    if (drop) { c.shadowColor = 'rgba(52,32,12,0.34)'; c.shadowBlur = 5; c.shadowOffsetX = 3; c.shadowOffsetY = 2; }
    c.drawImage(i, cx - w / 2, baseY - th, w, th); c.restore();
    return true;
  }
  function contact(D, cx, baseY, w, th, alpha) {
    const c = D.c; c.save();
    c.translate(cx + w * 0.07, baseY - th * 0.01); c.scale(1, 0.2);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, w * 0.5);
    g.addColorStop(0, `rgba(44,26,8,${alpha})`); g.addColorStop(0.55, `rgba(44,26,8,${alpha * 0.55})`); g.addColorStop(1, 'rgba(44,26,8,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, w * 0.5, 0, Math.PI * 2); c.fill(); c.restore();
  }
  function denom(D, kind, cx, baseY, count, dir, sc) {
    const k = kind; const s = sc || 1; const d = dir; const list = [];
    const A = (pre, idx, dx, th, al) => list.push([`${pre}_${k}_${idx}`, cx + dx * s * d, th * s, al]);
    if (count <= 0) A('stack', 0, 0, 40, 0.55);
    else if (count === 1) A('stack', 0, 0, 46);
    else if (count === 2) A('stack', 1, 0, 74);
    else if (count <= 6) A('stack', 2, 0, 118);
    else if (count <= 14) { A('bag', 1, 96, 118); A('stack', 3, -8, 190); A('pile', 0, -66, 58); }
    else if (count < 100) { A('bag', 2, 92, 150); A('stack', 3, -34, 196); A('pile', 0, -78, 66); }
    else if (count < 1000) { A('bag', 3, 104, 176); A('stack', 4, -52, 200); }
    else { A('bag', 4, 60, 214); A('stack', 4, -78, 168); A('pile', 3, 10, 120); }
    list.forEach(([nm, x, th, al]) => { const i = img(nm); if (i) contact(D, x, baseY, i.width * th / i.height * 0.92, th, 0.56 * (al == null ? 1 : al)); });
    list.forEach(([nm, x, th, al]) => put(D, nm, x, baseY, th, al, true));
  }
  K.sprites = { img, put, denom };
  const procHoard = K.hoard;
  K.hoard = function (D, cx, baseY, kind, count, sc, o) {
    if (!img('table')) return procHoard(D, cx, baseY, kind, count, sc, o);
    denom(D, kind, cx + 20, baseY, count, 1, (sc || 1) * 0.8);
  };


  function ensure() { return !!(img('table') && img('stack_gold_0') && img('bag_gold_3')); }

  const inkRule = (D, cx, y, w, color) => M.A.inkRule(D, cx, y, w, color);
  const oldRoyal = designs[7];

  const plate = () => { const k = '__plate'; if (loaded.has(k)) return loaded.get(k); if (cache.has(k)) return cache.get(k); let v = null; try { const i = new Image(); i.src = fs.readFileSync(path.join(DIR, 'royal_plate.jpg')); v = i; } catch (e) { v = null; } cache.set(k, v); return v; };
  try { if (typeof loadImage === 'function') loadImage(path.join(DIR, 'royal_plate.jpg')).then((i) => loaded.set('__plate', i)).catch(() => {}); } catch (e) { /* cosmetic */ }

  const plateRoyal = function (P, o, fallback) {
    const pl = plate();
    if (!pl || !ensure()) return fallback(P, o);
    const D = mk(o, 1024, 1024); const { c, W, Ht, h, s } = D; const INK = '#2f2218';
    c.drawImage(pl, 0, 0, W, Ht);
    TF(D, D.name, W / 2, 300, (px) => `700 ${px}px "Fell Reg", "IM Fell Italic", serif`, 500, 108, 44, INK);
    if (D.sub) TF(D, D.sub, W / 2, 352, (px) => `italic ${px}px "IM Fell Italic", serif`, 560, 38, 20, '#3d2e1c');
    const base = 630; const sc = 1.12;
    const fs2 = (v) => (v >= 100 ? 0.74 : sc);
    denom(D, 'silver', 298, base, s.silver, -1, fs2(s.silver));
    denom(D, 'gold', 512, base + 2, s.gold, 1, fs2(s.gold));
    denom(D, 'bronze', 742, base, s.bronze, 1, fs2(s.bronze));
    const hi = ['silver', 'gold', 'bronze'].reduce((a, b) => (s[b] > s[a] ? b : a), 'silver');
    [['silver', 'SILVER', 162, 391], ['gold', 'GOLD', 398, 626], ['bronze', 'BRONZE', 633, 862]].forEach(([k, lab, x0, x1]) => {
      const cx = (x0 + x1) / 2; const y0 = 692, hh = 134; const lit = k === hi;
      softShadow(c, cx, y0 + hh + 6, (x1 - x0) * 0.5, 9, 0.3);
      RR(c, x0, y0, x1 - x0, hh, 16); const g = c.createLinearGradient(0, y0, 0, y0 + hh);
      g.addColorStop(0, lit ? '#f0d29c' : '#f1e3c1'); g.addColorStop(1, lit ? '#e2b877' : '#e6d4aa'); c.fillStyle = g; c.fill();
      c.strokeStyle = '#7e6540'; c.lineWidth = 2.5; c.stroke();
      c.strokeStyle = 'rgba(255,250,232,0.6)'; c.lineWidth = 1.5; RR(c, x0 + 5, y0 + 5, x1 - x0 - 10, hh - 10, 12); c.stroke();
      T(D, lab, cx - 12, y0 + 50, `600 25px "Cinzel", serif`, '#3a2b1a');
      put(D, `stack_${k}_0`, x1 - 42, y0 + 50, 30);
      TF(D, n(s[k]), cx, y0 + 118, (px) => `700 ${px}px "Cinzel", serif`, x1 - x0 - 60, 74, 30, INK);
    });
    TF(D, cmpact(D), W / 2, 914, (px) => `700 ${px}px "Cinzel", serif`, 400, 44, 24, INK);
    if (D.rank) { c.save(); c.shadowColor = 'rgba(255,205,195,0.55)'; c.shadowOffsetY = 1.5; T(D, D.rank.slice(0, 2), 894, 924, `700 58px "Cinzel", serif`, '#4e0b10'); c.restore(); }
    return out(D);
  };

  const procRoyal = function (P, o) {
    if (!ensure()) return oldRoyal ? oldRoyal(P, o) : null;
    const D = mk(o, 1024, 1024); const { c, W, Ht, h, s } = D; const INK = '#2e2216', SEPIA = '#5a4630';
    M.A.parchment(c, 0, 0, W, Ht, 71, ['#eadcb8', '#e1cfa2', '#d3bb8c']);
    c.strokeStyle = SEPIA; c.lineWidth = 3; c.strokeRect(30, 30, W - 60, Ht - 60); c.lineWidth = 1.5; c.strokeRect(44, 44, W - 88, Ht - 88);
    [[56, 56], [W - 56, 56], [56, Ht - 56], [W - 56, Ht - 56]].forEach(([x, y]) => sparkle(c, x, y, 12, SEPIA));
    T(D, '–  BY ORDER OF THE GUILD  –', W / 2, 100, h.LABEL(22), '#6a5438');
    inkRule(D, W / 2, 126, 480, SEPIA);
    T(D, 'THE COIN PURSE OF', W / 2, 188, h.LABEL(34), INK);
    TF(D, D.name, W / 2, 292, (px) => `700 ${px}px "Fell Reg", "IM Fell Italic", serif`, 760, 124, 44, INK);
    if (D.sub) TF(D, D.sub, W / 2, 346, (px) => `italic ${px}px "IM Fell Italic", serif`, 620, 38, 20, '#3d2e1c');
    inkRule(D, W / 2, 378, 520, SEPIA);
    const tx = 90, ty = 548; const ti = img('table'); const tw = 846, th = ti.height * tw / ti.width;
    softShadow(c, W / 2, ty + 122, 420, 22, 0.28);
    c.drawImage(ti, tx, ty, tw, th);
    const base = ty + 86; const hi = K.topKind(D);
    denom(D, 'silver', 290, base, s.silver, -1, 0.95);
    denom(D, 'gold', 512, base + 4, s.gold, 1, 0.95);
    denom(D, 'bronze', 736, base, s.bronze, 1, 0.95);
    const slots = [['silver', 'SILVER', 150], ['gold', 'GOLD', 407], ['bronze', 'BRONZE', 664]];
    slots.forEach(([k, lab, x]) => {
      const sx = x, sy = 692, sw = 210, sh = 124; const lit = k === hi;
      softShadow(c, sx + sw / 2, sy + sh + 4, sw * 0.55, 8, 0.25);
      RR(c, sx, sy, sw, sh, 14); const g = c.createLinearGradient(0, sy, 0, sy + sh); g.addColorStop(0, lit ? '#efd6a2' : '#eadcb6'); g.addColorStop(1, lit ? '#e2c28a' : '#dcc99c'); c.fillStyle = g; c.fill();
      c.strokeStyle = '#8c7350'; c.lineWidth = 2; c.stroke(); c.strokeStyle = 'rgba(255,248,225,0.55)'; c.lineWidth = 1; RR(c, sx + 4, sy + 4, sw - 8, sh - 8, 11); c.stroke();
      T(D, lab, sx + 22, sy + 42, h.LABEL(21), '#3d2e1c', 'left');
      put(D, `stack_${k}_0`, sx + sw - 38, sy + 48, 32);
      TF(D, n(s[k]), sx + sw / 2, sy + 104, (px) => `700 ${px}px "Cinzel", serif`, sw - 40, 70, 30, INK);
    });
    inkRule(D, W / 2, 862, 640, SEPIA);
    TF(D, cmpact(D), W / 2, 922, h.LABEL, 520, 48, 26, INK);
    T(D, 'Let it be known throughout the realm.', W / 2, 968, `italic 30px "IM Fell Italic", serif`, '#5a4630');
    const si = img('seal');
    if (si) { softShadow(c, W - 130, Ht - 70, 60, 12, 0.35); c.drawImage(si, W - 196, Ht - 192, 124, 124 * si.height / si.width); } else K.sealWax(D, W - 130, Ht - 130, 58, '', '#a51d22');
    if (D.rank) { const r = D.rank.slice(0, 2); c.save(); c.shadowColor = 'rgba(255,200,190,0.5)'; c.shadowOffsetY = 1.5; T(D, r, W - 134, Ht - 120 + 4, `700 52px "Cinzel Deco", serif`, '#5e0d12'); c.restore(); }
    vignette(c, W, Ht, 0.1);
    return out(D);
  };

  designs[7] = function (P, o) { return plateRoyal(P, o, procRoyal); };

  const oldCrimson = designs[10];
  designs[10] = function (P, o) {
    if (!ensure() || !img('bag_crimson')) return oldCrimson ? oldCrimson(P, o) : null;
    const D = mk(o, 1024, 1024); const { c, W, Ht, h, s } = D; const GL = '#e2bc55', GD = '#9a7424';
    const bg = c.createRadialGradient(W / 2, 460, 80, W / 2, 460, 760); bg.addColorStop(0, '#9b1a2c'); bg.addColorStop(0.6, '#6a0d1c'); bg.addColorStop(1, '#3a0610'); c.fillStyle = bg; c.fillRect(0, 0, W, Ht);
    const R = rnd(5); for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(${R() > 0.5 ? '255,120,130' : '0,0,0'},${0.02 + R() * 0.05})`; c.fillRect(R() * W, R() * Ht, 1.4, 1.4); }
    const gold = (lw) => { const g = c.createLinearGradient(0, 0, W, Ht); g.addColorStop(0, '#f6dc8a'); g.addColorStop(0.5, GL); g.addColorStop(1, GD); c.strokeStyle = g; c.lineWidth = lw; };
    gold(6); c.strokeRect(34, 34, W - 68, Ht - 68); gold(2); c.strokeRect(52, 52, W - 104, Ht - 104);
    for (const [x, y, a, b] of [[34, 34, 1, 1], [W - 34, 34, -1, 1], [34, Ht - 34, 1, -1], [W - 34, Ht - 34, -1, -1]]) {
      gold(5); c.beginPath(); c.moveTo(x + a * 120, y + b * 10); c.bezierCurveTo(x + a * 70, y + b * 10, x + a * 12, y + b * 40, x + a * 12, y + b * 120); c.stroke();
      c.beginPath(); c.moveTo(x + a * 90, y + b * 26); c.bezierCurveTo(x + a * 54, y + b * 30, x + a * 30, y + b * 54, x + a * 26, y + b * 90); c.stroke();
      c.fillStyle = GL; c.beginPath(); c.arc(x + a * 40, y + b * 40, 9, 0, 7); c.fill(); sparkle(c, x + a * 78, y + b * 78, 12, '#f6dc8a');
    }
    c.fillStyle = GL; const cw = 78, cxm = W / 2, cyt = 70;
    c.beginPath(); c.moveTo(cxm - cw, cyt + 48); c.lineTo(cxm - cw + 8, cyt + 8); c.lineTo(cxm - cw / 2, cyt + 30); c.lineTo(cxm, cyt - 12); c.lineTo(cxm + cw / 2, cyt + 30); c.lineTo(cxm + cw - 8, cyt + 8); c.lineTo(cxm + cw, cyt + 48); c.closePath(); const cg = c.createLinearGradient(0, cyt - 12, 0, cyt + 48); cg.addColorStop(0, '#f6dc8a'); cg.addColorStop(1, GD); c.fillStyle = cg; c.fill(); c.strokeStyle = '#5c3f0a'; c.lineWidth = 2; c.stroke();
    [[cxm - cw + 8, cyt + 8], [cxm, cyt - 12], [cxm + cw - 8, cyt + 8]].forEach(([x, y]) => { c.fillStyle = '#c4152a'; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); });
    const title = `THE COIN PURSE OF ${D.name.toUpperCase()}`;
    TF(D, title, W / 2, 190, (px) => `700 ${px}px "Cinzel Deco", serif`, 700, 44, 22, '#f6e2a0');
    if (D.sub) TF(D, D.sub, W / 2, 232, (px) => `italic ${px}px "IM Fell Italic", serif`, 520, 30, 16, '#f0d9a8');
    const leaf = (x, y, ang, sz) => { c.save(); c.translate(x, y); c.rotate(ang); const lg = c.createLinearGradient(0, -sz, 0, sz); lg.addColorStop(0, '#f6dc8a'); lg.addColorStop(1, GD); c.fillStyle = lg; c.beginPath(); c.moveTo(0, -sz); c.quadraticCurveTo(sz * 0.55, 0, 0, sz); c.quadraticCurveTo(-sz * 0.55, 0, 0, -sz); c.fill(); c.strokeStyle = 'rgba(60,35,5,0.5)'; c.lineWidth = 1; c.stroke(); c.restore(); };
    for (const side of [-1, 1]) {
      for (let i = 0; i < 11; i++) { const t = i / 10; const ang = Math.PI * (0.62 + t * 0.62); const rx = 330, ry = 250; const x = W / 2 + side * (rx * Math.sin(t * 1.5 + 0.38)) * 0.98; const y = 620 - Math.pow(t, 0.9) * 360 + 20; leaf(x, y, side * (0.2 + t * 1.25), 24 - t * 6); leaf(x + side * 16, y + 8, side * (1.2 + t * 0.9), 18 - t * 4); }
      c.strokeStyle = GD; c.lineWidth = 3; c.beginPath(); for (let i = 0; i <= 20; i++) { const t = i / 20; const x = W / 2 + side * (330 * Math.sin(t * 1.5 + 0.38)) * 0.98 - side * 10; const y = 620 - Math.pow(t, 0.9) * 360 + 20; i ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke();
    }
    const cu = { x: 150, y: 560, w: 724, h: 140 };
    softShadow(c, W / 2, cu.y + cu.h + 18, 380, 26, 0.5);
    const cg2 = c.createLinearGradient(0, cu.y, 0, cu.y + cu.h); cg2.addColorStop(0, '#c0233a'); cg2.addColorStop(0.5, '#8a1428'); cg2.addColorStop(1, '#4a0814');
    c.beginPath(); c.moveTo(cu.x + 70, cu.y + 14); c.quadraticCurveTo(W / 2, cu.y - 28, cu.x + cu.w - 70, cu.y + 14); c.quadraticCurveTo(cu.x + cu.w + 22, cu.y + cu.h * 0.45, cu.x + cu.w - 30, cu.y + cu.h); c.quadraticCurveTo(W / 2, cu.y + cu.h + 26, cu.x + 30, cu.y + cu.h); c.quadraticCurveTo(cu.x - 22, cu.y + cu.h * 0.45, cu.x + 70, cu.y + 14); c.closePath(); c.fillStyle = cg2; c.fill(); gold(4); c.stroke();
    c.strokeStyle = 'rgba(255,140,150,0.25)'; c.lineWidth = 2; c.beginPath(); c.moveTo(cu.x + 90, cu.y + 30); c.quadraticCurveTo(W / 2, cu.y - 6, cu.x + cu.w - 90, cu.y + 30); c.stroke();
    for (const sx of [cu.x + 14, cu.x + cu.w - 14]) { c.strokeStyle = GL; c.lineWidth = 3; c.beginPath(); c.moveTo(sx, cu.y + cu.h - 10); c.lineTo(sx, cu.y + cu.h + 14); c.stroke(); c.fillStyle = GL; c.beginPath(); c.arc(sx, cu.y + cu.h + 22, 9, 0, 7); c.fill(); for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(sx + i * 3, cu.y + cu.h + 30); c.lineTo(sx + i * 4.5, cu.y + cu.h + 62); c.lineWidth = 2.5; c.stroke(); } }
    const base = cu.y + cu.h * 0.5 + 8;
    const tot = D.total; const bs = tot >= 100000 ? 300 : tot >= 10000 ? 270 : tot >= 1000 ? 240 : 205;
    glowBlob(c, W / 2, base - bs * 0.4, 260, '255,190,120', 0.18);
    K.sprites.put(D, 'bag_crimson', W / 2, base, bs);
    const gcol = c.createLinearGradient(W / 2 - 40, 0, W / 2 + 40, 0); gcol.addColorStop(0, GD); gcol.addColorStop(0.5, '#f6dc8a'); gcol.addColorStop(1, GD);
    c.fillStyle = gcol; c.beginPath(); c.arc(W / 2, base - bs * 0.46, 11, 0, 7); c.fill();
    denom(D, 'silver', 300, base + 8, s.silver, -1, 0.9);
    denom(D, 'gold', 560, base + 22, s.gold, 1, 0.9);
    denom(D, 'bronze', 730, base + 6, s.bronze, 1, 0.9);
    [['silver', 'SILVER', 130], ['gold', 'GOLD', 407], ['bronze', 'BRONZE', 684]].forEach(([k, lab, x]) => {
      const sx = x, sy = 770, sw = 210, sh = 104;
      RR(c, sx, sy, sw, sh, 10); const pg = c.createLinearGradient(0, sy, 0, sy + sh); pg.addColorStop(0, '#7a0f20'); pg.addColorStop(1, '#470812'); c.fillStyle = pg; c.fill(); gold(3); c.stroke(); gold(1.2); RR(c, sx + 6, sy + 6, sw - 12, sh - 12, 7); c.stroke();
      T(D, lab, sx + sw / 2 - 12, sy + 36, h.LABEL(19), '#f0d9a8'); K.sprites.put(D, `stack_${k}_0`, sx + sw - 34, sy + 42, 28);
      TF(D, n(s[k]), sx + sw / 2, sy + 84, (px) => `700 ${px}px "Cinzel", serif`, sw - 40, 52, 24, '#f6e2a0');
    });
    const rb = { x: 232, y: 904, w: 560, h: 64 };
    c.beginPath(); c.moveTo(rb.x - 48, rb.y + 8); c.lineTo(rb.x + 8, rb.y + 8); c.lineTo(rb.x + 8, rb.y + rb.h - 6); c.lineTo(rb.x - 48, rb.y + rb.h - 6); c.lineTo(rb.x - 26, rb.y + rb.h / 2); c.closePath(); c.fillStyle = '#c9a03a'; c.fill();
    c.beginPath(); c.moveTo(rb.x + rb.w + 48, rb.y + 8); c.lineTo(rb.x + rb.w - 8, rb.y + 8); c.lineTo(rb.x + rb.w - 8, rb.y + rb.h - 6); c.lineTo(rb.x + rb.w + 48, rb.y + rb.h - 6); c.lineTo(rb.x + rb.w + 26, rb.y + rb.h / 2); c.closePath(); c.fill();
    RR(c, rb.x, rb.y, rb.w, rb.h, 8); const rg = c.createLinearGradient(0, rb.y, 0, rb.y + rb.h); rg.addColorStop(0, '#f6dc8a'); rg.addColorStop(1, '#b8892c'); c.fillStyle = rg; c.fill(); c.strokeStyle = '#5c3f0a'; c.lineWidth = 2; c.stroke();
    TF(D, cmpact(D), W / 2, rb.y + 46, h.LABEL, rb.w - 80, 42, 22, '#3a0610');
    if (D.rank) { glow(c, 'rgba(0,0,0,0.5)', 8, () => { c.fillStyle = '#7a0f20'; c.beginPath(); c.arc(W - 118, 130, 36, 0, 7); c.fill(); gold(3); c.stroke(); }); T(D, D.rank.slice(0, 2), W - 118, 144, `700 38px "Cinzel Deco", serif`, '#f6e2a0'); }
    vignette(c, W, Ht, 0.3);
    return out(D);
  };
};
