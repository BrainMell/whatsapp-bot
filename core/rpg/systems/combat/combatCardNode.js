'use strict';
// ⚔️ Node-composed PvE battle card (HUD v6.1). Go supplies the HUD-less + nameplate-less layered
// scene (bg + sprites + cuts + anchors, hud:"none-clean"). Node paints: the slim OVERHEAD HP BARS
// (v6.1 RESTORED — owner: "keep the one where the players is green and the enemies is red"; Go's
// legacy red bars + name pills stay stripped), turn marker, hit flash, unit status visuals (shield
// bubbles + badges), rank chip, compact player plate and (when the active player owns summon
// cards) the floating deck hand. Returns null on ANY problem so the caller falls back to the Go card.
const { createCanvas, loadImage } = require('canvas');
const hud = require('./combatHud');
const auras = require('./statusAuras');
const unitFx = (side, idx, players, enemies) => { const u = side === 'enemy' ? enemies[idx] : players[idx]; if (!u || u.isDead || u.justDied) return null; return Array.isArray(u.statusEffects) ? u.statusEffects : null; };

/** 🎞️ Shared "chrome" painter (owner 2026-11-07: death clips vs card scenes showed different UI): the overhead
 *  unit bars + rank chip + compact player hub, drawn onto ANY plate canvas so death clips, kill-turn merges and
 *  card scenes all carry the identical HUD. hide = Set of enemy indices that are dying/dead (no bar). Never throws. */
async function paintChrome(c, s, o) {
  try {
    await hud.preload();
    const layers = o.layers || {}, players = o.players || [], enemies = o.enemies || [], hide = o.hide || new Set();
    const anchors = Array.isArray(layers.anchors) ? layers.anchors : [];
    const placed = [];
    for (const a of anchors) {
      if (a.side !== 'player' && a.side !== 'enemy') continue;
      if (a.side === 'enemy' && hide.has(Math.floor(Number(a.index) || 0))) continue;
      const u = a.side === 'enemy' ? enemies[a.index] : players[a.index];
      if (!u || u.isDead || u.justDied) continue;
      const hp = Number(u.currentHP ?? (u.stats && u.stats.hp) ?? 0); if (hp <= 0) continue;
      const maxHp = Number(u.maxHp ?? (u.stats && u.stats.maxHp) ?? 0);
      const fxCount = Array.isArray(u.statusEffects) ? u.statusEffects.filter((e) => e && e.icon).length : 0;
      const bw = Math.max(70, Math.min(120, (a.w || 90) * 0.9));
      let yOff = fxCount ? 26 : 0;
      for (let k = 0; k < 4; k++) {
        const clash = placed.some((q) => Math.abs(q.cx - a.x) < (q.bw + bw) / 2 + 4 && Math.abs(q.y - ((a.feetY - (a.h || 120)) - yOff)) < 24);
        if (!clash) break;
        yOff += 24;
      }
      placed.push({ cx: a.x, bw, y: (a.feetY - (a.h || 120)) - yOff });
      hud.drawUnitBar(c, a, { name: u.name, hp, maxHp, isBoss: u.isBoss, friendly: a.side === 'player', yOff }, s);
    }
    const rank = String(o.rank || 'F').toUpperCase();
    hud.drawRankBanner(c, o.floor > 0 ? 'FLOOR ' + o.floor : rank + ' RANK', s);
    const p = players[0];
    if (p) {
      const cut = (layers.cuts || []).find((x) => x.side === 'player' && x.index === 0);
      const st = p.stats || {};
      hud.drawPlayerHud(c, { name: p.name, hp: p.currentHP ?? st.hp, maxHp: p.maxHp ?? st.maxHp, energy: p.energy ?? st.energy, maxEnergy: p.maxEnergy ?? st.maxEnergy, level: p.level, portrait: await hud.portraitFromCut(cut) }, s);
    }
  } catch (e) { /* cosmetic */ }
}

async function renderNodeCard(players, enemies, options, api) {
  const t0 = Date.now();
  const payload = api.buildPayload(players, enemies, options);
  await hud.preload();
  const layers = await api.generateCombatLayers(players, enemies, { ...options, hud: 'none-clean' });
  if (!layers || !layers.bg || !layers.sprites) return null;
  const W = layers.w || 1024, H = layers.h || 687, s = W / hud.DW;
  const cv = createCanvas(W, H), c = cv.getContext('2d');
  c.drawImage(await loadImage(layers.bg), 0, 0, W, H);
  try { await require('./groundShadow').paintShadows(c, layers, s); } catch (e) { /* cosmetic */ }   // 2.5D cast shadows (owner: not round blobs)
  const anchors = Array.isArray(layers.anchors) ? layers.anchors : [];
  const act = options.action || null;
  // turn marker (golden ellipse under the acting unit, under the sprites)
  if (act) {
    const a = anchors.find((x) => x.side === (act.attackerSide || 'player') && x.index === (Number(act.attackerIndex) || 0));
    if (a) { c.save(); c.translate(a.x * s, a.feetY * s); c.scale(1, 0.28); const g = c.createRadialGradient(0, 0, 4, 0, 0, 62 * s); g.addColorStop(0, 'rgba(255,214,102,0.85)'); g.addColorStop(1, 'rgba(255,214,102,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 62 * s, 0, Math.PI * 2); c.fill(); c.restore(); }
  }
  for (const a of anchors) { const fx = unitFx(a.side, a.index, players, enemies); if (fx) auras.drawAuras(c, a, fx, s, 'ground'); }
  // 💀 ULT AOE SPLASH — round 2 (owner 2026-11-08 "Fix it" on the orb-blast reference): a monster
  // ultimate (Annihilation, type:'aoe') hits the WHOLE party, so the card shows it. Cinematic split:
  // the far blast field floods the scene UNDER the sprites (units stay solid — the reference's
  // flaw 4 "unit vanishes under the blast" can't happen), then the blast energy (rings, debris,
  // streaks) crosses OVER the field, and every OTHER living unit on the target side takes its own
  // splash. Everything paints UNDER the overhead bars and the player plate, so HUD text stays crisp
  // (the reference's double-exposed ghosting can't happen here), and everything is strictly gated
  // on act.ult + real damage (no stray glows without a backing event).
  if (act && act.ult) {
    try { require('./hitFx').drawUltNova(c, W, H, act, anchors, s, 'back'); } catch (e) { /* cosmetic */ }
  }
  try { await require('../../registry').use('arcanecore').paintCores(c, anchors, players, s, { act, W, H }); } catch (e) { /* cosmetic */ }
  c.drawImage(await loadImage(layers.sprites), 0, 0, W, H);
  if (act && (act.ult || act.aoe)) {
    try { const __fx = require('./hitFx'); await __fx.drawAoeSplash(c, layers, anchors, act, players, enemies, s); if (act.ult) __fx.drawUltNova(c, W, H, act, anchors, s, 'front'); } catch (e) { /* cosmetic */ }
  }
  // JRPG-style hit reaction on the target: knock-back red double image + slash + impact star + damage number
  try { await require('./hitFx').drawHitReaction(c, layers, anchors, act, s); } catch (e) { /* cosmetic */ }
  // overhead unit bars — v6.1 RESTORED (owner 2026-11-07: "both are gone now instead of the one,
  // keep the one where the players is green and the enemies is red"). These slim Node bars ARE
  // that display: green fill on the player roster, red on enemies / crimson on bosses. Go's
  // legacy nameplate pills stay stripped server-side via hud:"none-clean". A unit with status
  // badges lifts its bar above the badge row so the two never collide. Raw rosters feed the bars
  // (payload strips statusEffects, and HP lives on the same live objects).
  // 💀 round 2: bars VISIBLY move — the primary target's bar carries the fresh-wound segment
  // (hp -> hp+damage, hatched hot), and every AoE victim's bar pulses a white rim this turn.
  // Round 2b: nameplates never collide on crowded rosters — same-side bars paint left→right and
  // a name that would overlap the previous one is skipped (the bar itself always draws).
  const __rows = [];
  for (const a of anchors) {
    if (a.side !== 'player' && a.side !== 'enemy') continue;
    const u = a.side === 'enemy' ? enemies[a.index] : players[a.index];
    if (!u || u.isDead || u.justDied) continue;
    if ((Number(u.currentHP ?? (u.stats && u.stats.hp) ?? 0)) <= 0) continue;
    __rows.push({ a, u });
  }
  __rows.sort((p, q) => (p.a.side === q.a.side ? p.a.x - q.a.x : p.a.side === 'player' ? -1 : 1));
  const __nameEnd = { player: -1e9, enemy: -1e9 };
  const __placed = [];
  for (const { a, u } of __rows) {
    const hp = Number(u.currentHP ?? (u.stats && u.stats.hp) ?? 0);
    const maxHp = Number(u.maxHp ?? (u.stats && u.stats.maxHp) ?? 0);
    const fxCount = Array.isArray(u.statusEffects) ? u.statusEffects.filter((e) => e && e.icon).length : 0;
    const realDmg = act && !act.missed ? Math.floor(Number(act.damage) || 0) : 0;
    const isT = realDmg > 0 && a.side === act.targetSide && a.index === (Number(act.targetIndex) || 0);
    const isAoEV = act && act.aoe && realDmg > 0 && a.side === act.targetSide;
    c.font = `bold ${12 * s}px sans-serif`;   // measure with the EXACT font drawUnitBar draws with
    const nameW = c.measureText(String(u.name || '')).width;
    const noName = a.x * s - nameW / 2 < __nameEnd[a.side] - 2 * s;   // any kiss = skip
    __nameEnd[a.side] = Math.max(__nameEnd[a.side], a.x * s + nameW / 2);
    const bw2 = Math.max(70, Math.min(120, (a.w || 90) * 0.9));
    let yOff2 = fxCount ? 26 : 0;
    for (let k = 0; k < 4; k++) {
      const clash = __placed.some((q) => Math.abs(q.cx - a.x) < (q.bw + bw2) / 2 + 4 && Math.abs(q.y - ((a.feetY - (a.h || 120)) - yOff2)) < 24);
      if (!clash) break;
      yOff2 += 24;
    }
    __placed.push({ cx: a.x, bw: bw2, y: (a.feetY - (a.h || 120)) - yOff2 });
    hud.drawUnitBar(c, a, { name: u.name, hp, maxHp, isBoss: u.isBoss, friendly: a.side === 'player', yOff: yOff2,
      justLost: isT ? realDmg : 0, hitFlash: !!isAoEV, noName }, s);
  }
  // unit status visuals over the sprites: shield bubble (absorb) + floating status badges.
  // Data comes from the RAW rosters (payload strips statusEffects); anchors map side+index →
  // the exact sprite position (owner 2026-11-06: "some summon skills add a shield — make a
  // shield bubble for it; read the skill trees for abilities like that").
  for (const a of anchors) {
    if (a.side !== 'player' && a.side !== 'enemy') continue;
    const u = a.side === 'enemy' ? enemies[a.index] : players[a.index];
    if (!u || u.isDead || u.justDied) continue;
    const hp = Number(u.currentHP ?? (u.stats && u.stats.hp) ?? 0); if (hp <= 0) continue;
    const fx = Array.isArray(u.statusEffects) ? u.statusEffects.filter((e) => e && e.icon) : [];
    if (!fx.length) continue;
    auras.drawAuras(c, a, u.statusEffects, s, 'front');
    hud.drawStatusBadges(c, a, fx, s);
  }
  // rank chip
  const pl = payload.players || [];
  const rank = String(options.rank || (pl[0] && pl[0].adventurerRank) || 'F').toUpperCase();
  hud.drawRankBanner(c, options.floor > 0 ? 'FLOOR ' + options.floor : rank + ' RANK', s);
  // compact player plate (the unit whose turn it is, else the first player)
  const hi = act && act.attackerSide === 'player' ? Math.max(0, Number(act.attackerIndex) || 0) : 0;
  const p = pl[hi] || pl[0];
  if (p) {
    const cut = (layers.cuts || []).find((x) => x.side === 'player' && x.index === hi);
    hud.drawPlayerHud(c, {
      name: p.name, hp: p.currentHP ?? p.hp, maxHp: p.maxHp, energy: p.energy, maxEnergy: p.maxEnergy, level: p.level,
      portrait: await hud.portraitFromCut(cut),
    }, s);
  }
  if (options._sceneOut) { Object.assign(options._sceneOut, { canvas: cv, anchors, s, hi, layers, players, enemies }); }
  // summon deck tray - ONLY for players who own cards
  if (options._skipTray) { const buf0 = cv.toBuffer('image/jpeg', { quality: 0.8 }); return { success: true, buffer: buf0, mimeType: 'image/jpeg' }; }
  try {
    const src = players[hi] || players[0];
    if (src && src.jid) {
      const sc = require('../summonCards');
      const entries = sc.handEntries(src.jid, options.combatState || {}, src);
      const pids = hud.passiveIdsFor(src);
      if (entries.length || pids.length) await hud.drawDeckTray(c, entries, s, 330, hud.DH - 96, hud.DW - 18, pids, options.passiveFx);
    }
  } catch (e) { /* tray is optional */ }
  const buffer = cv.toBuffer('image/jpeg', { quality: 0.9, chromaSubsampling: false });   // 2026-12-12: 4:4:4 stops colour bleeding on pixel-art edges (+~20KB)
  console.log(`[CombatHud] node card ${buffer.length}B in ${Date.now() - t0}ms`);
  return { success: true, buffer, mimeType: 'image/jpeg' };
}
/** ⚔️ PvP duel card (owner 2026-11-07): no rank banner; P1's hub bottom-left, P2's hub TOP-RIGHT, mirrored (portrait on the right,
 * bars grow right-to-left). players = [p1, p2] in fixed slot order. Same fallback contract as renderNodeCard. */
async function renderNodePvpCard(players, enemies, options, api) {
  const t0 = Date.now();
  if (!Array.isArray(players) || players.length < 2) return null;
  const payload = api.buildPayload(players, [], options);
  await hud.preload();
  const layers = await api.generateCombatLayers(players, [], { ...options, hud: 'none-clean' });
  if (!layers || !layers.bg || !layers.sprites) return null;
  const W = layers.w || 1024, H = layers.h || 687, s = W / hud.DW;
  const cv = createCanvas(W, H), c = cv.getContext('2d');
  c.drawImage(await loadImage(layers.bg), 0, 0, W, H);
  try { await require('./groundShadow').paintShadows(c, layers, s); } catch (e) { /* cosmetic */ }
  const anchors = Array.isArray(layers.anchors) ? layers.anchors : [];
  const act = options.action || null, turn = act ? Math.max(0, Number(act.attackerIndex) || 0) : -1;
  const aOf = (i) => anchors.find((x) => x.side === 'player' && x.index === i);
  if (turn >= 0 && aOf(turn)) { const a = aOf(turn); c.save(); c.translate(a.x * s, a.feetY * s); c.scale(1, 0.28); const g = c.createRadialGradient(0, 0, 4, 0, 0, 62 * s); g.addColorStop(0, 'rgba(255,214,102,0.85)'); g.addColorStop(1, 'rgba(255,214,102,0)'); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 62 * s, 0, Math.PI * 2); c.fill(); c.restore(); }
  for (const a of anchors) { const fx = unitFx(a.side, a.index, players, []); if (fx) auras.drawAuras(c, a, fx, s, 'ground'); }
  try { await require('../../registry').use('arcanecore').paintCores(c, anchors, players, s, { act, W, H }); } catch (e) { /* cosmetic */ }
  c.drawImage(await loadImage(layers.sprites), 0, 0, W, H);
  try { await require('./hitFx').drawHitReaction(c, layers, anchors, act && act.targetSide ? { ...act, targetSide: 'player' } : null, s); } catch (e) { /* cosmetic */ }
  for (const a of anchors) {
    if (a.side !== 'player') continue;
    const u = players[a.index]; if (!u || u.isDead) continue;
    const fx = Array.isArray(u.statusEffects) ? u.statusEffects.filter((e) => e && e.icon) : [];
    if (!fx.length) continue;
    auras.drawAuras(c, a, u.statusEffects, s, 'front');
    hud.drawStatusBadges(c, a, fx, s);
  }
  const pl = payload.players || [];
  // 🎬 round 10: status badges + hubs + trays = the FRONT CHROME. Painted through one
  // async painter so the still board AND the turn animation's chrome plate are pixel-identical.
  const paintFrontLayer = async (g) => {
    for (const a of anchors) {
      if (a.side !== 'player') continue;
      const u = players[a.index]; if (!u || u.isDead) continue;
      const fx = Array.isArray(u.statusEffects) ? u.statusEffects.filter((e) => e && e.icon) : [];
      if (!fx.length) continue;
      auras.drawAuras(g, a, u.statusEffects, s, 'front');
      hud.drawStatusBadges(g, a, fx, s);
    }
    for (let i = 0; i < 2; i++) {
      const p = pl[i]; if (!p) continue;
      const cut = (layers.cuts || []).find((x) => x.side === 'player' && x.index === i), flip = i === 1, col = i === 0 ? '#d8b04a' : '#8f5bd6';
      if (i === turn) { // active duelist: warm glow behind their hub
        const gx = flip ? W - 18 * s - 165 * s : 18 * s + 165 * s, gy = (flip ? 12 : hud.DH - 104) * s + 49 * s;
        const rg = g.createRadialGradient(gx, gy, 10 * s, gx, gy, 230 * s); rg.addColorStop(0, 'rgba(255,214,102,0.30)'); rg.addColorStop(1, 'rgba(255,214,102,0)'); g.fillStyle = rg; g.fillRect(gx - 240 * s, gy - 120 * s, 480 * s, 240 * s);
      }
      hud.drawPlayerHud(g, { name: p.name, hp: p.currentHP ?? p.hp, maxHp: p.maxHp, energy: p.energy, maxEnergy: p.maxEnergy, level: p.level, portrait: await hud.portraitFromCut(cut), color: col },
        s, 18, flip ? 12 : hud.DH - 104, { flip, seed: 11 + i * 5 });
    }
    // 🃏 summon deck trays: every duelist who owns cards gets one (P1 bottom strip beside the hub, P2 top strip left of the mirrored hub)
    if (options._skipTray !== true) try {
      const sc = require('../summonCards');
      for (let i = 0; i < 2; i++) {
        const src = players[i]; if (!src || !src.jid) continue;
        // duelists keep energy flat (src.energy) — handEntries reads player.stats.energy, so shim it
        // or every card badges as affordable regardless of the duelist's real energy.
        const entries = sc.handEntries(src.jid, options.combatState || {}, { stats: { energy: src.energy, maxEnergy: src.maxEnergy } });
        if (!entries.length) continue;
        if (i === 0) await hud.drawDeckTray(g, entries, s, 330, hud.DH - 96, hud.DW - 18);
        else await hud.drawDeckTray(g, entries, s, 18, 8, hud.DW - 340);
      }
    } catch (e) { /* tray is optional */ }
  };
  await paintFrontLayer(c);
  if (options._sceneOut) { Object.assign(options._sceneOut, { canvas: cv, anchors, s, hi: turn, layers, players, enemies: [] }); }
  if (options._skipTray) return { success: true, buffer: cv.toBuffer('image/jpeg', { quality: 0.8 }), mimeType: 'image/jpeg' };
  const buffer = cv.toBuffer('image/jpeg', { quality: 0.9, chromaSubsampling: false });   // 2026-12-12: 4:4:4 stops colour bleeding on pixel-art edges (+~20KB)
  console.log(`[CombatHud] node PvP card ${buffer.length}B in ${Date.now() - t0}ms`);
  // ⚔️ round 10 (owner: "the cards aren't animated"): an actionable turn plays a short
  // Node-composed clip that settles on THIS exact board. Static jpeg stays the fallback.
  if (act && act.targetSide && (Number(act.damage) > 0 || act.missed) &&
      String(process.env.PVP_TURN_ANIM || '') !== '0' && !options._skipTray) {
    try {
      const chrome = createCanvas(W, H);
      await paintFrontLayer(chrome.getContext('2d'));
      const mp4 = await Promise.race([
        require('./turnVfx').animatePvpTurn({ cv, layers, act, players, s, W, H, chrome }),
        new Promise((r) => setTimeout(() => r(null), 9500)),
      ]);
      if (mp4 && mp4.length > 5000) {
        console.log(`[CombatHud] node PvP turn video ${mp4.length}B total ${Date.now() - t0}ms`);
        return { success: true, buffer: mp4, mimeType: 'video/mp4' };
      }
    } catch (e) { console.warn('[CombatHud] turn anim skipped:', e && e.message); }
  }
  return { success: true, buffer, mimeType: 'image/jpeg' };
}
module.exports = { renderNodeCard, renderNodePvpCard, paintChrome };

