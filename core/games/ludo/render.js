'use strict';
// Ludo board renderer (node-canvas). The static board (yards, ring, safe stars, home columns, centre) is drawn ONCE and
// cached; every turn only paints the pawns, walls, name chips and the roll on top, so a board takes a few milliseconds.
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('canvas');
const B = require('./board');

const CELL = 52, M = 60, S = 900, BOARD = CELL * 15;
const PALETTE = {
  red: { main: '#e5453b', light: '#ff7a6e', dark: '#9b1f1a', soft: '#fbd3cf' },
  green: { main: '#2fa84f', light: '#6fdc8c', dark: '#16692f', soft: '#cdeed6' },
  yellow: { main: '#f2b705', light: '#ffe066', dark: '#a37a00', soft: '#fdf0bd' },
  blue: { main: '#2584e8', light: '#6db6ff', dark: '#144f94', soft: '#cfe4fb' },
};
const FONT = '"Cinzel","DejaVu Sans","Arial",sans-serif';
let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return; fontsReady = true;
  try {
    const { registerFont } = require('canvas');
    const p = path.join(__dirname, '..', '..', 'rpgasset', 'fonts', 'Cinzel-Variable.ttf');
    if (registerFont && fs.existsSync(p)) registerFont(p, { family: 'Cinzel' });
  } catch (e) { /* optional */ }
}

const px = (r, c) => [M + (c + 0.5) * CELL, M + (r + 0.5) * CELL];
function rr(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function star(c, cx, cy, R, r, fill) {
  c.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rad = i % 2 ? r : R; c.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad); }
  c.closePath(); c.fillStyle = fill; c.fill();
}
/** readable name for a canvas: fancy unicode letters fold to plain ones, anything the font cannot draw is dropped */
function cleanName(raw, fallback) {
  const s = String(raw || '').normalize('NFKC').replace(/[^\p{L}\p{N} _.\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  return s || fallback;
}

// ---- static board ------------------------------------------------------------------------------------------------
let staticCv = null;
function getStatic() {
  if (staticCv) return staticCv;
  ensureFonts();
  const cv = createCanvas(S, S), c = cv.getContext('2d');
  const bg = c.createLinearGradient(0, 0, 0, S); bg.addColorStop(0, '#12183a'); bg.addColorStop(1, '#0a0d24');
  c.fillStyle = bg; c.fillRect(0, 0, S, S);
  const glow = c.createRadialGradient(S / 2, S / 2, 120, S / 2, S / 2, 640); glow.addColorStop(0, 'rgba(90,110,255,0.20)'); glow.addColorStop(1, 'rgba(90,110,255,0)');
  c.fillStyle = glow; c.fillRect(0, 0, S, S);

  // wooden frame with a gold rim
  c.save(); c.shadowColor = 'rgba(0,0,0,0.65)'; c.shadowBlur = 26; c.shadowOffsetY = 8;
  const wood = c.createLinearGradient(0, M - 16, 0, M + BOARD + 16); wood.addColorStop(0, '#5a3a1c'); wood.addColorStop(1, '#2f1d0c');
  rr(c, M - 16, M - 16, BOARD + 32, BOARD + 32, 28); c.fillStyle = wood; c.fill(); c.restore();
  rr(c, M - 16, M - 16, BOARD + 32, BOARD + 32, 28); c.lineWidth = 3; c.strokeStyle = '#e3b94a'; c.stroke();
  rr(c, M - 5, M - 5, BOARD + 10, BOARD + 10, 14); c.lineWidth = 2; c.strokeStyle = 'rgba(227,185,74,0.55)'; c.stroke();
  rr(c, M, M, BOARD, BOARD, 8); c.fillStyle = '#f7f0df'; c.fill();

  // yards
  for (const col of B.COLORS) {
    const [r0, c0] = B.YARD_ORIGIN[col], x = M + c0 * CELL, y = M + r0 * CELL, P = PALETTE[col];
    const g = c.createLinearGradient(x, y, x + 6 * CELL, y + 6 * CELL); g.addColorStop(0, P.light); g.addColorStop(1, P.dark);
    rr(c, x, y, 6 * CELL, 6 * CELL, 6); c.fillStyle = g; c.fill();
    rr(c, x + 0.7 * CELL, y + 0.7 * CELL, 4.6 * CELL, 4.6 * CELL, 22); c.fillStyle = 'rgba(255,255,255,0.93)'; c.fill();
    for (let n = 0; n < 4; n++) {
      const [rr0, cc0] = B.yardSlot(col, n), [cx, cy] = px(rr0 - 0.5, cc0 - 0.5);
      const ng = c.createRadialGradient(cx, cy - 6, 4, cx, cy, 30); ng.addColorStop(0, P.soft); ng.addColorStop(1, P.main + '55');
      c.beginPath(); c.arc(cx, cy, 29, 0, Math.PI * 2); c.fillStyle = ng; c.fill(); c.lineWidth = 3; c.strokeStyle = P.main; c.stroke();
    }
  }
  // ring squares
  const startOf = {}; B.COLORS.forEach((col) => { startOf[B.START[col]] = col; });
  B.TRACK.forEach(([r, cc], i) => {
    const x = M + cc * CELL + 1.5, y = M + r * CELL + 1.5, w = CELL - 3;
    rr(c, x, y, w, w, 6);
    const col = startOf[i];
    if (col) { const g = c.createLinearGradient(x, y, x, y + w); g.addColorStop(0, PALETTE[col].light); g.addColorStop(1, PALETTE[col].main); c.fillStyle = g; } else c.fillStyle = '#fffaf0';
    c.fill(); c.lineWidth = 1.5; c.strokeStyle = col ? PALETTE[col].dark : '#c9bda0'; c.stroke();
    const [cx, cy] = px(r, cc);
    if (col) star(c, cx, cy, 15, 7, 'rgba(255,255,255,0.95)');
    else if (B.isSafe(i)) star(c, cx, cy, 14, 6.5, '#d4a72c');
  });
  // home columns
  for (const col of B.COLORS) {
    B.HOME_COLUMN[col].slice(0, 5).forEach(([r, cc], i) => {
      const x = M + cc * CELL + 1.5, y = M + r * CELL + 1.5, w = CELL - 3;
      rr(c, x, y, w, w, 6); const g = c.createLinearGradient(x, y, x, y + w); g.addColorStop(0, PALETTE[col].light); g.addColorStop(1, PALETTE[col].main);
      c.fillStyle = g; c.fill(); c.lineWidth = 1.5; c.strokeStyle = PALETTE[col].dark; c.stroke();
      const [cx, cy] = px(r, cc); c.beginPath(); c.arc(cx, cy, 5 + i * 0.8, 0, Math.PI * 2); c.fillStyle = 'rgba(255,255,255,0.55)'; c.fill();
    });
  }
  // centre block: four colour triangles meeting in a gold hub
  const x0 = M + 6 * CELL, y0 = M + 6 * CELL, x1 = M + 9 * CELL, y1 = M + 9 * CELL, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const tri = (a, b, col) => { c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(mx, my); c.closePath(); const g = c.createLinearGradient(a[0], a[1], mx, my); g.addColorStop(0, PALETTE[col].light); g.addColorStop(1, PALETTE[col].dark); c.fillStyle = g; c.fill(); c.lineWidth = 2; c.strokeStyle = 'rgba(0,0,0,0.35)'; c.stroke(); };
  tri([x0, y0], [x1, y0], 'green'); tri([x1, y0], [x1, y1], 'yellow'); tri([x1, y1], [x0, y1], 'blue'); tri([x0, y1], [x0, y0], 'red');
  const hub = c.createRadialGradient(mx, my, 2, mx, my, 22); hub.addColorStop(0, '#fff3b0'); hub.addColorStop(1, '#c9951c');
  c.beginPath(); c.arc(mx, my, 20, 0, Math.PI * 2); c.fillStyle = hub; c.fill(); c.lineWidth = 3; c.strokeStyle = '#7a5a0c'; c.stroke();
  star(c, mx, my, 11, 5, '#7a5a0c');
  staticCv = cv; return cv;
}

// ---- dice face (shared by the board chip and the dice clips) -----------------------------------------------------------
const PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
function drawDie(c, cx, cy, size, face, { color = 'red', rot = 0, alpha = 1 } = {}) {
  const P = PALETTE[color] || PALETTE.red;
  c.save(); c.globalAlpha = alpha; c.translate(cx, cy); c.rotate(rot);
  c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = size * 0.18; c.shadowOffsetY = size * 0.08;
  const g = c.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d9dbe6');
  rr(c, -size / 2, -size / 2, size, size, size * 0.2); c.fillStyle = g; c.fill();
  c.shadowColor = 'transparent'; c.lineWidth = Math.max(2, size * 0.04); c.strokeStyle = P.main; c.stroke();
  const pr = size * 0.085, gap = size * 0.25;
  for (const [dx, dy] of PIPS[face] || PIPS[1]) {
    c.beginPath(); c.arc(dx * gap, dy * gap, face === 1 ? pr * 1.5 : pr, 0, Math.PI * 2);
    c.fillStyle = face === 1 || face === 4 ? P.dark : '#1b1e33'; c.fill();
  }
  c.restore();
}

// ---- pawns -------------------------------------------------------------------------------------------------------
function pawnBase(color, id, progress) {
  if (progress === -1) { const [r, cc] = B.yardSlot(color, id - 1); return { x: px(r - 0.5, cc - 0.5)[0], y: px(r - 0.5, cc - 0.5)[1], stack: false }; }
  const [r, cc] = B.cellOf(color, progress);
  const [x, y] = px(r, cc);
  if (progress === B.FINISH) { const mx = M + 7.5 * CELL, my = M + 7.5 * CELL; return { x: x + (mx - x) * 0.18, y: y + (my - y) * 0.18, stack: true, finish: true }; }
  return { x, y, stack: true };
}
const STACK = { 1: [[0, 0, 1]], 2: [[-10, 0, 0.88], [10, 0, 0.88]], 3: [[-11, 7, 0.78], [11, 7, 0.78], [0, -9, 0.78]], 4: [[-11, -10, 0.74], [11, -10, 0.74], [-11, 10, 0.74], [11, 10, 0.74]] };
/** one drawable spec per live pawn; `override[color+id]` can replace x/y/lift/scale/alpha (used by the move animation) */
function pawnSpecs(game, override = {}) {
  const base = [];
  for (const pl of game.players) {
    if (game.isForfeited(pl)) continue;
    for (const pc of pl.pieces) { if (!pc.forfeited) base.push({ key: pl.color + pc.id, color: pl.color, id: pc.id, progress: pc.progress, ...pawnBase(pl.color, pc.id, pc.progress) }); }
  }
  const groups = {};
  base.filter((p) => p.stack).forEach((p) => { const k = `${Math.round(p.x)},${Math.round(p.y)}`; (groups[k] = groups[k] || []).push(p); });
  for (const k of Object.keys(groups)) { const list = groups[k].slice(0, 4); list.forEach((p, i) => { const o = STACK[list.length][i]; p.x += o[0]; p.y += o[1]; p.s = o[2]; }); }
  return base.map((p) => ({ s: 1, lift: 0, alpha: 1, ...p, ...(override[p.key] || {}) }));
}
function drawPawn(c, p) {
  const P = PALETTE[p.color], r = 19 * p.s;
  c.save(); c.globalAlpha = p.alpha;
  c.beginPath(); c.ellipse(p.x, p.y + 14 * p.s, r * 0.95, r * 0.42, 0, 0, Math.PI * 2); c.fillStyle = 'rgba(0,0,0,0.30)'; c.fill();
  const y = p.y - p.lift * 1;
  const g = c.createRadialGradient(p.x - r * 0.35, y - r * 0.45, r * 0.15, p.x, y, r * 1.1); g.addColorStop(0, P.light); g.addColorStop(0.55, P.main); g.addColorStop(1, P.dark);
  c.beginPath(); c.arc(p.x, y, r, 0, Math.PI * 2); c.fillStyle = g; c.fill();
  c.lineWidth = 3 * p.s; c.strokeStyle = '#ffffff'; c.stroke();
  c.lineWidth = 1.5; c.strokeStyle = P.dark; c.beginPath(); c.arc(p.x, y, r + 1.5 * p.s, 0, Math.PI * 2); c.stroke();
  c.fillStyle = '#ffffff'; c.font = `bold ${Math.round(21 * p.s)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 3; c.fillText(String(p.id), p.x, y + 1); c.shadowColor = 'transparent';
  c.restore();
}

function chip(c, game, pl, x, y, align, nameOf, turnColor) {
  const P = PALETTE[pl.color], w = 270, h = 38, left = align === 'right' ? x - w : x;
  const active = turnColor === pl.color && !game.gameOver;
  c.save();
  if (active) { c.shadowColor = P.light; c.shadowBlur = 18; }
  rr(c, left, y, w, h, 19); const g = c.createLinearGradient(left, y, left, y + h); g.addColorStop(0, P.light); g.addColorStop(1, P.dark); c.fillStyle = g; c.fill();
  c.shadowColor = 'transparent'; c.lineWidth = active ? 3.5 : 1.5; c.strokeStyle = active ? '#ffe27a' : 'rgba(255,255,255,0.55)'; c.stroke();
  c.fillStyle = '#fff'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.font = `bold 19px ${FONT}`;
  const done = pl.pieces.filter((p) => p.progress === B.FINISH).length;
  c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 3;
  c.fillText(nameOf(pl), left + 16, y + h / 2 + 1);
  c.textAlign = 'right'; c.font = `bold 15px ${FONT}`; c.fillText(`${done}/4 home`, left + w - (active && game.lastRoll ? 52 : 14), y + h / 2 + 1);
  c.restore();
  if (active && game.lastRoll) drawDie(c, left + w - 25, y + h / 2, 28, game.lastRoll, { color: pl.color });
}

/** board + veiled seats + turn glow + wall shields + name chips (everything that does not move during a clip) */
function paintBackdrop(c, game, { nameOf } = {}) {
  c.drawImage(getStatic(), 0, 0);
  const seated = new Set(game.players.map((p) => p.color));
  for (const col of B.COLORS) {                              // veil unused seats
    if (seated.has(col)) continue;
    const [r0, c0] = B.YARD_ORIGIN[col]; c.fillStyle = 'rgba(40,44,70,0.62)'; rr(c, M + c0 * CELL, M + r0 * CELL, 6 * CELL, 6 * CELL, 6); c.fill();
  }
  const cur = !game.gameOver && game.getCurrentPlayer();
  if (cur) {                                                  // glow on the yard whose turn it is
    const [r0, c0] = B.YARD_ORIGIN[cur.color]; c.save(); c.shadowColor = PALETTE[cur.color].light; c.shadowBlur = 24; rr(c, M + c0 * CELL + 2, M + r0 * CELL + 2, 6 * CELL - 4, 6 * CELL - 4, 8);
    c.lineWidth = 5; c.strokeStyle = '#ffe27a'; c.stroke(); c.restore();
  }
  for (const w of game.walls()) {                             // wall = shield ring under the stacked pawns
    const [r, cc] = B.TRACK[w.ring], [x, y] = px(r, cc); c.save(); c.lineWidth = 4; c.strokeStyle = '#ffffff'; c.setLineDash([6, 4]); rr(c, x - 25, y - 25, 50, 50, 10); c.stroke(); c.setLineDash([]); c.lineWidth = 2; c.strokeStyle = PALETTE[w.color].dark; rr(c, x - 25, y - 25, 50, 50, 10); c.stroke(); c.restore();
  }
  const place = { red: [M, 12, 'left'], green: [M + BOARD, 12, 'right'], yellow: [M + BOARD, S - 50, 'right'], blue: [M, S - 50, 'left'] };
  for (const pl of game.players) { const [x, y, a] = place[pl.color]; chip(c, game, pl, x, y, a, (q) => nameOf(q), cur && cur.color); }
}
/** the moving parts: landing highlight + pawns (back to front) */
function paintOverlay(c, specs, highlight) {
  if (highlight) { const [x, y] = highlight; c.save(); c.lineWidth = 4; c.strokeStyle = '#fff6b0'; c.shadowColor = '#ffd84a'; c.shadowBlur = 14; c.beginPath(); c.arc(x, y, 28, 0, Math.PI * 2); c.stroke(); c.restore(); }
  for (const p of specs.slice().sort((a, b) => a.y - b.y)) drawPawn(c, p);
}
/** paint a full frame onto ctx (900x900) */
function paintFrame(c, game, specs, { nameOf, highlight } = {}) { paintBackdrop(c, game, { nameOf }); paintOverlay(c, specs, highlight); }

/** the board as a JPEG buffer */
function renderBoardJpeg(game, { nameOf } = {}) {
  const cv = createCanvas(S, S), c = cv.getContext('2d');
  const nm = (pl) => cleanName(nameOf ? nameOf(pl.fullJid) : '', `Player ${game.players.indexOf(pl) + 1}`);
  let highlight = null;
  if (game.lastMove && game.lastMove.toProgress >= 0) { const cell = B.cellOf(game.lastMove.color, game.lastMove.toProgress); if (cell) highlight = pawnSpecs(game).find((p) => p.key === game.lastMove.color + game.lastMove.pieceId) ? (() => { const sp = pawnSpecs(game).find((p) => p.key === game.lastMove.color + game.lastMove.pieceId); return [sp.x, sp.y]; })() : px(cell[0], cell[1]); }
  paintFrame(c, game, pawnSpecs(game), { nameOf: nm, highlight });
  return cv.toBuffer('image/jpeg', { quality: 0.9, chromaSubsampling: false });
}

module.exports = { CELL, M, S, PALETTE, FONT, px, rr, getStatic, drawDie, drawPawn, pawnSpecs, paintBackdrop, paintOverlay, paintFrame, renderBoardJpeg, cleanName, ensureFonts };
