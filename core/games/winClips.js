'use strict';
// Per-game win animations (looping GIF-style mp4). One unique scene per game:
//   scrabble -> letter tiles flip in and spell the winner's name
//   chess    -> golden king rises over a checkerboard, CHECKMATE slams in
//   ttt      -> the real board, the winning line is drawn through it
//   wordle   -> the solved word flips to green tile by tile
//   ludo     -> a pawn hops home across a four-colour board to the finish
// All are procedural (node-canvas) so there are no assets to ship.
const { createCanvas } = require('canvas');
const { encode } = require('./clipEncode');

const W = 840, H = 560, FPS = 20, FRAMES = 64;
const UI = '"Poppins","DejaVu Sans",sans-serif';
const back = (t) => { t = Math.max(0, Math.min(1, t)); const k = 1.70158; return 1 + (k + 1) * Math.pow(t - 1, 3) + k * Math.pow(t - 1, 2); };
const ease = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const raw = (cv) => cv.toBuffer('raw');
const short = (s, n = 16) => { s = String(s || 'Player'); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function confetti(n, cols) { const a = []; for (let i = 0; i < n; i++) a.push({ x: Math.random() * W, y: -Math.random() * H, v: 120 + Math.random() * 240, w: 5 + Math.random() * 8, col: cols[i % cols.length], sw: Math.random() * 6, r: Math.random() * 6, rs: -4 + Math.random() * 8 }); return a; }
function drawConfetti(c, list, t) {
  for (const p of list) { const y = (p.y + p.v * t) % (H + 80); const x = p.x + Math.sin(t * 3 + p.sw) * 26; c.save(); c.translate(x, y); c.rotate(p.r + p.rs * t); c.fillStyle = p.col; c.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); c.restore(); }
}
function outlined(c, text, x, y, size, fill, stroke, lw = 8, weight = 'bold') {
  c.font = `${weight} ${size}px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round'; c.lineWidth = lw; c.strokeStyle = stroke; c.strokeText(text, x, y); c.fillStyle = fill; c.fillText(text, x, y);
}
function popText(c, text, x, y, size, t0, t, fill, stroke) {
  const k = back((t - t0) / 0.45); if (k < 0.02) return; c.save(); c.translate(x, y); c.scale(k, k); outlined(c, text, 0, 0, size, fill, stroke, Math.max(6, size / 8)); c.restore();
}
function subtitle(c, lines, t, t0, y0) {
  c.save(); c.globalAlpha = clamp((t - t0) * 2.2); c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = `600 26px ${UI}`;
  (lines || []).slice(0, 3).forEach((l, i) => c.fillText(l, W / 2, y0 + i * 36)); c.restore();
}
function rays(c, cx, cy, t, col) {
  c.save(); c.translate(cx, cy); c.rotate(t * 0.6); c.fillStyle = col;
  for (let i = 0; i < 14; i++) { c.rotate(Math.PI * 2 / 14); c.beginPath(); c.moveTo(0, 0); c.lineTo(900, -50); c.lineTo(900, 50); c.closePath(); c.fill(); } c.restore();
}
function make(sceneFn, prefix) {
  const cv = createCanvas(W, H); const c = cv.getContext('2d');
  return encode(function* () { for (let f = 0; f < FRAMES; f++) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; sceneFn(c, f / FPS, f); yield raw(cv); } }, { W, H, FPS, crf: 23, prefix });
}

// ---------------------------------------------------------------- SCRABBLE
function scrabble({ name, score, lines }) {
  const word = short(name, 9).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'WINNER';
  const cf = confetti(90, ['#f2d08a', '#c0392b', '#2e7d5b', '#fff', '#e8b04a']);
  const val = (ch) => ('AEILNORSTU'.includes(ch) ? 1 : 'DG'.includes(ch) ? 2 : 'BCMP'.includes(ch) ? 3 : 'FHVWY'.includes(ch) ? 4 : ch === 'K' ? 5 : 'JX'.includes(ch) ? 8 : /[QZ]/.test(ch) ? 10 : 2);
  return make((c, t) => {
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1d4f3a'); g.addColorStop(1, '#0d2a20'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(255,255,255,.05)'; for (let x = 0; x < W; x += 56) for (let y = 0; y < H; y += 56) if (((x + y) / 56) % 2 === 0) c.fillRect(x, y, 56, 56);
    outlined(c, 'WINNER', W / 2, 92, 54, '#f2d08a', '#3a2a0a', 8);
    const n = word.length, sz = Math.min(92, Math.floor((W - 80) / n) - 8), gap = 8, tot = n * (sz + gap) - gap; const x0 = (W - tot) / 2;
    for (let i = 0; i < n; i++) {
      const k = back((t - 0.15 - i * 0.12) / 0.5); if (k < 0.02) continue;
      const cx = x0 + i * (sz + gap) + sz / 2, cy = 270; c.save(); c.translate(cx, cy + (1 - k) * -160); c.scale(Math.max(0.01, Math.abs(Math.cos((1 - k) * Math.PI))), 1); c.rotate((1 - k) * 0.4 * (i % 2 ? 1 : -1));
      c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 14; c.shadowOffsetY = 6; c.fillStyle = '#f3dfb0'; c.beginPath(); c.roundRect ? c.roundRect(-sz / 2, -sz / 2, sz, sz, 10) : c.rect(-sz / 2, -sz / 2, sz, sz); c.fill(); c.shadowColor = 'transparent';
      c.strokeStyle = '#b88a3a'; c.lineWidth = 4; c.stroke(); c.fillStyle = '#2b1d08'; c.font = `bold ${Math.round(sz * 0.62)}px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(word[i], 0, 2);
      c.font = `bold ${Math.round(sz * 0.22)}px ${UI}`; c.textAlign = 'right'; c.textBaseline = 'alphabetic'; c.fillText(String(val(word[i])), sz / 2 - 7, sz / 2 - 6); c.restore();
    }
    popText(c, score + ' PTS', W / 2, 430, 64, 1.0, t, '#fff', '#0d2a20');
    subtitle(c, lines, t, 1.4, 480);
    drawConfetti(c, cf, t);
  }, 'winsb');
}

// ---------------------------------------------------------------- CHESS
function king(c, x, y, s, col, edge) {
  c.save(); c.translate(x, y); c.scale(s, s); c.fillStyle = col; c.strokeStyle = edge; c.lineWidth = 5; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(-70, 120); c.lineTo(-58, 76); c.quadraticCurveTo(-96, 20, -70, -22); c.quadraticCurveTo(-48, -50, -14, -52); c.lineTo(14, -52); c.quadraticCurveTo(48, -50, 70, -22); c.quadraticCurveTo(96, 20, 58, 76); c.lineTo(70, 120); c.closePath(); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(-8, -52); c.lineTo(-8, -76); c.lineTo(-30, -76); c.lineTo(-30, -96); c.lineTo(-8, -96); c.lineTo(-8, -118); c.lineTo(8, -118); c.lineTo(8, -96); c.lineTo(30, -96); c.lineTo(30, -76); c.lineTo(8, -76); c.lineTo(8, -52); c.closePath(); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(-62, 96); c.lineTo(62, 96); c.stroke(); c.restore();
}
function chess({ name, color, reason, lines }) {
  const white = color !== 'black', cf = confetti(80, ['#f5d36b', '#fff', '#b58863', '#f0d9b5']);
  return make((c, t) => {
    for (let r = 0; r < 8; r++) for (let q = 0; q < 12; q++) { c.fillStyle = (r + q) % 2 ? '#b58863' : '#f0d9b5'; c.fillRect(q * 70, r * 70 - 0, 70, 70); }
    const v = c.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, 520); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(15,8,0,.82)'); c.fillStyle = v; c.fillRect(0, 0, W, H);
    rays(c, W / 2, 250, t, 'rgba(255,214,102,.10)');
    const rise = ease(t / 0.8); const y = 330 - rise * 40 + Math.sin(t * 3) * 6;
    c.save(); c.shadowColor = 'rgba(255,214,102,.8)'; c.shadowBlur = 40 * rise; king(c, W / 2, y, 1.55, white ? '#fdf6e3' : '#2a2a2e', white ? '#7a5a1a' : '#e6c75a'); c.restore();
    popText(c, (reason || 'CHECKMATE').toUpperCase(), W / 2, 90, 70, 0.7, t, '#ffd966', '#2a1a05');
    popText(c, short(name, 18), W / 2, 505, 52, 1.1, t, '#fff', '#2a1a05');
    subtitle(c, lines, t, 1.5, 540 - ((lines || []).length - 1) * 0);
    drawConfetti(c, cf, t);
  }, 'winch');
}

// ---------------------------------------------------------------- TIC TAC TOE
function ttt({ board, gridSize, pattern, name, mark }) {
  const n = Math.max(3, Math.min(16, gridSize || 3)); const cell = Math.floor(420 / n); const bx = Math.floor((W - cell * n) / 2), by = 70;
  const cf = confetti(70, ['#4de1ff', '#ff5a7a', '#fff', '#ffd24a']);
  const cells = pattern && pattern.length ? pattern : [];
  const pos = (i) => ({ x: bx + (i % n) * cell + cell / 2, y: by + Math.floor(i / n) * cell + cell / 2 });
  return make((c, t) => {
    const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#12122b'); g.addColorStop(1, '#241046'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(120,160,255,.6)'; c.lineWidth = Math.max(2, 7 - n / 3); c.lineCap = 'round';
    for (let i = 1; i < n; i++) { c.beginPath(); c.moveTo(bx + i * cell, by + 6); c.lineTo(bx + i * cell, by + n * cell - 6); c.stroke(); c.beginPath(); c.moveTo(bx + 6, by + i * cell); c.lineTo(bx + n * cell - 6, by + i * cell); c.stroke(); }
    const r = cell * 0.32;
    (board || []).forEach((v, i) => {
      if (!v || v === ' ' || v === '-') return; const p = pos(i); const isWin = cells.includes(i); const pulse = isWin ? 1 + 0.1 * Math.sin(t * 9) : 1;
      c.save(); c.translate(p.x, p.y); c.scale(pulse, pulse); c.lineWidth = Math.max(3, cell / 9); c.lineCap = 'round';
      if (v === 'X') { c.strokeStyle = isWin ? '#ff5a7a' : 'rgba(255,90,122,.55)'; c.beginPath(); c.moveTo(-r, -r); c.lineTo(r, r); c.moveTo(r, -r); c.lineTo(-r, r); c.stroke(); } else { c.strokeStyle = isWin ? '#4de1ff' : 'rgba(77,225,255,.55)'; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke(); }
      c.restore();
    });
    if (cells.length > 1) {
      const a = pos(cells[0]), b = pos(cells[cells.length - 1]); const k = ease((t - 0.3) / 0.7); c.save(); c.shadowColor = '#ffd24a'; c.shadowBlur = 24; c.strokeStyle = '#ffd24a'; c.lineWidth = Math.max(6, cell / 6); c.lineCap = 'round';
      c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k); c.stroke(); c.restore();
    }
    popText(c, short(name, 14) + ' WINS!', W / 2, 52, 44, 0.9, t, '#ffd24a', '#14102e');
    popText(c, (mark === 'O' ? '⭕' : '✕') === '✕' ? 'X takes it' : 'O takes it', W / 2, 520, 34, 1.3, t, '#fff', '#14102e');
    drawConfetti(c, cf, t);
  }, 'winttt');
}

// ---------------------------------------------------------------- WORDLE
function wordle({ word, guesses, name }) {
  const w = String(word || 'WORDLE').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 9) || 'WORDLE'; const n = w.length; const sz = Math.min(100, Math.floor((W - 90) / n) - 10); const gap = 10; const tot = n * (sz + gap) - gap; const x0 = (W - tot) / 2;
  const cf = confetti(90, ['#6aaa64', '#c9b458', '#fff', '#787c7e']);
  return make((c, t) => {
    c.fillStyle = '#121213'; c.fillRect(0, 0, W, H);
    outlined(c, 'SOLVED!', W / 2, 105, 62, '#6aaa64', '#0a0a0a', 8);
    for (let i = 0; i < n; i++) {
      const t0 = 0.3 + i * 0.2; const f = clamp((t - t0) / 0.5); const sy = Math.abs(Math.cos(f * Math.PI)); const green = f > 0.5;
      const bounce = t > 0.3 + n * 0.2 + 0.5 ? Math.max(0, Math.sin((t - (0.8 + n * 0.2) - i * 0.07) * 9)) * -14 * Math.exp(-(t - (0.8 + n * 0.2)) * 1.2) : 0;
      const cx = x0 + i * (sz + gap) + sz / 2, cy = 290 + bounce; c.save(); c.translate(cx, cy); c.scale(1, f > 0 && f < 1 ? Math.max(0.02, sy) : 1);
      c.fillStyle = green ? '#6aaa64' : '#121213'; c.strokeStyle = green ? '#6aaa64' : '#565758'; c.lineWidth = 4; c.fillRect(-sz / 2, -sz / 2, sz, sz); c.strokeRect(-sz / 2, -sz / 2, sz, sz);
      c.fillStyle = '#fff'; c.font = `bold ${Math.round(sz * 0.6)}px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(w[i], 0, 3); c.restore();
    }
    popText(c, short(name, 16), W / 2, 440, 46, 1.6, t, '#fff', '#0a0a0a');
    subtitle(c, [`in ${guesses} ${guesses === 1 ? 'guess' : 'guesses'}`], t, 1.9, 495);
    drawConfetti(c, cf, t);
  }, 'winwd');
}

// ---------------------------------------------------------------- LUDO
function ludo({ name, color }) {
  const cols = { red: '#e0353b', green: '#2fa34a', yellow: '#f2c230', blue: '#2f6fe0' }; const win = cols[String(color || '').toLowerCase()] || '#ffd24a';
  const cf = confetti(100, Object.values(cols).concat(['#fff']));
  return make((c, t) => {
    c.fillStyle = '#1b1530'; c.fillRect(0, 0, W, H);
    const S = 340, ox = W / 2 - S / 2, oy = 120; // four-colour board
    [['red', 0, 0], ['green', 1, 0], ['blue', 0, 1], ['yellow', 1, 1]].forEach(([k, qx, qy]) => { c.fillStyle = cols[k]; c.globalAlpha = k === String(color).toLowerCase() ? 1 : 0.7; c.fillRect(ox + qx * S / 2, oy + qy * S / 2, S / 2, S / 2); }); c.globalAlpha = 1;
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(ox + S / 2 - 50, oy + S / 2 - 50); c.lineTo(ox + S / 2 + 50, oy + S / 2 - 50); c.lineTo(ox + S / 2 + 50, oy + S / 2 + 50); c.lineTo(ox + S / 2 - 50, oy + S / 2 + 50); c.closePath(); c.fill();
    c.strokeStyle = '#1b1530'; c.lineWidth = 6; c.strokeRect(ox, oy, S, S);
    // pawn hops from the corner to the centre
    const k = ease(t / 1.3); const px = ox + 40 + (S / 2 - 40) * k, py = oy + S - 40 - (S / 2 - 40) * k - Math.abs(Math.sin(t * 9)) * 40 * (1 - k * 0.6);
    c.save(); c.translate(px, py); const sc = 1 + (t > 1.3 ? 0.35 * Math.sin(clamp((t - 1.3) / 0.4) * Math.PI) : 0); c.scale(sc, sc);
    c.fillStyle = win; c.strokeStyle = '#111'; c.lineWidth = 4; c.beginPath(); c.arc(0, -26, 17, 0, Math.PI * 2); c.fill(); c.stroke(); c.beginPath(); c.moveTo(-24, 20); c.quadraticCurveTo(-12, -10, 0, -8); c.quadraticCurveTo(12, -10, 24, 20); c.closePath(); c.fill(); c.stroke(); c.restore();
    popText(c, 'ALL HOME!', W / 2, 78, 60, 1.0, t, '#ffd24a', '#150f26');
    popText(c, short(name, 16) + ' WINS', W / 2, 520, 48, 1.4, t, '#fff', '#150f26');
    drawConfetti(c, cf, t);
  }, 'winld');
}

/** send helper: video as GIF; returns true if sent, false so the caller can fall back to its old image */
async function sendWin(sock, chatId, build, caption, extra = {}, opts) {
  try {
    const mp4 = await build();
    await sock.sendMessage(chatId, { video: mp4, caption, gifPlayback: true, mimetype: 'video/mp4', ...extra }, opts);
    return true;
  } catch (e) { console.error('[winClip] failed, using still image:', e && e.message); return false; }
}
module.exports = { scrabble, chess, ttt, wordle, ludo, sendWin };
