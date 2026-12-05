'use strict';
const { loadImage } = require('canvas');

const TAU = Math.PI * 2;
const PHASES = 8;
const SPRITE_PX = 192;
const CACHE_MAX = 96;
const cache = new Map();

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function unitJid(u) {
  if (!u) return null;
  return u.jid || u.userId || u.id || null;
}

function eligible(u) {
  if (!u || u._isSummon || u.mode === 'summon') return false;
  if (u.isDead || u.justDied) return false;
  const hp = Number(u.currentHP ?? (u.stats && u.stats.hp) ?? u.hp ?? 1);
  return hp > 0;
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
  const key = `${api.signature(snap)}|${phase}`;
  let png = cache.get(key);
  if (png) {
    cache.delete(key);
    cache.set(key, png);
  } else {
    const { renderCoreSprite } = require('./renderer');
    png = renderCoreSprite(snap.core, snap.sigils, snap.stage, { traits: snap.state.traits, size: SPRITE_PX, t: phase / PHASES });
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

function drawCore(ctx, img, glow, unit, side, W, o = {}) {
  const bob = Math.sin(((o.phase || 0) / PHASES) * TAU) * 0.02;
  const pos = place(unit, side, W);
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
  let x = cx + side * (w * 0.5 + d * 0.34);
  let y = feetY - h * 0.7;
  const overflow = x - d / 2 < margin ? margin - (x - d / 2) : x + d / 2 > W - margin ? (x + d / 2) - (W - margin) : 0;
  if (overflow > d * 0.22) {
    x = cx + side * w * 0.2;
    y = feetY - h - d * 0.34;
  } else {
    x = clamp(x, d / 2 + margin, W - d / 2 - margin);
  }
  return { x, y, d };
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
    for (const a of anchors || []) {
      if (!a || a.side !== 'player') continue;
      const u = (players || [])[a.index];
      if (!eligible(u)) continue;
      const jid = unitJid(u);
      if (!jid) continue;
      let res;
      try { res = await spriteFor(jid, phase); } catch (e) { res = null; }
      if (!res) continue;
      const unit = {
        cx: Number(a.x) * s,
        feetY: Number(a.feetY) * s,
        w: Math.max(24, Number(a.w) || 60) * s,
        h: Math.max(40, Number(a.h) || 120) * s,
      };
      if (!Number.isFinite(unit.cx) || !Number.isFinite(unit.feetY)) continue;
      const side = opts.side != null ? opts.side : (unit.cx < W / 2 ? -1 : 1);
      const acting = !!(act && (act.attackerSide || 'player') === 'player' && Number(act.attackerIndex || 0) === a.index && (act.skillName || act.vfx || act.ult));
      drawCore(ctx, res.img, res.glow, unit, side, W, { phase, acting, ult: !!(act && act.ult) });
    }
  } catch (e) {
    console.warn('[ArcaneCore] battle paint skipped:', e && e.message ? e.message : e);
  }
}

module.exports = { spriteFor, paintCores, drawCore, spriteBuffer, currentPhase, place };
