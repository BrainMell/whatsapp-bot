'use strict';
// 🔮 AWAKENING — the RPG's own front door (separate from the economy `.register`).
//   .j awaken            first time: reveal your Core, receive the soul-shape passive, be offered starter summons
//   .j awaken <n|name>   choose your ONE starter summon from the offer
// After awakening, passives keep unlocking as the Core evolves (level + sigils bound + sigils mastered), and each
// major evolution grants a summon pick. All state lives in user.core (already persisted) - no new storage.
const { rngFrom } = require('./rng');
const { PASSIVE_CATALOG } = require('../passiveCards/catalog');
const { CARD_CATALOG } = require('../summonCards/catalog');

// Starter passive = the SHAPE of the soul. Modest commons: a first taste of the Core's nature, not a power spike.
const SOUL_PASSIVE = {
  sphere: 'iron_will', pyramid: 'hunters_mark', octahedron: 'thorn_mantle', icosahedron: 'focus_loop',
  crystal: 'second_wind', twinned: 'focus_loop', shards: 'grave_robber',
};
// Later passives follow the Core's strongest discipline. Index = evolution stage - 1 (Awakened..Transcendent).
// If one is already owned, the secondary discipline's track fills in, then any unowned card of that rarity.
const TRACK = {
  ELEMENTAL: ['focus_loop', 'static_charge', 'lucky_charm', 'emergency_draught'],
  DESTRUCTION: ['hunters_mark', 'predators_instinct', 'blood_debt', 'berserkers_oath'],
  MARTIAL: ['second_wind', 'vampiric_charm', 'combo_master', 'berserkers_oath'],
  DEFENSE: ['iron_will', 'frost_barrier', 'last_stand', 'phoenix_feather'],
  SUPPORT: ['grave_robber', 'battle_hymn', 'emergency_draught', 'phoenix_feather'],
  SHADOW: ['grave_robber', 'vampiric_charm', 'blood_debt', 'combo_master'],
  ARCANE: ['focus_loop', 'overcharge', 'mirror_guard', 'lucky_charm'],
  TRANSFORM: ['second_wind', 'mirror_guard', 'combo_master', 'phoenix_feather'],
};
const STAGE_RARITY = ['COMMON', 'RARE', 'EPIC', 'LEGENDARY'];
// Evolution stages that also grant a summon pick (3 options from the tier shown).
const SUMMON_PICK_STAGES = { 2: ['UNCOMMON'], 4: ['RARE'] };

const classSys = () => require('../characters/classSystem');
const starterClasses = () => Object.values(classSys().STARTER_CLASSES);
const classLine = (c, i) => `${i + 1}. ${c.icon} *${c.name}* [${String(c.role).replace('_', ' ')}] — HP ${c.stats.hp} · ATK ${c.stats.atk} · MAG ${c.stats.mag} · SPD ${c.stats.spd}\n   ${String(c.desc).replace(/\s+/g, ' ').trim()}`;
// only a fresh character may choose: starter-tier class, nothing learned, level 1. Mid-game players keep what they have.
const canChooseClass = (u) => { try { const c = classSys().getClassById(u.class); return !!c && c.tier === 'STARTER' && !Object.keys(u.skills || {}).length && (Number(u.level) || 1) <= 1; } catch (e) { return false; } };
const state = (user) => user.core || {};
const ownedPassive = (u, id) => Array.isArray(u.passiveCards) && u.passiveCards.some((e) => e && e.cardId === id);
const ownedSummon = (u, id) => Array.isArray(u.summonCards) && u.summonCards.some((e) => e && String(e.cardId).toLowerCase() === id);

function offerSummons(seed, rarities, taken, n) {
  const pool = Object.values(CARD_CATALOG).filter((c) => rarities.includes(c.rarity) && !taken(c.id)).map((c) => c.id).sort();
  const r = rngFrom(seed, 'summons:' + rarities.join('+') + ':' + pool.length);
  const out = [];
  while (pool.length && out.length < n) out.push(pool.splice(Math.floor(r.next() * pool.length), 1)[0]);
  return out;
}
const summonLine = (id, i) => { const c = CARD_CATALOG[id]; return `${i + 1}. ${c.icon} *${c.name}* [${c.rarity} · ${c.element}] — ${c.description || c.type}`; };

// pick the passive for a track slot, skipping owned cards (secondary track, then same-rarity fallback)
function nextPassive(user, core, stageIdx) {
  const tries = [TRACK[core.affinity.primary], TRACK[core.affinity.secondary]];
  for (const t of tries) { const id = t && t[stageIdx]; if (id && PASSIVE_CATALOG[id] && !ownedPassive(user, id)) return id; }
  const want = STAGE_RARITY[stageIdx];
  const any = Object.values(PASSIVE_CATALOG).filter((c) => c.rarity === want && !ownedPassive(user, c.id)).map((c) => c.id).sort();
  if (any.length) return any[rngFrom(core.seed, 'pfill' + stageIdx).int(0, any.length - 1)];
  return null;
}

function grantPassive(deps, jid, id) {
  const r = deps.passiveCards.grant(jid, id, 'core');
  if (!r.success) return null;
  const eq = deps.passiveCards.equip(jid, id, { inCombat: false });
  return { card: PASSIVE_CATALOG[id], equipped: !!eq.success };
}

/** newly earned stage rewards for an awakened player. Returns messages-worth of events; never throws. */
function checkUnlocks(deps, jid) {
  const out = [];
  try {
    const user = deps.economy.getUser(jid); if (!user || !user.core || !user.core.awakened) return out;
    const st = state(user), snap = deps.arcane.snapshot(user), claimed = Array.isArray(st.stagesClaimed) ? st.stagesClaimed : (st.stagesClaimed = []);
    for (let s = 1; s <= snap.stage.id; s++) {
      if (claimed.includes(s)) continue;
      claimed.push(s);
      const pid = nextPassive(user, snap.core, s - 1);
      if (pid) { const g = grantPassive(deps, jid, pid); if (g) out.push({ type: 'passive', stage: s, ...g }); }
      if (SUMMON_PICK_STAGES[s]) { st.summonPicks = (st.summonPicks || 0) + 1; st.pickTier = SUMMON_PICK_STAGES[s]; out.push({ type: 'summonPick', stage: s }); }
    }
    // 🌟 trait achievements: rare cosmetic Core traits earned through play (never rolled)
    const evo = require('./evolution'), by = snap.summary.byDiscipline || {};
    const mDisc = {}; for (const sg of snap.sigils) if (sg.mastered) mDisc[sg.discipline] = (mDisc[sg.discipline] || 0) + 1;
    const rules = [
      ['starforged', snap.stage.id >= 4],
      ['prismatic', Object.keys(by).length >= 8 && Object.values(by).every((n) => n >= 1)],
      ['eclipse', (mDisc.SHADOW || 0) >= 3],
      ['ancient', st.awakenedAt && Date.now() - st.awakenedAt > 60 * 86400000],
    ];
    for (const [trait, ok] of rules) if (ok && evo.grantTrait(st, trait)) out.push({ type: 'trait', trait, label: evo.TRAITS[trait].label, desc: evo.TRAITS[trait].desc });
    if (out.length) deps.economy.scheduleSave(jid);
  } catch (e) { console.warn('[Awakening] unlock check failed:', e && e.message ? e.message : e); }
  return out;
}

function unlockText(events, prefix) {
  const lines = [];
  for (const e of events) {
    if (e.type === 'passive') lines.push(`🃏 *Passive unlocked:* ${e.card.icon} *${e.card.name}* [${e.card.rarity}] — ${e.card.desc}${e.equipped ? '' : `\n   _(slots full — ${prefix}passive equip ${e.card.id})_`}`);
    else if (e.type === 'trait') lines.push(`🌟 *Your Core gained a trait:* ${e.label} — ${e.desc}`);
    else if (e.type === 'summonPick') lines.push(`🐾 *Your Core has grown. You may call a new summon!* Use *${prefix}awaken* to choose.`);
  }
  return lines.join('\n');
}

/** .j awaken [pick] */
async function awaken(deps, sock, chatId, jid, marker, prefix, arg, quoted) {
  const send = (text) => sock.sendMessage(chatId, { text: marker + text }, quoted ? { quoted } : undefined);
  const user = deps.economy.getUser(jid);
  if (!user) return send(`❌ Create your account first with *${prefix}register <nickname>*, then come back to awaken.`);
  deps.arcane.ensureCore(user);   // creates user.core (with seed) first so every later write lands on the persisted object
  const st = state(user), pick = String(arg || '').trim();

  // ── pending summon choice (starter or evolution reward) ──
  const pending = st.offer && st.offer.ids && st.offer.ids.length ? st.offer : null;
  if (st.awakened && !pending && (st.summonPicks || 0) > 0) {
    const ids = offerSummons(st.seed + '#' + st.summonPicks + ':' + (st.summonsClaimed || 0), st.pickTier || ['UNCOMMON'], (id) => ownedSummon(user, id), 3);
    if (ids.length) { st.offer = { ids, kind: 'stage' }; deps.economy.scheduleSave(jid); } else { st.summonPicks = 0; deps.economy.scheduleSave(jid); }
  }
  const offer = st.offer && st.offer.ids && st.offer.ids.length ? st.offer : null;

  if (offer && offer.kind === 'class' && pick) {
    const list = starterClasses(), n = /^\d+$/.test(pick) ? Number(pick) : 0;
    const c = n ? list[n - 1] : list.find((x) => x.id.toLowerCase() === pick.toLowerCase() || x.name.toLowerCase() === pick.toLowerCase());
    if (!c) return send(`❌ Choose a class by number or name:\n\n${list.map(classLine).join('\n\n')}`);
    user.class = c.id; user.adventurerRank = user.adventurerRank || 'F';
    const ids = offerSummons(st.seed + '#starter', ['COMMON'], (id) => ownedSummon(user, id), 4);
    st.offer = ids.length ? { ids, kind: 'starter' } : null; deps.economy.scheduleSave(jid);
    return send(`${c.icon} You take up the path of the *${c.name}*.${ids.length ? `\n\n🐾 *A summon answers the call. Choose one to bind to you:*\n${ids.map(summonLine).join('\n')}\n\n_Reply with ${prefix}awaken <number or name>._` : ''}`);
  }
  if (offer && offer.kind === 'class') return send(`⚔️ *Choose your starter class:*\n\n${starterClasses().map(classLine).join('\n\n')}\n\n_Reply with ${prefix}awaken <number or name>._`);
  if (offer && pick) {
    const n = /^\d+$/.test(pick) ? Number(pick) : 0;
    const id = n ? offer.ids[n - 1] : offer.ids.find((x) => x === pick.toLowerCase() || CARD_CATALOG[x].name.toLowerCase() === pick.toLowerCase());
    if (!id) return send(`❌ Pick one of the offered summons: ${offer.ids.map((x, i) => `${i + 1}`).join(', ')}.\n\n${offer.ids.map(summonLine).join('\n')}`);
    const g = deps.summonCards.grantCard(jid, id, 'core', 'core');
    if (!g.success) return send('❌ ' + g.message);
    st.offer = null; st.summonsClaimed = (st.summonsClaimed || 0) + 1;
    if (offer.kind === 'stage') st.summonPicks = Math.max(0, (st.summonPicks || 1) - 1);
    deps.economy.scheduleSave(jid);
    return send(`🐾 *${g.card.icon} ${g.card.name}* answers your Core's call.\n_Use it in battle with ${prefix}combat summon ${g.card.id}._${st.summonPicks > 0 ? `\n\nYou can call another: *${prefix}awaken*` : ''}`);
  }
  if (offer) return send(`🐾 *Choose your ${offer.kind === 'starter' ? 'starter ' : ''}summon:*\n\n${offer.ids.map(summonLine).join('\n')}\n\n_Reply with ${prefix}awaken <number or name>._`);
  if (st.awakened) return send(`🔮 You are already awakened. *${prefix}core* shows your Core and *${prefix}passive* your passives. New summons and passives arrive as your Core evolves.`);

  // ── first awakening ──
  st.awakened = true; st.awakenedAt = Date.now(); st.stagesClaimed = []; st.summonsClaimed = 0;
  const snap = deps.arcane.snapshot(user);
  const pid = SOUL_PASSIVE[snap.core.geometry] || 'iron_will';
  const gp = ownedPassive(user, pid) ? null : grantPassive(deps, jid, pid);
  st.starterPassive = pid;
  const ids = offerSummons(st.seed + '#starter', ['COMMON'], (id) => ownedSummon(user, id), 4);
  const chooseClass = canChooseClass(user);
  st.offer = chooseClass ? { ids: starterClasses().map((c) => c.id), kind: 'class' } : (ids.length ? { ids, kind: 'starter' } : null);
  deps.economy.scheduleSave(jid);
  const block = chooseClass
    ? ['⚔️ *Choose your starter class:*', '', starterClasses().map(classLine).join('\n\n'), '', `_Reply with ${prefix}awaken <number or name>._`]
    : (ids.length ? ['🐾 *A summon answers the call. Choose one to bind to you:*', ...ids.map(summonLine), '', `_Reply with ${prefix}awaken <number or name>._`] : []);
  try { await deps.arcane.revealWithText(sock, chatId, jid, marker, prefix, quoted, snap, gp, block); } catch (e) { console.warn('[Awakening] reveal failed:', e && e.message ? e.message : e); }
  // catch up any stage rewards an existing player has already earned
  const ev = checkUnlocks(deps, jid);
  if (ev.length) await send(unlockText(ev, prefix));
}

module.exports = { canChooseClass, awaken, checkUnlocks, unlockText, SOUL_PASSIVE, TRACK, offerSummons, summonLine };
