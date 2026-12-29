'use strict';

const { createCanvas } = require('canvas');
const qs = require('../../utils/quoteSticker');
const { SINS, VIRTUES, POL_AXES, POL_IDEOLOGIES, MOOD_DIMS } = require('./banks');

const W = 1080;
const H = 1920;
const INK = '#2b2a33';
const SUB = '#6b6a75';
const BG = '#fbf7ef';
const GOLD = '#d99a00';
const RED = '#c62f2f';

const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const back = (x) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const t = Math.min(1, Math.max(0, x));
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const seg = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));

const imgs = new Map();
async function preload(list) {
  qs.ensureFonts();
  for (const e of list) {
    if (imgs.has(e)) continue;
    let im = null;
    try { im = await qs.fetchEmojiImage(e); } catch (err) { im = null; }
    imgs.set(e, im);
  }
}

function measure(ctx, str, size, bold) {
  let w = 0;
  for (const r of qs.runsOf(str, bold ? { hd: true } : null, size)) { ctx.font = r.font; w += ctx.measureText(r.text).width; }
  return w;
}

function text(ctx, str, x, y, size, o = {}) {
  const s = qs.normalizeGlyphs(String(str));
  const w = measure(ctx, s, size, o.bold);
  let cx = x;
  if (o.align === 'center') cx = x - w / 2;
  else if (o.align === 'right') cx = x - w;
  ctx.save();
  ctx.globalAlpha = (o.alpha === undefined ? 1 : o.alpha) * ctx.globalAlpha;
  ctx.fillStyle = o.color || INK;
  ctx.textBaseline = 'alphabetic';
  for (const r of qs.runsOf(s, o.bold ? { hd: true } : null, size)) {
    ctx.font = r.font;
    ctx.fillText(r.text, cx, y);
    cx += ctx.measureText(r.text).width;
  }
  ctx.restore();
  return w;
}

function wrap(ctx, str, maxW, size, bold) {
  const words = qs.normalizeGlyphs(String(str)).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const tryL = cur ? `${cur} ${w}` : w;
    if (measure(ctx, tryL, size, bold) > maxW && cur) { lines.push(cur); cur = w; } else cur = tryL;
  }
  if (cur) lines.push(cur);
  return lines;
}

function paragraph(ctx, str, x, y, maxW, size, o = {}) {
  const lines = wrap(ctx, str.replace(/\*/g, ''), maxW, size, o.bold);
  const lh = Math.round(size * 1.38);
  lines.forEach((l, i) => text(ctx, l, o.align === 'center' ? x + maxW / 2 : x, y + i * lh, size, o));
  return y + lines.length * lh;
}

function emoji(ctx, e, cx, cy, size, alpha = 1, scale = 1) {
  const im = imgs.get(e);
  if (!im) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const s = size * scale;
  ctx.drawImage(im, cx - s / 2, cy - s / 2, s, s);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function header(ctx, title, sub, t) {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, W, H);
  const a = ease(seg(t, 0, 0.18));
  ctx.save();
  ctx.globalAlpha = a;
  text(ctx, title, 70, 120 - (1 - a) * 20, 66, { bold: true });
  text(ctx, sub, 70, 180 - (1 - a) * 20, 34, { color: SUB });
  ctx.restore();
}

function footer(ctx, label) {
  text(ctx, label, W / 2, H - 38, 24, { align: 'center', color: '#a8a6b0' });
}

function banner(ctx, title, body, y, t, accent) {
  const a = ease(seg(t, 0.55, 0.85));
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(0, (1 - a) * 24);
  roundRect(ctx, 60, y, W - 120, 84, 22);
  ctx.fillStyle = accent;
  ctx.fill();
  text(ctx, title, W / 2, y + 56, 44, { align: 'center', bold: true, color: '#ffffff' });
  const end = paragraph(ctx, body, 70, y + 140, W - 140, 33, { color: INK, bold: true });
  ctx.restore();
  return end;
}

function ring(ctx, cx, cy, R, n, lv, offset) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = offset + (i / n) * Math.PI * 2;
    const x = cx + Math.cos(a) * R * lv;
    const y = cy + Math.sin(a) * R * lv;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
}

function drawSins(ctx, d, t, name) {
  header(ctx, 'Sins & Virtues', `${name}'s results`, t);
  const cx = W / 2;
  const cy = 800;
  const R = 330;
  const grow = ease(seg(t, 0.12, 0.62));
  const lg = ease(seg(t, 0.05, 0.25));
  ctx.save();
  ctx.globalAlpha = lg;
  roundRect(ctx, 290, 222, 26, 26, 7); ctx.fillStyle = GOLD; ctx.fill();
  text(ctx, 'Seven virtues', 328, 246, 30, { color: SUB });
  roundRect(ctx, 598, 222, 26, 26, 7); ctx.fillStyle = RED; ctx.fill();
  text(ctx, 'Seven sins', 636, 246, 30, { color: SUB });
  ctx.restore();

  const N = 14;
  ctx.strokeStyle = '#e4dfd3';
  ctx.lineWidth = 2;
  for (const lv of [0.25, 0.5, 0.75, 1]) ring(ctx, cx, cy, R, N, lv, -Math.PI / 2 + Math.PI / N);
  const ang = (i) => -Math.PI / 2 + ((i + 0.5) * Math.PI) / 7;
  for (let i = 0; i < 7; i++) {
    for (const sgn of [1, -1]) {
      const a = ang(i);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + sgn * Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.stroke();
    }
  }
  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = '#b9b4a6';
  ctx.beginPath();
  ctx.moveTo(cx, cy - R - 20);
  ctx.lineTo(cx, cy + R + 20);
  ctx.stroke();
  ctx.restore();

  const pt = (id, i, sgn, k) => {
    const v = (d.pct[id] / 100) * k;
    const a = ang(i);
    const r = Math.max(R * 0.07, R * v);
    return [cx + sgn * Math.cos(a) * r, cy + Math.sin(a) * r];
  };
  const half = (list, sgn, fill, stroke) => {
    const pts = list.map((s, i) => pt(s.id, i, sgn, grow));
    const top = [cx, pts[0][1]];
    const bot = [cx, pts[pts.length - 1][1]];
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    pts.forEach((p) => ctx.lineTo(p[0], p[1]));
    ctx.lineTo(bot[0], bot[1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.stroke();
    pts.forEach((p) => { ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, Math.PI * 2); ctx.fillStyle = stroke; ctx.fill(); });
  };
  half(VIRTUES, -1, 'rgba(217,154,0,0.28)', GOLD);
  half(SINS, 1, 'rgba(198,47,47,0.22)', RED);

  const lab = (item, i, sgn, color) => {
    const a = ang(i);
    const lr = R + 70;
    const x = cx + sgn * Math.cos(a) * lr;
    const y = cy + Math.sin(a) * lr;
    const p = ease(seg(t, 0.3 + i * 0.04, 0.55 + i * 0.04));
    const out = sgn * 1;
    ctx.save();
    ctx.globalAlpha = p;
    emoji(ctx, item.emoji, x, y - 34, 54, 1, 0.6 + 0.4 * back(seg(t, 0.3 + i * 0.04, 0.6 + i * 0.04)));
    const ax = Math.abs(x - cx) < 70 ? 'center' : (out > 0 ? 'left' : 'right');
    const tx = ax === 'center' ? x : x + out * -18 * 0;
    text(ctx, item.name, tx, y + 18, 30, { align: ax, color: SUB });
    text(ctx, `${Math.round(d.pct[item.id] * grow)}%`, tx, y + 54, 32, { align: ax, bold: true, color });
    ctx.restore();
  };
  SINS.forEach((s, i) => lab(s, i, 1, RED));
  VIRTUES.forEach((v, i) => lab(v, i, -1, '#a87800'));

  banner(ctx, d.title, d.text, 1290, t, '#3c3a52');
  footer(ctx, 'Just for fun. Not a judgement.');
}

function drawPolitics(ctx, d, t, name) {
  header(ctx, 'Political Spectrum', `${name}'s results`, t);
  const S = 700;
  const x0 = (W - S) / 2;
  const y0 = 250;
  const cx = x0 + S / 2;
  const cy = y0 + S / 2;
  const a0 = ease(seg(t, 0.05, 0.3));
  ctx.save();
  ctx.globalAlpha = a0;
  const q = [['#e8edf7', 0, 0], ['#f4eaf4', 1, 0], ['#e6f3ea', 0, 1], ['#fbf0dd', 1, 1]];
  for (const [c, qx, qy] of q) { ctx.fillStyle = c; ctx.fillRect(x0 + qx * (S / 2), y0 + qy * (S / 2), S / 2, S / 2); }
  ctx.strokeStyle = '#d7d2c6';
  ctx.lineWidth = 1.5;
  for (let i = 1; i < 10; i++) {
    ctx.beginPath(); ctx.moveTo(x0 + (S / 10) * i, y0); ctx.lineTo(x0 + (S / 10) * i, y0 + S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x0, y0 + (S / 10) * i); ctx.lineTo(x0 + S, y0 + (S / 10) * i); ctx.stroke();
  }
  ctx.strokeStyle = '#8a8576';
  ctx.lineWidth = 3;
  ctx.strokeRect(x0, y0, S, S);
  ctx.beginPath(); ctx.moveTo(cx, y0); ctx.lineTo(cx, y0 + S); ctx.moveTo(x0, cy); ctx.lineTo(x0 + S, cy); ctx.stroke();
  text(ctx, POL_AXES.civ.hi, cx, y0 - 14, 28, { align: 'center', color: SUB, bold: true });
  text(ctx, POL_AXES.civ.lo, cx, y0 + S + 38, 28, { align: 'center', color: SUB, bold: true });
  text(ctx, POL_AXES.econ.lo, x0 + 8, cy - 12, 24, { color: SUB, bold: true });
  text(ctx, POL_AXES.econ.hi, x0 + S - 8, cy - 12, 24, { color: SUB, bold: true, align: 'right' });
  const px = (e) => cx + (e / 100) * (S / 2 - 18);
  const py = (c) => cy - (c / 100) * (S / 2 - 18);
  const near = [...POL_IDEOLOGIES].sort((p, q) => Math.hypot(p.v.econ - d.v.econ, p.v.civ - d.v.civ) - Math.hypot(q.v.econ - d.v.econ, q.v.civ - d.v.civ)).slice(0, 2);
  for (const id of POL_IDEOLOGIES) {
    ctx.beginPath(); ctx.arc(px(id.v.econ), py(id.v.civ), 5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(70,68,80,0.35)'; ctx.fill();
    if (near.includes(id) || POL_IDEOLOGIES.indexOf(id) % 3 === 0) text(ctx, id.name, px(id.v.econ), py(id.v.civ) - 12, 17, { align: 'center', color: 'rgba(60,58,70,0.62)' });
  }
  ctx.restore();

  const k = seg(t, 0.25, 0.7);
  const drop = back(k);
  const tx = px(d.v.econ);
  const ty = py(d.v.civ);
  const yy = ty - (1 - drop) * 420;
  const rp = seg(t, 0.62, 1);
  if (rp > 0) {
    for (let i = 0; i < 3; i++) {
      const rr = ((rp + i / 3) % 1) * 90;
      ctx.beginPath(); ctx.arc(tx, ty, rr, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(214,60,90,${0.5 * (1 - rr / 90)})`;
      ctx.lineWidth = 5; ctx.stroke();
    }
  }
  if (k > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, k * 3);
    ctx.beginPath(); ctx.arc(tx, yy, 22, 0, Math.PI * 2); ctx.fillStyle = '#d63c5a'; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.restore();
    if (k > 0.9) text(ctx, 'YOU', tx, ty - 34, 26, { align: 'center', bold: true, color: '#d63c5a' });
  }

  const bar = (ax, y, v, i) => {
    const p = ease(seg(t, 0.4 + i * 0.1, 0.75 + i * 0.1));
    ctx.save();
    ctx.globalAlpha = p;
    text(ctx, `${ax.loIcon} ${ax.lo}`, 100, y - 20, 28, { color: SUB, bold: true });
    text(ctx, `${ax.hi} ${ax.hiIcon}`, W - 100, y - 20, 28, { color: SUB, bold: true, align: 'right' });
    roundRect(ctx, 100, y, W - 200, 16, 8);
    const g = ctx.createLinearGradient(100, 0, W - 100, 0);
    g.addColorStop(0, '#7aa7ff'); g.addColorStop(0.5, '#e6e1d4'); g.addColorStop(1, '#ffb066');
    ctx.fillStyle = g; ctx.fill();
    const kx = cx + (v / 100) * ((W - 200) / 2) * p;
    ctx.beginPath(); ctx.arc(kx, y + 8, 18, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#d63c5a'; ctx.stroke();
    ctx.restore();
  };
  bar(POL_AXES.cult, 1090, d.v.cult, 0);
  bar(POL_AXES.glob, 1180, d.v.glob, 1);

  const a = ease(seg(t, 0.7, 0.95));
  ctx.save();
  ctx.globalAlpha = a;
  roundRect(ctx, 60, 1240, W - 120, 74, 22);
  ctx.fillStyle = '#3c3a52'; ctx.fill();
  text(ctx, d.title, W / 2, 1292, 42, { align: 'center', bold: true, color: '#ffffff' });
  paragraph(ctx, d.text.replace(/Your answers sit closest to \*[^*]+\*: /, ''), 70, 1360, W - 140, 28, { color: INK });
  ctx.restore();
  footer(ctx, 'A rough sketch for fun, not a verdict.');
}

function moodColor(o) {
  if (o < 25) return ['#2fb89a', 'rgba(47,184,154,0.28)'];
  if (o < 45) return ['#e0a92b', 'rgba(224,169,43,0.28)'];
  if (o < 65) return ['#ee7d3a', 'rgba(238,125,58,0.28)'];
  return ['#d9473f', 'rgba(217,71,63,0.28)'];
}

function drawMood(ctx, d, t, name) {
  header(ctx, 'Mood Check-In', `${name}'s last two weeks`, t);
  const cx = W / 2;
  const cy = 700;
  const R = 300;
  const N = MOOD_DIMS.length;
  const [stroke, fill] = moodColor(d.overall);
  const grow = ease(seg(t, 0.12, 0.62));
  ctx.strokeStyle = '#e4dfd3';
  ctx.lineWidth = 2;
  for (const lv of [0.25, 0.5, 0.75, 1]) ring(ctx, cx, cy, R, N, lv, -Math.PI / 2);
  const ang = (i) => -Math.PI / 2 + (i / N) * Math.PI * 2;
  for (let i = 0; i < N; i++) { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang(i)) * R, cy + Math.sin(ang(i)) * R); ctx.stroke(); }
  const pts = MOOD_DIMS.map((m, i) => {
    const r = Math.max(R * 0.06, R * (d.pct[m.id] / 100) * grow);
    return [cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r];
  });
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = stroke; ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.stroke();
  pts.forEach((p) => { ctx.beginPath(); ctx.arc(p[0], p[1], 9, 0, Math.PI * 2); ctx.fillStyle = stroke; ctx.fill(); });
  MOOD_DIMS.forEach((m, i) => {
    const lr = R + 78;
    const x = cx + Math.cos(ang(i)) * lr;
    const y = cy + Math.sin(ang(i)) * lr;
    const p = ease(seg(t, 0.3 + i * 0.04, 0.55 + i * 0.04));
    ctx.save();
    ctx.globalAlpha = p;
    emoji(ctx, m.emoji, x, y - 30, 54, 1, 0.6 + 0.4 * back(seg(t, 0.3 + i * 0.04, 0.6 + i * 0.04)));
    text(ctx, m.name, x, y + 20, 28, { align: 'center', color: SUB });
    text(ctx, `${Math.round(d.pct[m.id] * grow)}%`, x, y + 54, 30, { align: 'center', bold: true, color: stroke });
    ctx.restore();
  });
  const cp = back(seg(t, 0.45, 0.8));
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(cp, cp);
  ctx.beginPath(); ctx.arc(0, 0, 54, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = stroke; ctx.stroke();
  text(ctx, `${Math.round(d.overall * grow)}%`, 0, 14, 40, { align: 'center', bold: true, color: stroke });
  ctx.restore();

  const a = ease(seg(t, 0.6, 0.9));
  ctx.save();
  ctx.globalAlpha = a;
  roundRect(ctx, 60, 1240, W - 120, 78, 22);
  ctx.fillStyle = stroke; ctx.fill();
  text(ctx, d.title, W / 2, 1293, 42, { align: 'center', bold: true, color: '#ffffff' });
  let y = paragraph(ctx, d.text, 70, 1370, W - 140, 28, { color: INK });
  for (const line of d.tips) y = paragraph(ctx, line, 70, y + 6, W - 140, 26, { color: SUB });
  ctx.restore();
  footer(ctx, 'A check-in, not a diagnosis. Be kind to yourself.');
}

const DRAW = { sins: drawSins, politics: drawPolitics, mood: drawMood };

function emojiList(kind) {
  if (kind === 'sins') return [...SINS, ...VIRTUES].map((x) => x.emoji);
  if (kind === 'mood') return MOOD_DIMS.map((x) => x.emoji);
  return [];
}

async function prepare(kind) {
  await preload(emojiList(kind));
}

function renderStill(kind, data, name) {
  const cv = createCanvas(W, H);
  const ctx = cv.getContext('2d');
  DRAW[kind](ctx, data, 1, name);
  return cv.toBuffer('image/png');
}

function* frames(kind, data, name, opts = {}) {
  const OW = opts.w || 720;
  const OH = Math.round((OW * H) / W / 2) * 2;
  const FPS = opts.fps || 20;
  const cv = createCanvas(OW, OH);
  const ctx = cv.getContext('2d');
  const grow = Math.round(FPS * 2.6);
  const hold = Math.round(FPS * 1.6);
  for (let f = 0; f < grow + hold; f++) {
    const t = Math.min(1, f / grow);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(OW / W, OH / H);
    DRAW[kind](ctx, data, t, name);
    ctx.restore();
    yield cv.toBuffer('raw');
  }
}

module.exports = { prepare, renderStill, frames, W, H };
