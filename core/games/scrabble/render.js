'use strict';
// Scrabble renderer: board stills, private rack images, tile-drop clips (canvas + ffmpeg).
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const { createCanvas } = require('canvas');
const R = require('./rules');
const { N, PTS, PREM } = R;

const W = 960, H = 1180, CELL = 54, OX = 75, OY = 132, FPS = 15;
const UI = '"Poppins","DejaVu Sans",sans-serif';
const PCOL = ['#ffd24a', '#4fc3f7', '#ff7a90', '#9be564'];
const PREMCOL = { TW: '#d8403a', DW: '#f1a39b', TL: '#2f7fc1', DL: '#a9d4ee' };
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };

function tile(c, x, y, s, ch, blank, hl) {
  c.fillStyle = 'rgba(0,0,0,.35)'; rr(c, x + 2, y + 3, s, s, s * .14); c.fill();
  const g = c.createLinearGradient(x, y, x + s, y + s); g.addColorStop(0, '#fbeccb'); g.addColorStop(1, '#e3c88e');
  c.fillStyle = g; rr(c, x, y, s, s, s * .14); c.fill();
  c.strokeStyle = hl ? '#ffb300' : '#b99a57'; c.lineWidth = hl ? 3 : 1.4; rr(c, x + .7, y + .7, s - 1.4, s - 1.4, s * .13); c.stroke();
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `bold ${Math.round(s * .62)}px ${UI}`; c.fillStyle = blank ? '#2f6fb5' : '#2a1d08'; c.fillText(ch, x + s * .47, y + s * .52);
  if (blank) { c.strokeStyle = '#2f6fb5'; c.lineWidth = 1.6; rr(c, x + s * .1, y + s * .1, s * .8, s * .8, s * .1); c.stroke(); }
  else { c.font = `600 ${Math.round(s * .24)}px ${UI}`; c.textAlign = 'right'; c.fillText(String(PTS[ch] || 0), x + s - s * .08, y + s - s * .17); }
}

function background(c) {
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#10343a'); g.addColorStop(1, '#0a1f24'); c.fillStyle = g; c.fillRect(0, 0, W, H);
}
function boardFrame(c) {
  c.fillStyle = '#5b3a1a'; rr(c, OX - 20, OY - 20, N * CELL + 40, N * CELL + 40, 16); c.fill();
  c.fillStyle = '#1b6a4a'; rr(c, OX - 6, OY - 6, N * CELL + 12, N * CELL + 12, 6); c.fill();
}
function grid(c, labels) {
  for (let r = 0; r < N; r++) for (let col = 0; col < N; col++) {
    const x = OX + col * CELL, y = OY + r * CELL, p = PREM[r][col];
    c.fillStyle = p ? PREMCOL[p] : '#2b8a63'; c.fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
    if (p) { c.fillStyle = (p === 'DL' || p === 'DW') ? 'rgba(40,20,20,.7)' : 'rgba(255,255,255,.92)'; c.font = `bold 15px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(r === 7 && col === 7 ? '★' : p, x + CELL / 2, y + CELL / 2); }
  }
  c.fillStyle = '#9fd8c1'; c.font = `600 17px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let i = 0; i < N; i++) { c.fillText(String.fromCharCode(65 + i), OX + i * CELL + CELL / 2, OY - 26); c.fillText(String(i + 1), OX - 32, OY + i * CELL + CELL / 2); }
}
function header(c, info) {
  c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(0, 0, W, 86); c.fillStyle = '#ffd24a'; c.fillRect(0, 86, W, 3);
  c.textAlign = 'left'; c.textBaseline = 'middle'; c.font = `bold 40px ${UI}`; c.fillStyle = '#ffd24a'; c.fillText('SCRABBLE', 34, 36);
  c.font = `500 18px ${UI}`; c.fillStyle = '#bfe8d6'; c.fillText(info.sub || '', 36, 68);
  c.textAlign = 'right'; c.font = `bold 24px ${UI}`; c.fillStyle = '#fff'; c.fillText(info.turnLabel || '', W - 34, 36);
  c.font = `500 16px ${UI}`; c.fillStyle = '#8fc9b0'; c.fillText(`${info.bag} tiles in bag`, W - 34, 68);
}
function panel(c, info) {
  const y0 = OY + N * CELL + 34; const n = info.players.length; const rowH = Math.min(46, Math.floor((H - y0 - 14) / Math.max(1, n)));
  info.players.forEach((p, i) => {
    const y = y0 + i * rowH; const cur = i === info.turn;
    c.fillStyle = cur ? 'rgba(255,210,74,.16)' : 'rgba(255,255,255,.05)'; rr(c, 60, y, W - 120, rowH - 6, 12); c.fill();
    if (cur) { c.strokeStyle = '#ffd24a'; c.lineWidth = 2; rr(c, 60, y, W - 120, rowH - 6, 12); c.stroke(); }
    c.fillStyle = PCOL[i % 4]; c.beginPath(); c.arc(88, y + (rowH - 6) / 2, 11, 0, 7); c.fill();
    c.textBaseline = 'middle'; c.textAlign = 'left'; c.font = `600 22px ${UI}`; c.fillStyle = '#fff'; c.fillText(String(p.name).slice(0, 22) + (p.bot ? '  🤖' : ''), 112, y + (rowH - 6) / 2 + 1);
    c.textAlign = 'right'; c.font = `bold 28px ${UI}`; c.fillStyle = PCOL[i % 4]; c.fillText(String(p.score), W - 90, y + (rowH - 6) / 2 + 1);
    c.font = `500 15px ${UI}`; c.fillStyle = '#8fc9b0'; c.fillText(`${p.tiles} tiles`, W - 170, y + (rowH - 6) / 2 + 2);
  });
}
/** board: R.newBoard() state; opts.hidden: Set("r,c") not drawn; opts.last: Set("r,c") highlighted; opts.drop: Map("r,c" -> {k:0..1}) */
function draw(c, board, info, opts = {}) {
  background(c); header(c, info); boardFrame(c); grid(c);
  for (let r = 0; r < N; r++) for (let col = 0; col < N; col++) {
    const t = board[r][col]; if (!t) continue; const key = r + ',' + col;
    if (opts.hidden && opts.hidden.has(key)) continue;
    tile(c, OX + col * CELL + 2, OY + r * CELL + 2, CELL - 4, t.ch, t.blank, opts.last && opts.last.has(key));
  }
  panel(c, info);
}
function still(board, info, opts) {
  const cv = createCanvas(W, H); draw(cv.getContext('2d'), board, info, opts || {});
  return cv.toBuffer('image/jpeg', { quality: 0.92 });
}
function rackImage(rack, name, bag) {
  const w = 820, h = 300; const cv = createCanvas(w, h); const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#10343a'); g.addColorStop(1, '#0a1f24'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.textAlign = 'left'; c.textBaseline = 'middle'; c.font = `bold 30px ${UI}`; c.fillStyle = '#ffd24a'; c.fillText('YOUR RACK', 34, 38);
  c.font = `500 18px ${UI}`; c.fillStyle = '#9fd8c1'; c.fillText(`${name}  -  ${bag} tiles left in the bag`, 34, 72);
  const tw = rack.length * 100 + 40; const x0 = (w - tw) / 2;
  const wood = c.createLinearGradient(0, 110, 0, 250); wood.addColorStop(0, '#8a5a2b'); wood.addColorStop(1, '#5b3a1a'); c.fillStyle = wood; rr(c, x0, 120, tw, 130, 18); c.fill();
  c.fillStyle = 'rgba(0,0,0,.25)'; rr(c, x0 + 10, 138, tw - 20, 100, 12); c.fill();
  rack.forEach((t, i) => tile(c, x0 + 20 + i * 100, 148, 88, t === '?' ? ' ' : t, false, false));
  rack.forEach((t, i) => { if (t === '?') { c.font = `bold 40px ${UI}`; c.fillStyle = '#2f6fb5'; c.textAlign = 'center'; c.fillText('★', x0 + 20 + i * 100 + 42, 148 + 46); c.font = `500 14px ${UI}`; c.fillText('BLANK', x0 + 20 + i * 100 + 44, 148 + 76); } });
  return cv.toBuffer('image/jpeg', { quality: 0.93 });
}

function encodeMP4(frames) {
  return new Promise((resolve, reject) => {
    const out = path.join(os.tmpdir(), `sb_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 1e6)}.mp4`);
    const args = ['-y', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-video_size', `${W}x${H}`, '-framerate', String(FPS), '-i', 'pipe:0',
      '-c:v', 'libx264', '-profile:v', 'baseline', '-level', '3.1', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-crf', '22', '-movflags', '+faststart', '-an', out];
    const p = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = ''; p.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
    p.on('error', reject);
    p.on('exit', (code) => { try { if (code !== 0) return reject(new Error('ffmpeg ' + code + ' ' + err.slice(-200))); const b = fs.readFileSync(out); fs.unlinkSync(out); resolve(b); } catch (e) { reject(e); } });
    (async () => { for (const f of frames()) { if (!p.stdin.write(f)) await new Promise((r) => p.stdin.once('drain', r)); } p.stdin.end(); })().catch((e) => { try { p.kill('SIGKILL'); } catch (e2) {} reject(e); });
  });
}
const ease = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
const bounce = (t) => { t = Math.max(0, Math.min(1, t)); return 1 + 0.3 * Math.sin(t * Math.PI) * (1 - t); };
const raw = (cv) => cv.toBuffer('raw');

/** boardBefore: board state before the move; mv: { placed:[{r,c,ch,blank}], score, word, bingo, name } */
function moveClip(boardBefore, mv, info) {
  const cv = createCanvas(W, H); const c = cv.getContext('2d');
  const after = boardBefore.map((row) => row.slice()); for (const p of mv.placed) after[p.r][p.c] = { ch: p.ch, blank: !!p.blank };
  const hidden = new Set(mv.placed.map((p) => p.r + ',' + p.c));
  const per = 4, drop = 6; const total = mv.placed.length * per + drop + 6;
  const sparks = []; if (mv.bingo) for (let i = 0; i < 60; i++) sparks.push({ a: Math.random() * 6.283, sp: 120 + Math.random() * 380, r: 2 + Math.random() * 4, col: ['#ffd24a', '#fff', '#7ff', '#ff8ad8'][i % 4] });
  return encodeMP4(function* () {
    for (let f = 0; f < total; f++) {
      draw(c, boardBefore, info, { hidden: new Set() });
      mv.placed.forEach((p, i) => {
        const k = (f - i * per) / drop; if (k <= 0) return;
        const x = OX + p.c * CELL + 2, y = OY + p.r * CELL + 2, kk = ease(k);
        c.save(); c.globalAlpha = Math.min(1, k * 2.2); c.translate(x + (CELL - 4) / 2, y + (CELL - 4) / 2 - (1 - kk) * 70); const s = bounce(k) * (1 + (1 - kk) * .25); c.scale(s, s);
        tile(c, -(CELL - 4) / 2, -(CELL - 4) / 2, CELL - 4, p.ch, p.blank, true); c.restore();
      });
      // banner
      const lastF = (mv.placed.length - 1) * per + drop; const bk = (f - lastF) / 6;
      if (bk > 0) {
        c.save(); c.globalAlpha = Math.min(1, bk * 1.6); c.fillStyle = 'rgba(8,24,18,.82)'; rr(c, 150, OY + N * CELL / 2 - 52, W - 300, 104, 22); c.fill();
        c.strokeStyle = '#ffd24a'; c.lineWidth = 3; rr(c, 150, OY + N * CELL / 2 - 52, W - 300, 104, 22); c.stroke();
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `bold 40px ${UI}`; c.fillStyle = '#fff'; c.fillText(`${mv.word.toUpperCase()}  +${mv.score}`, W / 2, OY + N * CELL / 2 - 12);
        c.font = `500 20px ${UI}`; c.fillStyle = '#bfe8d6'; c.fillText(mv.bingo ? 'BINGO! +50 for using all 7 tiles' : String(mv.name || ''), W / 2, OY + N * CELL / 2 + 28); c.restore();
        if (mv.bingo) for (const s of sparks) { const d = s.sp * ease(bk * .8); c.globalAlpha = Math.max(0, 1 - bk * .5); c.fillStyle = s.col; c.beginPath(); c.arc(W / 2 + Math.cos(s.a) * d, OY + N * CELL / 2 + Math.sin(s.a) * d, s.r, 0, 7); c.fill(); c.globalAlpha = 1; }
      }
      yield raw(cv);
    }
    draw(c, after, info.after || info, { last: hidden }); const settle = raw(cv); for (let i = 0; i < 45; i++) yield settle;
  });
}
module.exports = { still, rackImage, moveClip, W, H };
