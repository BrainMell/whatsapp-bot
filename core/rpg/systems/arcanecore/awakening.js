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
// 2026-12-12 fix: a brand-new account has NO class yet (economy.initializeClass runs lazily), and the old check read that as
// "cannot choose" -> class step skipped and the player ended up classless. No/invalid class now counts as "still choosing".
const canChooseClass = (u) => { try { const c = u.class ? classSys().getClassById(u.class) : null; if (c && c.tier !== 'STARTER') return false; return !Object.keys(u.skills || {}).length && (Number(u.level) || 1) <= 1; } catch (e) { return false; } };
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
    const user = deps.economy.getUser(jid); if (!user) return out;
    // anyone who HAS a class holds its starter skill - awakened or not (registration, class reset, admin, trial all hand out classes without awakening).
    // Never while the class step is still open, so a brand-new player keeps the class choice.
    const _core = user.core || {};
    // The grant is silent until the player has awakened: the Core/RPG messages belong to the RPG, and a player who only
    // registered must never get a "Your Core resonates" popup out of nowhere (2026-12-15 owner report).
    if (user.class && !(_core.classPending || (_core.offer && _core.offer.kind === 'class')) && ensureStarterSkill(user)) {
      if (_core.awakened) out.push({ type: 'starterSkill' });
      deps.economy.scheduleSave(jid);
    }
    if (!user.core || !user.core.awakened) return out;
    const st = state(user), snap = deps.arcane.snapshot(user), claimed = Array.isArray(st.stagesClaimed) ? st.stagesClaimed : (st.stagesClaimed = []);
    for (let s = 1; s <= snap.stage.id; s++) {
      if (claimed.includes(s)) continue;
      claimed.push(s);
      const pid = nextPassive(user, snap.core, s - 1);
      if (pid) { const g = grantPassive(deps, jid, pid); if (g) out.push({ type: 'passive', stage: s, ...g }); }
      if (SUMMON_PICK_STAGES[s]) { st.summonPicks = (st.summonPicks || 0) + 1; st.pickTier = SUMMON_PICK_STAGES[s]; out.push({ type: 'summonPick', stage: s }); }
    }
    if (out.length) deps.economy.scheduleSave(jid);
  } catch (e) { console.warn('[Awakening] unlock check failed:', e && e.message ? e.message : e); }
  return out;
}

function unlockText(events, prefix) {
  prefix = sp(prefix);
  const lines = [];
  for (const e of events) {
    if (e.type === 'passive') lines.push(`🃏 *Passive unlocked:* ${e.card.icon} *${e.card.name}* [${e.card.rarity}] — ${e.card.desc}${e.equipped ? '' : `\n   _(slots full — ${prefix}passive equip ${e.card.id})_`}`);
    else if (e.type === 'starterSkill') lines.push('⚔️ *Your class starter skill is now unlocked.* See it with *' + prefix + 'abilities*.');
    else if (e.type === 'summonPick') lines.push(`🐾 *Your Core has grown. You may call a new summon!* Use *${prefix}awaken* to choose.`);
  }
  return lines.join('\n');
}


async function offerImage(deps, sock, chatId, marker, quoted, ids, caption) {
  try {
    setImmediate(() => { for (const id of ids) { try { Promise.resolve(deps.summonCards.renderSingleCardVideo(CARD_CATALOG[id], {})).catch(() => {}); } catch (e) {} } });
    const entries = ids.map((id) => ({ card: CARD_CATALOG[id], ready: true, turnsLeft: 0, affordable: true }));
    const png = await require('../summonCards/cardRenderer').renderHandPng(entries, { title: 'CHOOSE YOUR SUMMON', scale: 0.78 });
    if (png) { await sock.sendMessage(chatId, { image: png, mimetype: 'image/png', caption: marker + caption }, quoted ? { quoted } : undefined); return true; }
  } catch (e) { console.warn('[Awakening] offer image failed:', e && e.message ? e.message : e); }
  return false;
}

async function chosenCardMedia(deps, sock, chatId, marker, quoted, card, caption) {
  try {
    const vid = await deps.summonCards.renderSingleCardVideo(card, {});
    if (vid) { await sock.sendMessage(chatId, { video: vid, gifPlayback: true, mimetype: 'video/mp4', caption: marker + caption }, quoted ? { quoted } : undefined); return true; }
    const png = await deps.summonCards.renderSingleCardImage(card, {});
    if (png) { await sock.sendMessage(chatId, { image: png, mimetype: 'image/png', caption: marker + caption }, quoted ? { quoted } : undefined); return true; }
  } catch (e) { console.warn('[Awakening] card media failed:', e && e.message ? e.message : e); }
  return false;
}

function grantStarterSkill(user) {
  try {
    const st = require('../characters/skillTree');
    const tree = (st.SKILL_TREES || st)[String(user.class || '').toUpperCase()];
    if (!tree || !tree.trees) return null;
    user.skills = user.skills || {};
    for (const t of Object.values(tree.trees)) {
      for (const [id, sk] of Object.entries(t.skills || {})) {
        if (!sk.requires && Number(sk.tier || 1) === 1) { if (!user.skills[id]) user.skills[id] = 1; return { id, name: sk.name, icon: sk.icon }; }
      }
    }
  } catch (e) { console.warn('[Awakening] starter skill failed:', e && e.message ? e.message : e); }
  return null;
}

// Anyone who HAS a class must hold that class line's starter skill (the tier-1 opener of the STARTER class they grew from), whether they
// picked the class here, were given one at registration, or evolved long ago. Idempotent: never changes an owned skill's level.
function ensureStarterSkill(user) {
  try {
    if (!user || !user.class) return null;
    const cs = require('../characters/classSystem'), st = require('../characters/skillTree');
    const lineage = cs.getLineage(user.class) || [user.class];
    let starterId = null;
    for (const cid of lineage) { const c = cs.getClassById(cid); if (c && c.tier === 'STARTER') { starterId = c.id; break; } }
    const tree = (st.SKILL_TREES || st)[String(starterId || user.class).toUpperCase()];
    if (!tree || !tree.trees) return null;
    for (const t of Object.values(tree.trees)) {
      for (const [id, sk] of Object.entries(t.skills || {})) {
        if (sk.requires || Number(sk.tier || 1) !== 1) continue;
        user.skills = user.skills || {};
        if (user.skills[id]) return null;                       // already owned (any level): nothing to do
        user.skills[id] = 1;
        return { id, name: sk.name, icon: sk.icon };
      }
    }
  } catch (e) { /* best effort */ }
  return null;
}

const sp = (p) => String(p || '').trim() + ' ';
const nameLine = (id, i) => { const c = CARD_CATALOG[id]; return `${i + 1}. ${c.icon} *${c.name}*`; };
const nextSteps = (prefix, c, sk) => { prefix = sp(prefix); return `${c ? `${c.icon} *Class:* ${c.name} — see it with *${prefix}profile*\n` : ''}${sk ? `⚔️ *Starter skill unlocked:* ${sk.icon || '✨'} ${sk.name} — view with *${prefix}skills*\n` : ''}\n🏰 *Ready for your first dungeon?*\n• Solo F-rank run: *${prefix}solo f*\n• With friends: *${prefix}quest f*\nEach turn pick an action with *${prefix}combat skill 1* (or *defend*, *item*, *summon <id>*). Your Core hovers at your side and lights a Sigil whenever you use a skill.`; };

/** .j awaken [pick] */
// 🗡️ Step 3 of awakening: the class choice as an image card (4 themed panels + the class the player's Core resonates with)
async function sendClassCard(deps, sock, chatId, marker, quoted, user, prefix) {
  prefix = sp(prefix);
  const list = starterClasses();
  let rec = null, caption = '';
  try {
    const cc = require('./classCard');
    const snap = deps.arcane.snapshot(user);
    rec = cc.recommend(snap.core);
    const best = list.find((c) => c.id === rec.id);
    caption = `⚔️ *Choose your class*\n${list.map((c, i) => `${i + 1}. ${c.icon} *${c.name}*${best && c.id === best.id ? ' ⭐' : ''}`).join('\n')}\n\n⭐ *Your Core's pick: ${best ? best.name : '?'}* — its ${rec.top.map((d) => d[0] + d.slice(1).toLowerCase()).join(' and ')} magic suits how your Core is attuned. You are free to choose any path.\n\n_Reply with ${prefix}awaken <number or name>._`;
    const png = await require('../../../utils/renderQueue').run('classCard', async () => {
      let sprite = null;
      try { sprite = require('./renderer').renderCoreSprite(snap.core, snap.sigils, snap.stage, { size: 220, traits: snap.state.traits }); } catch (e) { sprite = null; }
      return cc.renderClassCard({ core: snap.core, classes: list, rec, corePng: sprite });
    });
    await sock.sendMessage(chatId, { image: png, caption: marker + caption }, quoted ? { quoted } : undefined);
    return true;
  } catch (e) {
    console.warn('[Awakening] class card failed, text fallback:', e && e.message ? e.message : e);
    const txt = caption || `⚔️ *Choose your starter class:*\n\n${list.map(classLine).join('\n\n')}\n\n_Reply with ${prefix}awaken <number or name>._`;
    await sock.sendMessage(chatId, { text: marker + `${txt}\n\n${list.map(classLine).join('\n\n')}` }, quoted ? { quoted } : undefined);
    return false;
  }
}

async function awaken(deps, sock, chatId, jid, marker, prefix, arg, quoted) {
  prefix = sp(prefix);
  const send = (text) => sock.sendMessage(chatId, { text: marker + text }, quoted ? { quoted } : undefined);
  const user = deps.economy.getUser(jid);
  if (!user) return send(`❌ Create your account first with *${prefix}register <nickname>*, then come back to awaken.`);
  deps.arcane.ensureCore(user);   // creates user.core (with seed) first so every later write lands on the persisted object
  const st = state(user), pick = String(arg || '').trim();
  // has a class -> has its starter skill. Only AFTER the first awakening: a brand-new player must still reach the class step (a skill now would end it)
  if (st.awakened && user.class && !st.classPending && !(st.offer && st.offer.kind === 'class')) { if (ensureStarterSkill(user)) deps.economy.scheduleSave(jid); }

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
    const sk = grantStarterSkill(user);
    st.classPending = false;
    if ((st.summonsClaimed || 0) === 0) {              // legacy flow (class was asked first): the summon is still owed
      const ids = offerSummons(st.seed + '#starter', ['COMMON'], (id) => ownedSummon(user, id), 4);
      st.offer = ids.length ? { ids, kind: 'starter' } : null; deps.economy.scheduleSave(jid);
      const head = `${c.icon} You take up the path of the *${c.name}*.${sk ? `\n⚔️ *Starter skill unlocked:* ${sk.icon || '✨'} ${sk.name}` : ''}`;
      if (!ids.length) return send(`${head}\n\n${nextSteps(prefix, null, null)}`);
      await send(head);
      const cap = `🐾 *Choose your summon:*\n${ids.map(nameLine).join('\n')}\n\n_Reply with ${prefix}awaken <number or name>._`;
      if (await offerImage(deps, sock, chatId, marker, quoted, ids, cap)) return;
      return send(`${cap}\n\n${ids.map(summonLine).join('\n')}`);
    }
    st.offer = null; deps.economy.scheduleSave(jid);
    return send(`${c.icon} You take up the path of the *${c.name}*.\n\n${nextSteps(prefix, c, sk)}`);
  }
  if (offer && offer.kind === 'class') { await sendClassCard(deps, sock, chatId, marker, quoted, user, prefix); return; }
  if (offer && pick) {
    const n = /^\d+$/.test(pick) ? Number(pick) : 0;
    const id = n ? offer.ids[n - 1] : offer.ids.find((x) => x === pick.toLowerCase() || CARD_CATALOG[x].name.toLowerCase() === pick.toLowerCase());
    if (!id) return send(`❌ Pick one of the offered summons: ${offer.ids.map((x, i) => `${i + 1}`).join(', ')}.\n\n${offer.ids.map(summonLine).join('\n')}`);
    const g = deps.summonCards.grantCard(jid, id, 'core', 'core');
    if (!g.success) return send('❌ ' + g.message);
    st.offer = null; st.summonsClaimed = (st.summonsClaimed || 0) + 1;
    if (offer.kind === 'stage') st.summonPicks = Math.max(0, (st.summonPicks || 1) - 1);
    deps.economy.scheduleSave(jid);
    const cls = (() => { try { return classSys().getClassById(user.class); } catch (e) { return null; } })();
    const cap = `🐾 *${g.card.icon} ${g.card.name}* answers your Core's call.\n_Use it in battle with ${prefix}combat summon ${g.card.id}._${st.summonPicks > 0 ? `\n\nYou can call another: *${prefix}awaken*` : ''}`;
    const shown = await chosenCardMedia(deps, sock, chatId, marker, quoted, g.card, cap);
    if (!shown) await send(cap);
    if (offer.kind === 'starter') {
      console.log(`[Awakening] summon picked ${jid}: classPending=${st.classPending} canChooseClass=${canChooseClass(user)} class=${user.class || 'none'}`);
      if (st.classPending && canChooseClass(user)) {
        st.offer = { ids: starterClasses().map((c) => c.id), kind: 'class' }; deps.economy.scheduleSave(jid);
        await sendClassCard(deps, sock, chatId, marker, quoted, user, prefix);
        return;
      }
      return send(nextSteps(prefix, cls, null));
    }
    return;
  }
  if (offer) {
    const cap = `🐾 *Choose your ${offer.kind === 'starter' ? 'starter ' : ''}summon:*\n${offer.ids.map(nameLine).join('\n')}\n\n_Reply with ${prefix}awaken <number or name>._`;
    if (await offerImage(deps, sock, chatId, marker, quoted, offer.ids, cap)) return;
    return send(`${cap}\n\n${offer.ids.map(summonLine).join('\n')}`);
  }
  if (st.awakened) return send(`🔮 You are already awakened. *${prefix}core* shows your Core and *${prefix}passive* your passives. New summons and passives arrive as your Core evolves.`);

  // ── first awakening ──
  st.awakened = true; st.awakenedAt = Date.now(); st.stagesClaimed = []; st.summonsClaimed = 0;
  const snap = deps.arcane.snapshot(user);
  const pid = SOUL_PASSIVE[snap.core.geometry] || 'iron_will';
  const gp = ownedPassive(user, pid) ? null : grantPassive(deps, jid, pid);
  st.starterPassive = pid;
  const ids = offerSummons(st.seed + '#starter', ['COMMON'], (id) => ownedSummon(user, id), 4);
  st.classPending = canChooseClass(user);              // step 3 (class) is offered AFTER the summon is picked
  console.log(`[Awakening] first awakening ${jid}: class=${user.class || 'none'} level=${user.level ?? (user.progression && user.progression.level)} skills=${Object.keys(user.skills || {}).length} -> classPending=${st.classPending} (build: no-class-can-choose)`);
  st.offer = ids.length ? { ids, kind: 'starter' } : null;
  deps.economy.scheduleSave(jid);
  try { await deps.arcane.revealWithText(sock, chatId, jid, marker, prefix, quoted, snap, gp, []); } catch (e) { console.warn('[Awakening] reveal failed:', e && e.message ? e.message : e); }
  if (ids.length) {
    const cap = `🐾 *Choose your summon:*\n${ids.map(nameLine).join('\n')}\n\n_Reply with ${prefix}awaken <number or name>._`;
    if (!(await offerImage(deps, sock, chatId, marker, quoted, ids, cap))) await send(`${cap}\n\n${ids.map(summonLine).join('\n')}`);
  } else if (st.classPending) {
    st.offer = { ids: starterClasses().map((c) => c.id), kind: 'class' };
    await sendClassCard(deps, sock, chatId, marker, quoted, user, prefix);
  }
  // catch up any stage rewards an existing player has already earned
  const ev = checkUnlocks(deps, jid);
  if (ev.length) await send(unlockText(ev, prefix));
}

module.exports = { ensureStarterSkill, canChooseClass, awaken, checkUnlocks, unlockText, SOUL_PASSIVE, TRACK, offerSummons, summonLine };
