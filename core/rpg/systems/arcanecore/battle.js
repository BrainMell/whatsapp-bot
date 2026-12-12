'use strict';
const { loadImage } = require('canvas');

const TAU = Math.PI * 2;
const PHASES = 8;
const SPRITE_PX = 192;
const CACHE_MAX = 96;
const MAX_PHASES_PER_CORE = 2;
const cache = new Map();

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function unitJid(u) {
  if (!u) return null;
  return u.jid || u.userId || u.id || null;
}

function isFallen(u) {
  if (!u) return false;
  if (u.isDead || u.justDied) return true;
  const hp = Number(u.currentHP ?? (u.stats && u.stats.hp) ?? u.hp ?? 1);
  return !(hp > 0);
}
// A Core accompanies its soul even in death: living -> bright and hovering, fallen -> dim, cracked and resting low.
function eligible(u) {
  if (!u || u._isSummon || u.mode === 'summon') return false;
  return true;
}

function spriteBuffer(jid, phase) {
  const registry = require('../../registry');
  const api = require('./index');
  const eco = registry.use('economy').economy;
  const user = eco.getUser(jid);
  if (!user) return null;
  const had = !!(user.core && user.core.seed);
  const snap = api.snapshot(user);
  if (!had) { try { eco.scheduleSave(jid); } catch (e) { /* cosmetic */ } }
  const sig = api.signature(snap);
  let usePhase = phase;
  const have = [];
  for (let p = 0; p < PHASES; p++) if (cache.has(`${sig}|${p}`)) have.push(p);
  if (!have.includes(phase) && have.length >= MAX_PHASES_PER_CORE) {
    usePhase = have.reduce((b, p) => {
      const d = Math.min(Math.abs(p - phase), PHASES - Math.abs(p - phase));
      const db = Math.min(Math.abs(b - phase), PHASES - Math.abs(b - phase));
      return d < db ? p : b;
    }, have[0]);
  }
  const key = `${sig}|${usePhase}`;
  let png = cache.get(key);
  if (png) {
    cache.delete(key);
    cache.set(key, png);
  } else {
    const { renderCoreSprite } = require('./renderer');
    png = renderCoreSprite(snap.core, snap.sigils, snap.stage, { traits: snap.state.traits, size: SPRITE_PX, t: usePhase / PHASES });
    cache.set(key, png);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  }
  return { png, glow: snap.core.palette.glow, phase };
}

function currentPhase() {
  return Math.floor(Date.now() / 1400) % PHASES;
}

async function spriteFor(jid, phase) {
  const sb = spriteBuffer(jid, phase);
  if (!sb) return null;
  return { img: await loadImage(sb.png), glow: sb.glow };
}

function drawFallenCore(ctx, img, unit, side, W, solved) {
  const pos = solved || place(unit, side, W);
  const cy = unit.feetY - pos.d * 0.46;                       // settled near the ground, no bob
  const { createCanvas } = require('canvas');
  const t = createCanvas(Math.ceil(pos.d), Math.ceil(pos.d)), tc = t.getContext('2d');
  tc.drawImage(img, 0, 0, t.width, t.height);
  tc.globalCompositeOperation = 'source-atop';
  tc.fillStyle = 'rgba(14,14,24,0.62)'; tc.fillRect(0, 0, t.width, t.height);   // drained of colour
  tc.globalCompositeOperation = 'source-over';
  tc.strokeStyle = 'rgba(0,0,0,0.75)'; tc.lineWidth = Math.max(1, pos.d * 0.012); tc.lineCap = 'round';
  tc.beginPath(); tc.moveTo(t.width * 0.46, t.height * 0.22); tc.lineTo(t.width * 0.52, t.height * 0.42); tc.lineTo(t.width * 0.44, t.height * 0.58); tc.lineTo(t.width * 0.55, t.height * 0.80); tc.stroke();
  tc.beginPath(); tc.moveTo(t.width * 0.52, t.height * 0.42); tc.lineTo(t.width * 0.68, t.height * 0.50); tc.stroke();
  drawGroundShadow(ctx, pos.x, unit.feetY, pos.d, unit.feetY - cy);
  ctx.save();
  ctx.globalAlpha = 0.58;
  ctx.drawImage(t, pos.x - pos.d / 2, cy - pos.d / 2, pos.d, pos.d);
  ctx.restore();
}

function drawCore(ctx, img, glow, unit, side, W, o = {}) {
  if (o.fallen) return drawFallenCore(ctx, img, unit, side, W, o.pos);
  const bob = Math.sin(((o.phase || 0) / PHASES) * TAU) * 0.02;
  const pos = o.pos || place(unit, side, W);   // o.pos = crowd-solved spot (party scenes); solo scenes fall back to place()
  const cy = pos.y + pos.d * bob;
  drawGroundShadow(ctx, pos.x, unit.feetY, pos.d, unit.feetY - cy);
  if (o.acting) {
    const rad = pos.d * (o.ult ? 1.05 : 0.8);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(pos.x, cy, pos.d * 0.1, pos.x, cy, rad);
    g.addColorStop(0, `rgba(${glow[0]},${glow[1]},${glow[2]},${o.ult ? 0.7 : 0.5})`);
    g.addColorStop(1, `rgba(${glow[0]},${glow[1]},${glow[2]},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pos.x, cy, rad, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha = 0.96;
  ctx.drawImage(img, pos.x - pos.d / 2, cy - pos.d / 2, pos.d, pos.d);
  ctx.restore();
}

function place(unit, side, W) {
  const { cx, feetY, w, h } = unit;
  const d = clamp(h * 0.54, 52, 250);
  const margin = d * 0.06;
  const overflowFor = (sd) => {
    const xx = cx + sd * (w * 0.5 + d * 0.54);
    return xx - d / 2 < margin ? margin - (xx - d / 2) : xx + d / 2 > W - margin ? (xx + d / 2) - (W - margin) : 0;
  };
  // 2026-12-12 (owner: core sits behind the turn indicator / HP bar): a fighter near the frame edge used to push the
  // core straight over its head, right on the nameplate + HP bar. Try the OPEN side first (a left-edge fighter
  // gets the core in front of it, toward the arena) and only float overhead when neither side fits.
  let sd = side;
  if (overflowFor(sd) > d * 0.22 && overflowFor(-sd) <= d * 0.22) sd = -sd;
  let x = cx + sd * (w * 0.5 + d * 0.54);
  let y = feetY - h * 0.7;
  if (overflowFor(sd) > d * 0.22) {
    x = cx + sd * w * 0.2;
    y = feetY - h - d * 0.34 - h * 0.3;   // + clearance for the overhead name/HP bar + turn marker
  } else {
    x = clamp(x, d / 2 + margin, W - d / 2 - margin);
  }
  return { x, y, d };
}

// 2026-12-12 (owner: up to 4 players per party, plus enemies / dungeons / abyss / raids): a core must never sit on a
// neighbour, an enemy, an overhead name+HP bar, the bottom HUD or another core. Every fighter is an obstacle; candidates
// are tried in the owner's preferred order (beside the fighter, IN FRONT toward the enemy first) and the first spot that
// clears everything wins. Crowded rows shrink the core (1.0 -> 0.82 -> 0.66) before it is allowed to overlap anything.
const bodyRect = (u) => ({ x: u.cx - u.w / 2, y: u.feetY - u.h, w: u.w, h: u.h });
const barRect = (u) => { const bw = Math.max(u.w, u.h * 0.6) * 1.15, bh = u.h * 0.34; return { x: u.cx - bw / 2, y: u.feetY - u.h - bh, w: bw, h: bh }; };
function circleHit(cx, cy, r, rc) {
  const nx = clamp(cx, rc.x, rc.x + rc.w), ny = clamp(cy, rc.y, rc.y + rc.h);
  const dist = Math.hypot(cx - nx, cy - ny);
  if (dist > 0) return Math.max(0, r - dist);
  return r + Math.min(cx - rc.x, rc.x + rc.w - cx, cy - rc.y, rc.y + rc.h - cy);   // centre inside the rect: deep overlap
}
function solveCrowd(unit, side, W, H, obstacles, taken) {
  const base = clamp(unit.h * 0.54, 52, 250);
  const flat = [];
  const SC = [1, 0.82, 0.66];
  const spot = (sd, yf, sc) => { const d = base * sc, gap = unit.w * 0.5 + d * 0.5 + d * 0.04; return { x: unit.cx + sd * gap, y: unit.feetY - unit.h * yf, d, r: d * 0.46 }; };
  // A) IN FRONT of the fighter (owner's preference), shrinking before it is allowed to leave that side; low "ground pocket" last
  for (const sc of SC) for (const yf of [0.7, 0.45, 0.95, 0.2]) flat.push(spot(side, yf, sc));
  // B) the open side behind / opposite
  for (const sc of SC) for (const yf of [0.7, 0.45, 0.2]) flat.push(spot(-side, yf, sc));
  // C) last resort: above the head, clear of the name/HP bar
  for (const sc of SC) { const d = base * sc; flat.push({ x: unit.cx + side * unit.w * 0.2, y: unit.feetY - unit.h - unit.h * 0.34 - d * 0.55, d, r: d * 0.46 }); }
  const margin = base * 0.06, floor = H * 0.84;   // the bottom HUD plate/deck lives below ~85% of the height
  let best = null;
  for (let i = 0; i < flat.length; i++) {
    const c = flat[i];
    let pen = 0;
    if (c.x - c.r < margin) pen += margin - (c.x - c.r);
    if (c.x + c.r > W - margin) pen += (c.x + c.r) - (W - margin);
    if (c.y - c.r < 0) pen += c.r - c.y;
    if (c.y + c.r > floor) pen += (c.y + c.r) - floor;
    for (const rc of obstacles) pen += circleHit(c.x, c.y, c.r, rc);
    for (const t of taken) { const ov = c.r + t.r - Math.hypot(c.x - t.x, c.y - t.y); if (ov > 0) pen += ov; }
    pen += i * 0.01;   // keeps the owner's preference order on ties
    if (pen < 1) return { x: c.x, y: c.y, d: c.d };   // clean spot (first in preference order)
    if (!best || pen < best.pen) best = { pen, x: c.x, y: c.y, d: c.d };
  }
  return { x: best.x, y: best.y, d: best.d };
}

function drawGroundShadow(ctx, x, feetY, d, hoverH) {
  const rise = clamp(hoverH / (d * 3.2), 0, 1);
  const rx = d * (0.3 + rise * 0.1);
  const ry = rx * 0.2;
  ctx.save();
  ctx.translate(x, feetY - ry * 0.4);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
  g.addColorStop(0, `rgba(0,0,0,${(0.34 * (1 - rise * 0.55)).toFixed(3)})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

async function paintCores(ctx, anchors, players, s, opts = {}) {
  try {
    if (process.env.ARCANE_CORE_BATTLE === '0') return;
    const W = opts.W || (ctx.canvas && ctx.canvas.width) || 1024;
    const act = opts.act || null;
    const phase = currentPhase();
    const sy = Number.isFinite(opts.sy) && opts.sy > 0 ? opts.sy : s;
    const H = opts.H || (ctx.canvas && ctx.canvas.height) || 687;
    const toUnit = (a) => ({ cx: Number(a.x) * s, feetY: Number(a.feetY) * sy, w: Math.max(24, Number(a.w) || 60) * s, h: Math.max(40, Number(a.h) || 120) * sy });
    const everyone = (anchors || []).filter((a) => a && Number.isFinite(Number(a.x)) && Number.isFinite(Number(a.feetY)));
    const taken = [];
    // front row (largest feetY) picks first so the fighters nearest the camera keep the preferred spot
    const ordered = (anchors || []).filter((a) => a && a.side === 'player').slice().sort((p, q) => (Number(q.feetY) || 0) - (Number(p.feetY) || 0));
    for (const a of ordered) {
      const u = (players || [])[a.index];
      if (!eligible(u)) { if (process.env.ARCANE_DIAG === '1') console.log('[CoreDiag] skipped ineligible unit', u && u.name); continue; }
      const jid = unitJid(u);
      if (!jid) { if (process.env.ARCANE_DIAG === '1') console.log('[CoreDiag] no jid on unit', u && u.name); continue; }
      let res;
      try { res = await spriteFor(jid, phase); } catch (e) { res = null; }
      if (!res) { if (process.env.ARCANE_DIAG === '1') console.log('[CoreDiag] no sprite for', jid); continue; }
      const unit = {
        cx: Number(a.x) * s,
        feetY: Number(a.feetY) * sy,
        w: Math.max(24, Number(a.w) || 60) * s,
        h: Math.max(40, Number(a.h) || 120) * sy,
      };
      if (!Number.isFinite(unit.cx) || !Number.isFinite(unit.feetY)) continue;
      const side = opts.side != null ? opts.side : (unit.cx < W / 2 ? 1 : -1);   // 2026-12-12 owner: core hovers beside the fighter, IN FRONT (toward the enemy)
      const acting = !!(act && (act.attackerSide || 'player') === 'player' && Number(act.attackerIndex || 0) === a.index && (act.skillName || act.vfx || act.ult));
      let pos = null;
      try {
        const obstacles = [];
        for (const o of everyone) { if (o === a) { obstacles.push(barRect(unit)); continue; } const ou = toUnit(o); obstacles.push(bodyRect(ou), barRect(ou)); }
        pos = solveCrowd(unit, side, W, H, obstacles, taken);
        taken.push({ x: pos.x, y: pos.y, r: pos.d * 0.46 });
      } catch (e) { pos = null; }
      drawCore(ctx, res.img, res.glow, unit, side, W, { phase, acting: acting && !isFallen(u), ult: !!(act && act.ult), fallen: isFallen(u), pos });
    }
  } catch (e) {
    console.warn('[ArcaneCore] battle paint skipped:', e && e.message ? e.message : e);
  }
}

module.exports = { spriteFor, paintCores, drawCore, spriteBuffer, currentPhase, place, solveCrowd };
