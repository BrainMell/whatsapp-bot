'use strict';
const crypto = require('crypto');
const registry = require('../../registry');
const generator = require('./generator');
const sigilLib = require('./sigils');
const evolution = require('./evolution');
const affinity = require('./affinity');

const CACHE_MAX = 48;
const cache = new Map();
const inflight = new Set();

const economyApi = () => registry.use('economy').economy;
const charactersApi = () => registry.use('characters');

function cap(s) {
  const t = String(s || '');
  return t.charAt(0) + t.slice(1).toLowerCase();
}

function ensureCore(user) {
  if (!user) return { state: null, created: false };
  if (user.core && typeof user.core === 'object' && user.core.seed) return { state: user.core, created: false };
  user.core = {
    v: 1,
    seed: crypto.randomBytes(8).toString('hex'),
    createdAt: Date.now(),
    traits: [],
    stageSeen: 0,
  };
  return { state: user.core, created: true };
}

function snapshot(user) {
  const { state } = ensureCore(user);
  const chars = charactersApi();
  const core = generator.generateCore(state.seed);
  const sigils = sigilLib.buildSigils(user, chars.skillTree, chars.classSystem);
  const summary = sigilLib.summarize(sigils);
  const level = Number(user.level) || 1;
  const stage = evolution.stageFor(level, summary);
  return { state, core, sigils, summary, level, stage, progress: evolution.progressToNext(level, summary) };
}

function signature(snap) {
  const sig = snap.sigils.map((s) => `${s.id}:${s.level}`).join(',');
  return `${snap.state.seed}|${snap.stage.id}|${(snap.state.traits || []).join('+')}|${sig}`;
}

function describe(snap, prefix) {
  const { core, summary, stage, progress, state } = snap;
  const w = core.affinity.weights;
  const lines = [];
  lines.push(`🔮 *${core.name}*`);
  const traitText = (state.traits || []).map((t) => (evolution.TRAITS[t] ? evolution.TRAITS[t].label : t)).join(', ');
  lines.push(`${core.rarityLabel} · ${stage.name}${traitText ? ' · ' + traitText : ''}`);
  lines.push(`Resonance: *${cap(core.affinity.primary)}* ${w[core.affinity.primary]} · *${cap(core.affinity.secondary)}* ${w[core.affinity.secondary]}`);
  lines.push(`Sigils: ${summary.count} bound · ${summary.mastered} mastered · ${core.rings.length + stage.extraRings} rings`);
  if (progress) {
    const bits = [];
    if (progress.level.have < progress.level.need) bits.push(`Lv ${progress.level.have}/${progress.level.need}`);
    if (progress.sigils.have < progress.sigils.need) bits.push(`${progress.sigils.have}/${progress.sigils.need} sigils`);
    if (progress.mastered.have < progress.mastered.need) bits.push(`${progress.mastered.have}/${progress.mastered.need} mastered`);
    lines.push(`Next: ${progress.next}${bits.length ? ' — ' + bits.join(' · ') : ''}`);
  } else {
    lines.push('Fully evolved.');
  }
  if (prefix) { const q = String(prefix).trim() + ' '; lines.push(`_${q}core · ${q}skills_`); }
  return lines.join('\n');
}

async function renderMedia(snap) {
  const key = signature(snap);
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const rq = require('../../../utils/renderQueue');
  const media = await rq.run('arcaneCore', async () => {
    const { renderCore } = require('./renderer');
    const { encodeGif } = require('../../../utils/gif89a');
    const out = renderCore(snap.core, snap.sigils, snap.stage, { traits: snap.state.traits, size: 360, frames: 20 });
    const gif = encodeGif({ width: out.size, height: out.size, frames: out.frames, delayMs: 100, loop: 0 });
    return { gif: gif || null, png: out.png, loopSec: Number(process.env.ARCANE_CORE_LOOP_SEC ?? 10) || 0 };   // 2026-12-12 owner: core clip plays ~10s (0 = old single 2s cycle)
  });
  cache.set(key, media);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return media;
}

async function renderFormationMedia(snap) {
  const rq = require('../../../utils/renderQueue');
  return rq.run('arcaneForm', async () => {
    const { renderFormation } = require('./renderer');
    const { encodeGif } = require('../../../utils/gif89a');
    const out = renderFormation(snap.core, snap.sigils, snap.stage, { traits: snap.state.traits, size: 320 });
    const delays = null;
    const gif = encodeGif({ width: out.size, height: out.size, frames: out.frames, delayMs: 85, loop: 0 });
    return { gif: gif || null, png: out.png };
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The coming-of-age speech, paced while the formation animation renders in parallel (so the render costs no extra wait).
const SPEECH = [
  '✨ *You have come of age.*',
  '🌌 Every soul in this realm is born with a *Core*, a vessel that gathers your power and gives it form.',
  '🔮 Yours is awakening now. Look closely, for no other soul has this shape.',
  '⚔️ From today you will hunt, delve, duel and rise. Every skill you learn is inscribed on its rings as a *Sigil*.',
];

async function sendMedia(sock, chatId, media, caption, quoted) {
  const opts = quoted ? { quoted } : undefined;
  if (media.gif) {
    try {
      const gif89a = require('../../../utils/gif89a');
      const { gifToMp4Even, gifToMp4Loop } = require('../../../utils/mediaConvert');
      const mp4 = media.loopSec > 0 ? await gifToMp4Loop(media.gif, media.loopSec) : await gifToMp4Even(media.gif);
      if (Buffer.isBuffer(mp4) && mp4.length > 500 && mp4.toString('latin1', 4, 8) === 'ftyp') {
        const payload = { video: mp4, mimetype: 'video/mp4', caption, gifPlayback: true };
        const thumb = gif89a.firstFrameJpeg(media.gif);
        if (Buffer.isBuffer(thumb) && thumb.length > 500) payload.jpegThumbnail = thumb;
        await sock.sendMessage(chatId, payload, opts);
        return true;
      }
    } catch (e) {
      console.warn('[ArcaneCore] animated send failed, using still:', e && e.message ? e.message : e);
    }
  }
  try {
    await sock.sendMessage(chatId, { image: media.png, caption }, opts);
    return true;
  } catch (e) {
    console.warn('[ArcaneCore] still send failed, using text:', e && e.message ? e.message : e);
  }
  try {
    await sock.sendMessage(chatId, { text: caption }, opts);
    return true;
  } catch (e) {
    return false;
  }
}

function persist(jid) {
  try { economyApi().scheduleSave(jid); } catch (e) { console.warn('[ArcaneCore] save failed:', e && e.message ? e.message : e); }
}

function revealOnRegistration(sock, chatId, jid, marker = '', prefix = '') {
  if (!jid || inflight.has(jid)) return;
  inflight.add(jid);
  (async () => {
    try {
      const user = economyApi().getUser(jid);
      if (!user) return;
      const { created } = ensureCore(user);
      if (!created) return;
      persist(jid);
      const snap = snapshot(user);
      const media = await renderMedia(snap);
      const intro = [
        '✨ *You have come of age.*',
        '',
        'Every soul in this realm is born with a Core, a vessel that gathers your power and gives it form. Today yours awakens.',
        '',
        describe(snap, prefix),
        '',
        '*This is how you will channel your power.* Each skill you learn is inscribed on its rings as a Sigil. The more you master, the brighter and more intricate it grows.',
        'In battle it will hover at your side and flare whenever you strike.',
      ].join('\n');
      await sendMedia(sock, chatId, media, marker + intro);
    } catch (e) {
      console.warn('[ArcaneCore] reveal skipped:', e && e.message ? e.message : e);
    } finally {
      inflight.delete(jid);
    }
  })();
}

async function viewCore(sock, chatId, jid, marker = '', prefix = '', quoted) {
  const user = economyApi().getUser(jid);
  if (!user) {
    await sock.sendMessage(chatId, { text: marker + '❌ Register first to receive your Core.' }, quoted ? { quoted } : undefined);
    return;
  }
  const { created } = ensureCore(user);
  const snap = snapshot(user);
  let extra = '';
  if (snap.stage.id > (snap.state.stageSeen || 0)) {
    extra = `\n\n🌟 *Your Core has evolved into the ${snap.stage.name} stage.*`;
    snap.state.stageSeen = snap.stage.id;
    persist(jid);
  } else if (created) {
    persist(jid);
  }
  try {
    const media = await renderMedia(snap);
    await sendMedia(sock, chatId, media, marker + describe(snap, prefix) + extra, quoted);
  } catch (e) {
    console.warn('[ArcaneCore] view render failed, text only:', e && e.message ? e.message : e);
    await sock.sendMessage(chatId, { text: marker + describe(snap, prefix) + extra }, quoted ? { quoted } : undefined);
  }
}


const BAR = (w) => { const n = Math.max(0, Math.min(8, Math.round((w - 0.6) / 1.0 * 8))); return '█'.repeat(n) + '░'.repeat(8 - n); };

function soulText(snap, user, prefix) {
  const classAff = require('./classAffinity');
  const { core, stage } = snap;
  const q = String(prefix || '').trim() + ' ';
  const w = core.affinity.weights;
  const lines = [`🔮 *${core.name}*`, `${core.rarityLabel} · ${stage.name}`, '', `🔷 *Shape:* ${cap(core.geometry)}  ·  💎 *Material:* ${cap(core.material)}  ·  ⚡ *Energy:* ${cap(core.energy)}`, '', '*Affinities*'];
  const ranked = Object.entries(w).sort((a, b) => b[1] - a[1]);
  for (const [d, v] of ranked) lines.push(`${BAR(v)} ${cap(d)} ${v}${v >= 1.4 ? ' ✦' : ''}`);
  const rank = classAff.rank(core);
  const fmt = (c) => `${c.icon} ${c.name} (${c.score})`;
  const attuned = rank.filter((c) => c.fit === 'attuned');
  const kin = rank.filter((c) => c.fit === 'kin');
  lines.push('', `*Attuned classes* (+${Math.round((classAff.ATTUNED_BONUS - 1) * 100)}% damage)`, attuned.length ? attuned.slice(0, 8).map(fmt).join('\n') : '_none_');
  if (kin.length) lines.push('', `*Kindred classes* (+${Math.round((classAff.KIN_BONUS - 1) * 100)}% damage)`, kin.slice(0, 6).map(fmt).join('\n'));
  const cur = user && user.class ? rank.find((c) => c.id === String(user.class).toUpperCase()) : null;
  lines.push('', cur ? `Your class *${cur.name}*: ${cur.fit === 'attuned' ? '✦ attuned' : cur.fit === 'kin' ? 'kindred' : 'no bonus'}` : 'Your class: starter (affinity bonuses apply to evolved and ascended classes)');
  lines.push('_It is only a bonus. You can follow any class you like._', `_${q}core · ${q}soul_`);
  return lines.join('\n');
}

async function viewSoul(sock, chatId, jid, marker = '', prefix = '', quoted) {
  const user = economyApi().getUser(jid);
  if (!user) { await sock.sendMessage(chatId, { text: marker + '❌ Register first to receive your Core.' }, quoted ? { quoted } : undefined); return; }
  ensureCore(user);
  const snap = snapshot(user);
  const text = marker + soulText(snap, user, prefix);
  try { const media = await renderMedia(snap); await sendMedia(sock, chatId, media, text, quoted); }
  catch (e) { await sock.sendMessage(chatId, { text }, quoted ? { quoted } : undefined); }
}

function classAffinityMult(jid, classId) {
  try {
    const user = economyApi().getUser(jid);
    if (!user || !user.core || !user.core.seed) return 1;
    return require('./classAffinity').multFor(generator.generateCore(user.core.seed), classId || user.class);
  } catch (e) { return 1; }
}

// Reveal used by the awakening flow: Core media + soul passive + starter summon offer in one message.
async function revealWithText(sock, chatId, jid, marker, prefix, quoted, snap, grantedPassive, offerBlock) {
  const mediaP = renderFormationMedia(snap).catch((e) => { console.warn('[ArcaneCore] formation render failed:', e && e.message ? e.message : e); return null; });
  const gap = Number(process.env.ARCANE_SPEECH_GAP_MS) || 1600;
  for (let k = 0; k < SPEECH.length; k++) {
    try { await sock.sendMessage(chatId, { text: marker + SPEECH[k] }, quoted && k === 0 ? { quoted } : undefined); } catch (e) { /* speech is flavour only */ }
    await sleep(gap);
  }
  const lines = [
    '🔮 *Your soul takes shape...*',
    '',
    describe(snap, prefix),
  ];
  if (offerBlock && offerBlock.length) lines.push('', ...offerBlock);
  const media = (await mediaP) || (await renderMedia(snap));
  await sendMedia(sock, chatId, media, marker + lines.join('\n'), quoted);
}

// Skill-point price after Core resonance (-20% for a resonant discipline .. +15% for a foreign one). Awakened players only;
// everyone else, and any failure, pays the base cost. Soft pull, never a lock.
function learnCost(user, skillId, baseCost) {
  const base = Math.max(0, Number(baseCost) || 0);
  try {
    if (!user || !user.core || !user.core.awakened || !user.core.seed || base <= 0) return { cost: base, base, mult: 1 };
    const chars = charactersApi();
    const d = sigilLib.disciplineOfSkill(user, skillId, chars.skillTree, chars.classSystem);
    if (!d) return { cost: base, base, mult: 1 };
    const m = affinity.learnModifier(generator.generateCore(user.core.seed), d);
    return { cost: Math.max(1, Math.round(base * m.costMult)), base, mult: m.costMult, discipline: d, tier: m.tier };
  } catch (e) { return { cost: base, base, mult: 1 }; }
}

// 💠 Sigil moment after learning/upgrading a skill: the Core re-renders with that Sigil flaring. Fire-and-forget; silent on failure.
async function announceSigil(sock, chatId, jid, skillId, newLevel, marker = '') {
  try {
    if (process.env.ARCANE_SIGIL_FLASH === '0') return;
    const user = economyApi().getUser(jid);
    if (!user || !user.core || !user.core.awakened) return;
    const snap = snapshot(user);
    const sg = snap.sigils.find((x) => x.id === skillId);
    if (!sg) return;
    const kind = sg.mastered ? 'mastered' : newLevel <= 1 ? 'inscribed' : 'strengthened';
    const rq = require('../../../utils/renderQueue');
    const media = await rq.run('arcaneSigil', async () => {
      const { renderSigilFlash } = require('./renderer');
      const { encodeGif } = require('../../../utils/gif89a');
      const out = renderSigilFlash(snap.core, snap.sigils, snap.stage, skillId, { traits: snap.state.traits, strong: kind !== 'strengthened' });
      return { gif: encodeGif({ width: out.size, height: out.size, frames: out.frames, delayMs: 80, loop: 0 }), png: out.png };
    });
    const head = kind === 'inscribed' ? '💠 *A new Sigil is inscribed on your Core.*' : kind === 'mastered' ? '🌟 *Sigil mastered!*' : '💠 *Your Sigil grows stronger.*';
    await sendMedia(sock, chatId, media, marker + `${head}\n_${sg.name || skillId} · Lv ${sg.level}/${sg.maxLevel}_`);
  } catch (e) { console.warn('[ArcaneCore] sigil flash skipped:', e && e.message ? e.message : e); }
}

// Core glow colour for a player (used by ultimate cinematics to light the caster). null on any problem.
async function casterGlow(jid) {
  try { if (process.env.ARCANE_CORE_BATTLE === '0') return null; const r = await require('./battle').spriteFor(jid, require('./battle').currentPhase()); return r && Array.isArray(r.glow) ? r.glow : null; } catch (e) { return null; }
}

module.exports = {
  name: 'arcanecore',
  casterGlow,
  announceSigil,
  learnCost,
  ensureCore,
  snapshot,
  describe,
  revealOnRegistration,
  revealWithText,
  viewSoul,
  classAffinityMult,
  awaken: (deps, ...a) => require('./awakening').awaken(deps, ...a),
  checkUnlocks: (deps, jid) => require('./awakening').checkUnlocks(deps, jid),
  unlockText: (...a) => require('./awakening').unlockText(...a),
  viewCore,
  signature,
  paintCores: (...args) => require('./battle').paintCores(...args),
  checkTraits: (deps, jid) => require('./traits').evaluateTraits(deps, jid),
  traitText: (...a) => require('./traits').traitText(...a),
  generateCore: generator.generateCore,
  affinity,
  evolution,
  sigils: sigilLib,
  DISCIPLINES: generator.DISCIPLINES,
};
