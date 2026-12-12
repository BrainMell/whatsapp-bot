'use strict';
// Ludo animations.
//  * DICE CLIPS are PREMADE: one tumbling-die clip per colour x face (24 tiny mp4s). They are rendered once (warmed in the
//    background after boot, cached on disk + in memory), so a roll sends instantly with no render at all.
//  * MOVE CLIPS are rendered per move but are cheap: the static board is cached, so a clip is ~40 painted frames of pawns
//    only (a pawn hops square by square, captured pawns get knocked back to their yard, home arrivals sparkle).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createCanvas } = require('canvas');
const clipEncode = require('../clipEncode');
const B = require('./board');
const R = require('./render');

const CACHE_VERSION = 'v1';
const FACES = [1, 2, 3, 4, 5, 6];
const ease = { out: (t) => 1 - Math.pow(1 - t, 3), inOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2), back: (t) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); } };
const lerp = (a, b, t) => a + (b - a) * t;

function cacheDir() {
  try { const d = require('../../../botConfig').getDataPath('ludo_clips'); fs.mkdirSync(d, { recursive: true }); return d; } catch (e) { /* fall through */ }
  const d = path.join(os.tmpdir(), 'ludo_clips'); try { fs.mkdirSync(d, { recursive: true }); } catch (e) { /* ignore */ } return d;
}

// ---- dice ---------------------------------------------------------------------------------------------------------
const DICE = { W: 400, H: 400, FPS: 20, TUMBLE: 18, LAND: 12 };
function drawDiceFrame(c, color, value, f) {
  const P = R.PALETTE[color], { W, H, TUMBLE, LAND } = DICE, cx = W / 2, baseY = H * 0.55;
  const bg = c.createRadialGradient(cx, H * 0.45, 20, cx, H * 0.5, W * 0.75); bg.addColorStop(0, '#222a5c'); bg.addColorStop(1, '#0a0d24');
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
  const halo = c.createRadialGradient(cx, baseY, 10, cx, baseY, 190); halo.addColorStop(0, P.main + '66'); halo.addColorStop(1, P.main + '00'); c.fillStyle = halo; c.fillRect(0, 0, W, H);

  let rot = 0, size = 150, y = baseY, face = value, ghosts = [];
  if (f < TUMBLE) {
    const t = f / (TUMBLE - 1), dir = value % 2 ? 1 : -1;
    rot = dir * (1 - ease.out(t)) * Math.PI * 5.2 + Math.sin(t * 9) * 0.12 * (1 - t);
    y = baseY - Math.abs(Math.sin(t * Math.PI * 2.6)) * (1 - t * 0.85) * 120;
    size = 150 + Math.sin(t * Math.PI * 5) * 8;
    face = f >= TUMBLE - 2 ? value : FACES[(f * 5 + value * 3) % 6];
    for (let g = 1; g <= 2 && f - g >= 0; g++) { const tp = (f - g) / (TUMBLE - 1); ghosts.push({ rot: dir * (1 - ease.out(tp)) * Math.PI * 5.2, y: baseY - Math.abs(Math.sin(tp * Math.PI * 2.6)) * (1 - tp * 0.85) * 120, a: 0.16 / g, face: FACES[((f - g) * 5 + value * 3) % 6] }); }
  } else {
    const t = (f - TUMBLE) / (LAND - 1);
    size = 150 * lerp(1.22, 1, ease.back(Math.min(1, t * 1.2)));
    y = baseY - Math.sin(Math.min(1, t * 1.6) * Math.PI) * 14 * (1 - t);
  }
  c.beginPath(); c.ellipse(cx, baseY + 96, 78 * (1 - (baseY - y) / 420), 15, 0, 0, Math.PI * 2); c.fillStyle = 'rgba(0,0,0,0.38)'; c.fill();
  for (const g of ghosts) R.drawDie(c, cx, g.y, size, g.face, { color, rot: g.rot, alpha: g.a });
  R.drawDie(c, cx, y, size, face, { color, rot });
  if (f >= TUMBLE) {
    const t = (f - TUMBLE) / (LAND - 1);
    c.save(); c.globalAlpha = Math.max(0, 0.9 - t * 1.1); c.lineWidth = 6 * (1 - t) + 1; c.strokeStyle = P.light; c.beginPath(); c.arc(cx, baseY, 90 + t * 120, 0, Math.PI * 2); c.stroke();
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + 0.3, r = 105 + t * 95; c.fillStyle = '#fff3b0'; c.beginPath(); c.arc(cx + Math.cos(a) * r, baseY + Math.sin(a) * r * 0.85, 4 * (1 - t) + 1, 0, Math.PI * 2); c.fill(); }
    c.restore();
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.globalAlpha = Math.min(1, t * 2.2);
    c.font = `bold 46px ${R.FONT}`; c.fillStyle = '#ffffff'; c.shadowColor = P.main; c.shadowBlur = 14; c.fillText(value === 6 ? 'SIX!' : String(value), cx, H - 44); c.restore();
  }
}
async function renderDiceClip(color, value) {
  R.ensureFonts();
  const cv = createCanvas(DICE.W, DICE.H), c = cv.getContext('2d'), total = DICE.TUMBLE + DICE.LAND + 6;
  return clipEncode.encode(function* frames() {
    for (let f = 0; f < total; f++) { drawDiceFrame(c, color, value, Math.min(f, DICE.TUMBLE + DICE.LAND - 1)); yield cv.toBuffer('raw'); }
  }, { W: DICE.W, H: DICE.H, FPS: DICE.FPS, crf: 27, prefix: 'ludodice' });
}

const mem = new Map();
const inflight = new Map();
const diceFile = (color, value) => path.join(cacheDir(), `dice_${CACHE_VERSION}_${color}_${value}.mp4`);
/** premade clip buffer (memory -> disk -> render+cache). Resolves instantly once warmed. */
async function getDiceClip(color, value) {
  const key = `${color}${value}`;
  if (mem.has(key)) return mem.get(key);
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    const f = diceFile(color, value);
    try { if (fs.existsSync(f)) { const b = fs.readFileSync(f); if (b.length > 500) { mem.set(key, b); return b; } } } catch (e) { /* re-render */ }
    const b = await renderDiceClip(color, value);
    try { fs.writeFileSync(f, b); } catch (e) { /* cache is best effort */ }
    mem.set(key, b); return b;
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}
let warming = false;
/** render any missing dice clips in the background, one at a time, politely (never competes with a live game for long) */
async function warmDiceClips(colors = B.COLORS) {
  if (warming) return; warming = true;
  try {
    for (const color of colors) for (const v of FACES) {
      if (mem.has(`${color}${v}`)) continue;
      try { await getDiceClip(color, v); } catch (e) { console.warn('[Ludo] dice warm failed', color, v, e && e.message); }
      await new Promise((r) => setTimeout(r, 150));
    }
  } finally { warming = false; }
}

// ---- move clip ----------------------------------------------------------------------------------------------------
const MOVE = { SIZE: Number(process.env.LUDO_CLIP_SIZE) || 640, FPS: 14 };
function centreOf(color, id, progress) {
  if (progress === -1) { const [r, c] = B.yardSlot(color, id - 1); return R.px(r - 0.5, c - 0.5); }
  const cell = B.cellOf(color, progress); return R.px(cell[0], cell[1]);
}
/**
 * game = state AFTER the move; game.lastMove describes it. nameOf(jid) -> display name.
 * Returns an mp4 Buffer.
 */
async function renderMoveClip(game, { nameOf } = {}) {
  R.ensureFonts();
  const lm = game.lastMove; if (!lm) throw new Error('no move to animate');
  const S = MOVE.SIZE, k = S / R.S;
  const cv = createCanvas(S, S), c = cv.getContext('2d');
  const finalSpecs = R.pawnSpecs(game);
  const mover = finalSpecs.find((p) => p.key === lm.color + lm.pieceId);
  const nm = (pl) => R.cleanName(nameOf ? nameOf(pl.fullJid) : '', `Player ${game.players.indexOf(pl) + 1}`);

  // pixel waypoints: start spot -> every square passed -> final (stacked) spot
  const pts = [centreOf(lm.color, lm.pieceId, lm.fromProgress)];
  for (const q of lm.steps) pts.push(centreOf(lm.color, lm.pieceId, q));
  if (mover) pts[pts.length - 1] = [mover.x, mover.y];
  const fromBase = lm.fromProgress === -1;
  const segFrames = fromBase ? 9 : 4;
  const hold0 = 3, landFx = 7, knockFrames = lm.captured.length ? 9 : 0, tail = 10;
  const moveFrames = (pts.length - 1) * segFrames;
  const total = hold0 + moveFrames + Math.max(landFx, knockFrames) + tail;

  // captured pawns: they sit on the landing square, then get launched back to their yard
  const landing = pts[pts.length - 1];
  const victims = lm.captured.map((v) => ({ key: v.color + v.pieceId, from: [landing[0], landing[1]], to: centreOf(v.color, v.pieceId, -1) }));
  const finished = lm.toProgress === B.FINISH;

  // everything that does not move is painted ONCE; each frame only blits it and repaints the pawns
  const bd = createCanvas(S, S), bc = bd.getContext('2d'); bc.setTransform(k, 0, 0, k, 0, 0); R.paintBackdrop(bc, game, { nameOf: nm });
  return clipEncode.encode(function* frames() {
    for (let f = 0; f < total; f++) {
      const ov = {};
      const mf = f - hold0;
      let lift = 0, pos = pts[0];
      if (mf >= 0 && mf < moveFrames) {
        const seg = Math.floor(mf / segFrames), t = ((mf % segFrames) + 1) / segFrames, a = pts[seg], b = pts[seg + 1];
        pos = [lerp(a[0], b[0], ease.inOut(t)), lerp(a[1], b[1], ease.inOut(t))];
        lift = Math.sin(t * Math.PI) * (fromBase ? 46 : 20);
      } else if (mf >= moveFrames) pos = pts[pts.length - 1];
      ov[lm.color + lm.pieceId] = { x: pos[0], y: pos[1], lift, s: 1 + (lift > 0 ? 0.12 : 0) };
      // victims stay put until the mover lands, then fly home along an arc
      const lf = mf - moveFrames;
      for (const v of victims) {
        if (lf < 0) { ov[v.key] = { x: v.from[0], y: v.from[1], s: 0.9 }; continue; }
        const t = Math.min(1, lf / Math.max(1, knockFrames - 1));
        ov[v.key] = { x: lerp(v.from[0], v.to[0], ease.out(t)), y: lerp(v.from[1], v.to[1], ease.out(t)), lift: Math.sin(t * Math.PI) * 70, s: 0.9 + 0.1 * t };
      }
      const specs = R.pawnSpecs(game, {});
      for (const sp of specs) { const o = ov[sp.key]; if (o) Object.assign(sp, o); }
      c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(bd, 0, 0);
      c.save(); c.setTransform(k, 0, 0, k, 0, 0);
      R.paintOverlay(c, specs, lf >= 0 ? landing : null);
      // landing burst / capture flash / home sparkles
      if (lf >= 0) {
        const t = Math.min(1, lf / landFx);
        c.save(); c.globalAlpha = Math.max(0, 1 - t); c.lineWidth = 7 * (1 - t) + 1; c.strokeStyle = victims.length ? '#ff6a5c' : finished ? '#ffe27a' : '#ffffff';
        c.beginPath(); c.arc(landing[0], landing[1], 20 + t * 70, 0, Math.PI * 2); c.stroke();
        if (victims.length || finished) for (let i = 0; i < 10; i++) { const ang = (i / 10) * Math.PI * 2, r = 16 + t * 82; c.fillStyle = victims.length ? '#ffb199' : '#fff3b0'; c.beginPath(); c.arc(landing[0] + Math.cos(ang) * r, landing[1] + Math.sin(ang) * r, 5 * (1 - t) + 1, 0, Math.PI * 2); c.fill(); }
        c.restore();
      }
      c.restore();
      yield cv.toBuffer('raw');
    }
  }, { W: S, H: S, FPS: MOVE.FPS, crf: 26, prefix: 'ludomove' });
}

module.exports = { getDiceClip, warmDiceClips, renderMoveClip, renderDiceClip, drawDiceFrame, DICE };
