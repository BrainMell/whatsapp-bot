'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const System = require('../../../models/System');
const wheel = require('./spinWheel');

const DEFAULTS = {
  cards: {
    '6': ['E-04436', 'E-01783', 'E-01789', 'E-04445'],
    '5': ['E-01625', 'E-01666', 'E-04397', 'E-01635', 'E-01645', 'E-01665', 'E-01631', 'E-01647'],
  },
  slots: 20,
  t5Base: 0.10,
  t5Loss: 0.03,
  t5LossAfterWin: 0.02,
  t5AfterWinMult: 0.5,
  t6Base: 0.02,
  t6Loss: 0.01,
  forceT5At: 80,
  forceT6At: 200,
  capT5: 6,
  capT6: 1,
  dailySpins: 3,
  tokenTtlMs: 7 * 86400000,
  // OWNER 2026-12-05 (Mellow): spin tokens 5x harder to get (was 1/8).
  // OWNER 2026-12-06 rate rework (docs/XMAS_EVENT_RATES_PROPOSAL.md): tokens common, wins rare.
  dropChance: 1 / 6,
  dropsPerGcDay: 12,
  // OWNER 2026-12-05 (Mellow): flat share of spins that pay nothing.
  nullChance: 0.6,   // legacy key, no longer used by decide()
  rateVer: 2,
  eventEnd: Date.UTC(2026, 11, 31, 23, 59, 59),
  t6Open: Date.UTC(2026, 11, 25, 0, 0, 0),
  legendaryWindows: [],
  winGroups: [],
  winDropChance: 0.5,
  winDropsPerGcDay: 60,
  winChance: 0.3,
  winPity: 5,
  winT6Share: 0.1,
};

const RATE_KEYS = {
  t5base: ['t5Base', 'pct'], t5loss: ['t5Loss', 'pct'], t5lossafter: ['t5LossAfterWin', 'pct'], t5aftermult: ['t5AfterWinMult', 'mult'],
  t6base: ['t6Base', 'pct'], t6loss: ['t6Loss', 'pct'], force5: ['forceT5At', 'int'], force6: ['forceT6At', 'int'],
  cap5: ['capT5', 'int'], cap6: ['capT6', 'int'], daily: ['dailySpins', 'int'], ttl: ['tokenTtlMs', 'days'],
  drop: ['dropChance', 'oneIn'], dropgc: ['dropsPerGcDay', 'int'], slots: ['slots', 'int'],
  nothing: ['nullChance', 'pct'],
  windrop: ['winDropChance', 'pct'], windropgc: ['winDropsPerGcDay', 'int'], winchance: ['winChance', 'pct'], winpity: ['winPity', 'int'], wint6: ['winT6Share', 'pct'],
};

let CFG = { ...DEFAULTS, cards: { '5': [...DEFAULTS.cards['5']], '6': [...DEFAULTS.cards['6']] } };

async function loadCfg() {
  const o = await readDoc(CFG_KEY);
  const base = { ...DEFAULTS, cards: { '5': [...DEFAULTS.cards['5']], '6': [...DEFAULTS.cards['6']] } };
  // rateVer 2 = prize-queue model. A config saved under the old model carries the old rates (1/40 drops, nullChance, forced spins):
  // keep its card lists only and reset every rate to the new defaults once.
  if (o && o.rateVer === 2) CFG = { ...base, ...o, cards: { ...base.cards, ...(o.cards || {}) } };
  else { CFG = { ...base, cards: { ...base.cards, ...((o && o.cards) || {}) } }; try { await saveCfg(); } catch (e) { /* retry next load */ } }
  CFG.eventEnd = base.eventEnd; CFG.t6Open = base.t6Open;
  return CFG;
}

async function saveCfg() {
  const { legendaryWindows, ...rest } = CFG;
  await writeDoc(CFG_KEY, rest);
}

function wheelIds() {
  const a = CFG.cards['5'];
  const b = CFG.cards['6'];
  const n = a.length + b.length;
  const out = [];
  let ia = 0;
  let ib = 0;
  for (let i = 0; i < n; i++) out.push(Math.floor(((i + 1) * b.length) / n) > Math.floor((i * b.length) / n) ? b[ib++] : a[ia++]);
  return out;
}

const G_KEY = 'spin_event';
const CFG_KEY = 'spin_config';
const C_KEY = 'spin_counter';
const pKey = (jid) => `spin_p_${jid}`;
const today = () => new Date().toISOString().slice(0, 10);
const pct = (v) => `${Math.round(v * 1000) / 10}%`;

let chain = Promise.resolve();
const locked = (fn) => {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
};

async function readDoc(key) {
  const d = await System.findOne({ key }).lean();
  return d && d.value;
}

const writeDoc = (key, value) => System.updateOne({ key }, { $set: { value } }, { upsert: true });

const normG = (v) => ({ t5Won: [], t6Won: [], legWon: [], leg: [], legGiven: [], drops: {}, ...(v || {}) });
const normP = (v) => ({ tokens: [], legendary: 0, day: '', used: 0, t5b: 0, t6b: 0, wonT5: false, spins: 0, ...(v || {}) });

const scheduleLegendary = () => false;

const t5Left = (g) => CFG.cards['5'].filter((id) => !g.t5Won.includes(id) && !g.legWon.includes(id));
const t6Left = (g) => CFG.cards['6'].filter((id) => !g.t6Won.includes(id));
// The six T5 include the legendary-token pulls, so the wheel itself only owns capT5 - (number of legendary tokens).
const wheelT5Cap = () => Math.max(0, CFG.capT5 - CFG.legendaryWindows.length);
const t5Open = (g) => g.t5Won.length < wheelT5Cap() && t5Left(g).length > 0;
const t6Open = (g) => g.t6Won.length < CFG.capT6 && t6Left(g).length > 0;
const isDead = (g) => !t5Open(g) && !t6Open(g);
const eventOver = (now = Date.now()) => now > CFG.eventEnd;

const HOUR = 3600000;
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

// 🎯 GLOBAL PRIZE QUEUE (rate rework 2026-12-06). Prizes are not rolled per spin: each remaining prize gets one hidden ARM time spread
// across the remaining event (T5: equal slices; T6: random moment from Dec 25 00:00, never earlier). Only an armed prize can be won,
// by a player who has not won anything yet; a prize still unwon at its deadline goes to the next eligible spin, so the event ends with
// exactly the intended totals no matter how active the groups are.
function buildSchedule(g, now = Date.now(), rng = Math.random) {
  const sched = { ver: 2, t5: [], t6: null };
  const left5 = Math.max(0, wheelT5Cap() - g.t5Won.length);
  const a0 = now + 15 * 60000, b0 = Date.UTC(2026, 11, 31, 12, 0, 0);
  if (left5 > 0 && b0 > a0) {
    const sl = (b0 - a0) / left5;
    for (let i = 0; i < left5; i++) {
      const lo = a0 + i * sl, hi = lo + sl;
      sched.t5.push({ arm: Math.floor(lo + rng() * sl * 0.85), dead: Math.min(Math.floor(hi + 12 * HOUR), Date.UTC(2026, 11, 31, 20, 0, 0)), won: false });
    }
  }
  if (g.t6Won.length < CFG.capT6) {
    const lo = Math.max(now + 15 * 60000, CFG.t6Open), hi = Date.UTC(2026, 11, 29, 23, 0, 0);
    sched.t6 = { arm: Math.floor(lo + rng() * Math.max(1, hi - lo)), dead: Date.UTC(2026, 11, 31, 16, 0, 0), won: false };
  }
  return sched;
}

function ensureSchedule(g) {
  if (g.sched) { delete g.sched; return true; }
  return false;
}

function ensureScheduleLegacy(g) {
  if (g.sched && g.sched.ver === 2) {
    const want = Math.max(0, wheelT5Cap() - g.t5Won.length);
    if ((g.sched.t5 || []).filter((x) => !x.won).length === want) return false;
    g.sched = buildSchedule(g);
    return true;
  }
  g.sched = buildSchedule(g);
  return true;
}

// expected spins in the next 8 h, from the last 48 h of real spins (floor 0.3/h)
function armedChance(g, now = Date.now()) {
  const recent = (g.spinLog || []).filter((t) => now - t < 48 * HOUR).length;
  const perHour = Math.max(0.3, recent / 48);
  return Math.min(1, 1 / Math.max(3, perHour * 8));
}

const hasWon = (p) => !!(p.wonAny || p.wonT5);

function decide({ spinNo, p, g, chatId = null, rng = Math.random, legendary = false, now = Date.now() }) {
  if (legendary) {
    const left = t5Left(g);
    return left.length ? { tier: '5', id: pick(left, rng), via: 'legendary' } : { tier: null, via: 'legendary' };
  }
  if (hasWon(p) || eventOver(now) || !chatId || !(CFG.winGroups || []).includes(chatId)) return { tier: null, via: 'closed' };
  const can5 = t5Open(g);
  const can6 = t6Open(g) && now >= CFG.t6Open;
  if (!can5 && !can6) return { tier: null, via: 'closed' };
  const dry = (p.dry || 0) + 1;
  if (!(dry >= CFG.winPity || rng() < CFG.winChance)) return { tier: null, via: 'roll' };
  const six = can6 && (!can5 || rng() < CFG.winT6Share);
  return six ? { tier: '6', id: pick(t6Left(g), rng), via: 'group' } : { tier: '5', id: pick(t5Left(g), rng), via: 'group' };
}

function applyOutcome(p, g, out, legendary) {
  if (legendary) {
    p.legendary -= 1;
    if (out.id) { g.legWon.push(out.id); p.wonAny = true; }
    return;
  }
  p.spins += 1;
  if (out.tier === '5') {
    g.t5Won.push(out.id);
    p.t5b = 0;
    p.wonT5 = true;
    p.wonAny = true;
    p.t6b += CFG.t6Loss;
  } else if (out.tier === '6') {
    g.t6Won.push(out.id);
    p.wonAny = true;
    p.t6b = 0;
    p.t5b += p.wonT5 ? CFG.t5LossAfterWin : CFG.t5Loss;
  } else {
    p.t5b += p.wonT5 ? CFG.t5LossAfterWin : CFG.t5Loss;
    p.t6b += CFG.t6Loss;
  }
}

function liveTokens(p, now = Date.now()) {
  return p.tokens.filter((t) => now - t < CFG.tokenTtlMs);
}

async function onClaim({ senderJid, chatId, prefix, guaranteed = false }) {
  return locked(async () => {
    await loadCfg();
    const g = normG(await readDoc(G_KEY));
    let dirty = scheduleLegendary(g);
    if (ensureSchedule(g)) dirty = true;
    const p = normP(await readDoc(pKey(senderJid)));
    let pDirty = false;
    let msg = '';
    const kinds = [];
    const now = Date.now();
    const day = today();
    const d = g.drops[chatId] && g.drops[chatId].day === day ? g.drops[chatId] : { day, n: 0 };
    if (eventOver(now)) return { msg: '', kinds: [] };
    const winGc = (CFG.winGroups || []).includes(chatId);
    if (guaranteed || (d.n < (winGc ? CFG.winDropsPerGcDay : CFG.dropsPerGcDay) && Math.random() < (winGc ? CFG.winDropChance : CFG.dropChance))) {
      d.n += 1;
      g.drops[chatId] = d;
      p.tokens = [...liveTokens(p, now), now];
      pDirty = true;
      dirty = true;
      kinds.push('spin');
      msg += `\n\n🔴 *SPIN TOKEN!* A red token dropped for you (${liveTokens(p, now).length} held, expires in 7 days)\n_Use it with \`${prefix} spin\`_`;
    }
    if (pDirty) await writeDoc(pKey(senderJid), p);
    if (dirty) await writeDoc(G_KEY, g);
    return { msg, kinds };
  });
}

async function nextSpinNo() {
  const d = await System.findOneAndUpdate({ key: C_KEY }, { $inc: { 'value.n': 1 } }, { upsert: true, new: true }).lean();
  return d.value.n;
}

const prevSpinNo = () => System.updateOne({ key: C_KEY }, { $inc: { 'value.n': -1 } });

async function spin({ senderJid, name, cardOf, grant, prefix, chatId }) {
  return locked(async () => {
    await loadCfg();
    const g = normG(await readDoc(G_KEY));
    scheduleLegendary(g);
    ensureSchedule(g);
    const p = normP(await readDoc(pKey(senderJid)));
    const now = Date.now();
    const day = today();
    if (eventOver(now)) return { text: `🎄 *The Christmas event has ended*\n\n_Thank you for playing! The wheel closed on December 31._` };
    if (p.day !== day) {
      p.day = day;
      p.used = 0;
    }
    p.tokens = liveTokens(p, now);
    const legendary = p.legendary > 0 && !hasWon(p);
    if (p.legendary > 0 && hasWon(p) && !p.tokens.length) return { text: `🌈 *Legendary token held*\n\n_You already hold an event card, and each player can win only one. You can still use red tokens to spin for fun._` };
    if (!legendary) {
      if (!p.tokens.length) {
        return { text: `🔴 *No spin token*\n\n_Spin tokens drop rarely while claiming cards during the event, and they expire after 7 days._` };
      }
      if (isDead(g)) {
        return { text: `💀 *The wheel is dead*\n\n_Every prize has been taken. Your tokens are safe._` };
      }
      if (p.used >= CFG.dailySpins) {
        return { text: `⏳ *Spin limit reached*\n\n_${CFG.dailySpins} spins per day. Come back tomorrow — your tokens are kept._` };
      }
    }
    const spinNo = legendary ? 0 : await nextSpinNo();
    const out = decide({ spinNo, p, g, chatId, legendary });
    const card = out.id ? cardOf(out.id) : null;
    if (out.id && !card) {
      if (!legendary) await prevSpinNo();
      return { text: `❌ Prize card missing from the card database — nothing was spent.` };
    }
    let copy = null;
    if (card) {
      try {
        copy = await grant(card);
      } catch (e) {
        if (!legendary) await prevSpinNo();
        console.error('[spin] grant failed:', e && e.message);
        return { text: `❌ Could not award the card right now — nothing was spent, try again.` };
      }
    }
    if (legendary && !out.id) {
      return { text: `❌ No Tier 5 prizes left for the legendary token. Ask a mod.` };
    }
    if (!legendary) {
      p.tokens.shift();
      p.used += 1;
    }
    if (!legendary) { g.spinLog = [...(g.spinLog || []).filter((t) => now - t < 48 * HOUR), now]; }
    applyOutcome(p, g, out, legendary);
    if (!legendary) p.dry = out.tier ? 0 : ((CFG.winGroups || []).includes(chatId) ? (p.dry || 0) + 1 : (p.dry || 0));
    await writeDoc(pKey(senderJid), p);
    await writeDoc(G_KEY, g);
    // 🔮 CORE TRAITS: a legendary pull marks the soul — the trait sweep turns
    // this marker into the starforged trait on the player's next interaction.
    if (legendary && card) {
      try {
        const eco = require('../economy/economy');
        const u = eco.getUser(senderJid);
        if (u && u.core && u.core.seed) { u.core.eventLegend = 1; eco.scheduleSave(senderJid); }
      } catch (e) { /* cosmetic */ }
    }
    console.log(`[spin] ${senderJid} #${spinNo}${legendary ? ' LEGENDARY' : ''} -> ${out.tier ? `T${out.tier} ${out.id} (${out.via})` : 'null'} | t5 ${g.t5Won.length}/${CFG.capT5} t6 ${g.t6Won.length}/${CFG.capT6}`);
    return { out, card, copy, legendary, spinNo, left: legendary ? null : CFG.dailySpins - p.used, held: p.tokens.length };
  });
}

const CACHE_DIR = path.join(os.tmpdir(), 'spin_clips');
const NULL_VARIANTS = 4;

function cachePath(parts) {
  const h = crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 20);
  return path.join(CACHE_DIR, `${h}.mp4`);
}

async function cached(parts, build) {
  const file = cachePath(parts);
  try { return fs.readFileSync(file); } catch (e) { /* miss */ }
  const { buf, complete } = await build();
  if (complete) {
    try {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(file, buf);
    } catch (e) { console.error('[spin] clip cache write failed:', e.message); }
  }
  return buf;
}

function spinParts(cards, targetId, nullN) {
  const ids = wheelIds().filter((id) => cards[id]);
  return { v: 2, kind: 'spin', ids, urls: ids.map((id) => cards[id].imageUrl), slots: CFG.slots, targetId: targetId || null, nullN: targetId ? null : nullN };
}

function render(result, cards) {
  if (result.legendary) return renderChest(result.card, cards);
  const ids = wheelIds().filter((id) => cards[id]);
  const nulls = Math.max(1, CFG.slots - ids.length);
  const nullN = Math.floor(Math.random() * Math.min(NULL_VARIANTS, nulls));
  return renderSpin(cards, ids, result.card ? result.card.id : null, nullN);
}

function renderSpin(cards, ids, targetId, nullN) {
  const target = targetId ? { kind: 'card', id: targetId } : { kind: 'null', n: nullN };
  return cached(spinParts(cards, targetId, nullN), () => wheel.spinClip({ cardIds: ids, cards, target, slotCount: CFG.slots }));
}

function renderChest(card, cards) {
  return cached({ v: 3, kind: 'chest', id: card.id, url: card.imageUrl }, () => wheel.chestClip({ card }));
}

function renderToken(kind) {
  return cached({ v: kind === 'legendary' ? 3 : 2, kind: 'token', which: kind }, () => wheel.tokenClip({ kind }));
}

let warming = false;
async function prewarm(cards) {
  if (warming) return;
  warming = true;
  try {
    await loadCfg();
    const ids = wheelIds().filter((id) => cards[id]);
    const nulls = Math.max(1, CFG.slots - ids.length);
    for (const kind of ['spin', 'legendary']) await renderToken(kind);
    for (let n = 0; n < Math.min(NULL_VARIANTS, nulls); n++) await renderSpin(cards, ids, null, n);
    for (const id of ids) await renderSpin(cards, ids, id, 0);
    for (const id of CFG.cards['5']) if (cards[id]) await renderChest(cards[id], cards);
    console.log('[spin] clip cache warmed');
  } catch (e) {
    console.error('[spin] prewarm failed:', e.message);
  } finally {
    warming = false;
  }
}

function caption(result, name, prefix) {
  if (result.card) {
    const tier = result.card.tier;
    const head = result.legendary ? `🌈 *LEGENDARY UNLOCKED*` : (tier === '6' ? `🎰👑 *JACKPOT — TIER 6!*` : `🎰✨ *TIER 5 PULL!*`);
    return `${head}\n\n@${name} won *${result.card.cardName}*\n📺 _${result.card.animeName}_\n🔢 _#${result.copy}_\n\n📦 _Added to collection_`;
  }
  return `🎰 *@${name}* spun the wheel…\n\n💨 _Nothing this time._\n🔴 Tokens left: *${result.held}* · spins left today: *${result.left}*`;
}

async function info(senderJid) {
  await loadCfg();
  const p = normP(await readDoc(pKey(senderJid)));
  const now = Date.now();
  const day = today();
  const used = p.day === day ? p.used : 0;
  return { tokens: liveTokens(p, now).length, legendary: p.legendary, left: CFG.dailySpins - used, dead: isDead(normG(await readDoc(G_KEY))) };
}

async function stats() {
  await loadCfg();
  const g = normG(await readDoc(G_KEY));
  const c = (await readDoc(C_KEY)) || { n: 0 };
  const sched = 'tussle chests (see the chests command)';
  const fmt = (t) => new Date(t).toISOString().slice(5, 16).replace('T', ' ') + 'Z';
  const sc = g.sched;
  const next = 'wins: owner-picked chests only';
  const unusedNext = sc ? `queue: T5 ${(sc.t5 || []).map((x) => (x.won ? '✅' : `arm ${fmt(x.arm)}`)).join(' · ') || '—'} | T6 ${sc.t6 ? (sc.t6.won ? '✅' : `arm ${fmt(sc.t6.arm)}`) : '—'} | ends ${fmt(CFG.eventEnd)}` : 'queue: (builds on first claim/spin)';
  return `🎰 *SPIN EVENT*\n━━━━━━━━━━━━━━━\n🔢 Spins so far: *${c.n}*\n🎯 ${next}\n🏆 T5 won: *${g.t5Won.length + g.legWon.length}/${CFG.capT5}* (wheel ${g.t5Won.length}/${wheelT5Cap()} + legendary ${g.legWon.length}) (${g.t5Won.join(', ') || '—'})\n👑 T6 won: *${g.t6Won.length}/${CFG.capT6}* (${g.t6Won.join(', ') || '—'})\n🌈 Legendary pulls: *${g.legWon.length}* (${g.legWon.join(', ') || '—'})\n📅 Legendary drops:\n   ${sched}\n💀 Wheel dead: *${isDead(g) ? 'yes' : 'no'}*\n🎲 Base rates: T5 ${pct(CFG.t5Base)} · T6 ${pct(CFG.t6Base)}`;
}

async function give(jid, kind, n) {
  return locked(async () => {
    const p = normP(await readDoc(pKey(jid)));
    const now = Date.now();
    if (kind === 'legendary') p.legendary += n;
    else p.tokens = [...liveTokens(p, now), ...Array(n).fill(now)];
    await writeDoc(pKey(jid), p);
    return p;
  });
}

async function reset(scope, jids = []) {
  return locked(async () => {
    await System.deleteOne({ key: G_KEY });
    await System.deleteOne({ key: C_KEY });
    for (const j of jids) await System.deleteOne({ key: pKey(j) });
    if (scope === 'all') await System.deleteMany({ key: { $regex: '^spin_p_' } });
  });
}

async function ratesText() {
  await loadCfg();
  const r = (k) => {
    const [f, kind] = RATE_KEYS[k];
    const v = CFG[f];
    if (kind === 'pct') return `${pct(v)}`;
    if (kind === 'mult') return `x${v}`;
    if (kind === 'days') return `${v / 86400000} days`;
    if (kind === 'oneIn') return `1 in ${Math.round(1 / v)}`;
    return String(v);
  };
  return `🎛️ *SPIN RATES*\n━━━━━━━━━━━━━━━\n${Object.keys(RATE_KEYS).map((k) => `• *${k}* ⟢ ${r(k)}`).join('\n')}\n\n_Change: spin rate <key> <value> (percent keys take 10 or 10%, drop takes N for 1-in-N, ttl takes days)_`;
}

async function setRate(key, raw) {
  await loadCfg();
  const spec = RATE_KEYS[key];
  if (!spec) return { ok: false, text: `❌ Unknown key. Keys: ${Object.keys(RATE_KEYS).join(', ')}` };
  const num = Number(String(raw).replace('%', ''));
  if (!Number.isFinite(num) || num < 0) return { ok: false, text: '❌ Value must be a non-negative number.' };
  const [f, kind] = spec;
  let v = num;
  if (kind === 'pct') v = num / 100;
  if (kind === 'days') v = num * 86400000;
  if (kind === 'oneIn') {
    if (num < 1) return { ok: false, text: '❌ drop takes N for 1-in-N (N >= 1).' };
    v = 1 / num;
  }
  if (kind === 'int') v = Math.floor(num);
  if (kind === 'pct' && v > 1) return { ok: false, text: '❌ Percent cannot exceed 100.' };
  CFG[f] = v;
  await saveCfg();
  return { ok: true, text: `✅ *${key}* updated.\n\n${await ratesText()}` };
}

async function addCard(tier, id, cardOf) {
  await loadCfg();
  if (tier !== '5' && tier !== '6') return { ok: false, text: '❌ Tier must be 5 or 6.' };
  if (!cardOf(id)) return { ok: false, text: `❌ No card with ID ${id}.` };
  if (CFG.cards['5'].includes(id) || CFG.cards['6'].includes(id)) return { ok: false, text: `❌ ${id} is already on the wheel.` };
  if (CFG.cards['5'].length + CFG.cards['6'].length + 1 >= CFG.slots) return { ok: false, text: `❌ Wheel full (${CFG.slots} slots, at least 1 must stay empty). Raise it with spin rate slots <n>.` };
  CFG.cards[tier].push(id);
  await saveCfg();
  return { ok: true, text: `✅ Added *${cardOf(id).cardName}* to the T${tier} wheel pool.` };
}

async function delCard(id) {
  await loadCfg();
  const tier = ['5', '6'].find((t) => CFG.cards[t].includes(id));
  if (!tier) return { ok: false, text: `❌ ${id} is not on the wheel.` };
  CFG.cards[tier] = CFG.cards[tier].filter((x) => x !== id);
  await saveCfg();
  return { ok: true, text: `✅ Removed ${id} from the wheel.` };
}

async function cardsText(cardOf) {
  await loadCfg();
  const g = normG(await readDoc(G_KEY));
  const won = (id) => (g.t5Won.includes(id) || g.t6Won.includes(id) || g.legWon.includes(id) ? ' 🏆 won' : '');
  const line = (t) => CFG.cards[t].map((id) => `• ${id} ${(cardOf(id) || {}).cardName || '(missing)'}${won(id)}`).join('\n') || '—';
  return `🎰 *WHEEL CARDS* (${CFG.slots} slots)\n━━━━━━━━━━━━━━━\n👑 *Tier 6*\n${line('6')}\n\n🏆 *Tier 5*\n${line('5')}`;
}

async function cardsImage(cardOf, index) {
  await loadCfg();
  const g = normG(await readDoc(G_KEY));
  const won = new Set([...g.t5Won, ...g.t6Won, ...g.legWon]);
  return wheel.wheelCardsStill({
    ids6: CFG.cards['6'].filter((id) => cardOf(id)),
    ids5: CFG.cards['5'].filter((id) => cardOf(id)),
    cards: index,
    slotCount: CFG.slots,
    won,
  });
}

async function stillImage(cards) {
  await loadCfg();
  return wheel.wheelStill({ cardIds: wheelIds().filter((id) => cards[id]), cards, slotCount: CFG.slots });
}

const giveLegendary = (jid) => give(jid, 'legendary', 1);

async function winGroupsInfo() {
  await loadCfg();
  return [...(CFG.winGroups || [])];
}

async function setWinGroup(gid, on) {
  await loadCfg();
  const set = new Set(CFG.winGroups || []);
  if (on) set.add(gid); else set.delete(gid);
  CFG.winGroups = [...set];
  await saveCfg();
  return CFG.winGroups;
}

async function awardCard(jid, tier, cardOf, grant) {
  return locked(async () => {
    await loadCfg();
    const g = normG(await readDoc(G_KEY));
    const t = String(tier) === '6' ? '6' : '5';
    const pool = (t === '6' ? t6Left(g) : t5Left(g)).filter((id) => cardOf(id));
    const any = CFG.cards[t].filter((id) => cardOf(id));
    const list = pool.length ? pool : any;
    if (!list.length) return null;
    const id = pick(list, Math.random);
    const card = cardOf(id);
    const copy = await grant(card);
    if (t === '6') g.t6Won.push(id); else g.legWon.push(id);
    const p = normP(await readDoc(pKey(jid)));
    p.wonAny = true;
    await writeDoc(pKey(jid), p);
    await writeDoc(G_KEY, g);
    return { card, copy, tier: t };
  });
}

async function canWin(jid) { return !hasWon(normP(await readDoc(pKey(jid)))); }

module.exports = { winGroupsInfo, setWinGroup, awardCard, canWin, giveLegendary, renderToken, prewarm, decide, applyOutcome, onClaim, spin, render, caption, info, stats, give, reset, ratesText, setRate, addCard, delCard, cardsText, cardsImage, stillImage, loadCfg, getCfg: () => CFG, normG, normP };
