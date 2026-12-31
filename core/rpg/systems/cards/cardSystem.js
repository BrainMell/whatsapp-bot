// ╔══════════════════════════════════════════════════════════════════════════╗
// ║                        CARD SYSTEM  -  cardSystem.js                    ║
// ║                                                                          ║
// ║  Drop this file in the same directory as engine.js.                     ║
// ║  See README_CARDS.md for setup instructions.                            ║
// ╚══════════════════════════════════════════════════════════════════════════╝

'use strict';

const fs      = require('fs');
const itemMarket = require('../economy/itemMarket'); // kept for model access; commands route to playerMarket
const playerMarket = require('../economy/playerMarket');
const path    = require('path');
const axios   = require('axios');

// ── 🔧 SHOOB CF-CHALLENGE FIX (2026-12-18) ──────────────────────────────────
// shoob.gg now serves a Cloudflare managed challenge (cf-mitigated: challenge)
// to every datacenter egress IP. Each axios fetch of a card image returned 403
// -> "Spawn send failed" -> doSpawn rolled back -> the spawn command answered
// with the misleading "❌ Card not found matching ..." even though the card
// exists. Fix: route shoob fetches through the local wireproxy/WARP SOCKS5
// proxy (SHOOB_SOCKS_PROXY, set in ecosystem.config.js; wireproxy runs as the
// pm2 app "warp-proxy"). If the proxy is unset or fails to load we fall back
// to a direct fetch - i.e. pre-fix behavior, never a hard crash.
let _shoobAgentCache = null;
function shoobProxyAgents() {
  const url = process.env.SHOOB_SOCKS_PROXY;
  if (!url) return null;
  if (_shoobAgentCache) return _shoobAgentCache;
  try {
    const { SocksProxyAgent } = require('socks-proxy-agent');
    _shoobAgentCache = {
      httpAgent: new SocksProxyAgent(url),
      httpsAgent: new SocksProxyAgent(url),
    };
    console.log(`[CardSystem] shoob image fetches routed via ${url} (Cloudflare challenge bypass)`);
  } catch (e) {
    console.error('[CardSystem] SHOOB_SOCKS_PROXY set but socks-proxy-agent failed to load - fetching direct:', e.message);
    _shoobAgentCache = null;
  }
  return _shoobAgentCache;
}
function isShoobUrl(u) { return typeof u === 'string' && /shoob\.gg/i.test(u); }
function shoobAxiosGet(url, opts = {}) {
  const agents = isShoobUrl(url) ? (shoobProxyAgents() || {}) : {};
  return axios.get(url, { ...opts, ...agents });
}

// ── 💡 LOCAL CARD MIRROR (2026-12-20, Oatmeal) ─────────────────────────────
// shoob's Cloudflare managed challenge 403s BOTH egress paths (direct OCI IP
// + WARP SOCKS exit) since ~21:30Z Dec 19 — every network card fetch dies and
// spawns roll back. The shoob-miner media mirror on this box already holds
// 6859 event + 659 regular card files with id-keyed manifests. Serve those
// from disk FIRST; only hit the network for cards the mirror doesn't have.
// Mirrored card  -> identical behavior, art just comes from disk.
// Unmirrored card -> exact previous network path (403 today, recovers when
// the CF wall lifts). Never throws on mirror problems.
let _cardMirrorMap = null;
let _cardMirrorMapStamp = '';
function _mirrorManifestStamp() {
  try {
    const _mbase = path.join(__dirname, '..', '..', '..', '..', 'scripts', 'shoob-miner', 'media');
    let _mt = '';
    for (const _mf of [path.join(_mbase, 'manifest.json'), path.join(_mbase, 'regular', 'manifest.json')]) {
      try { _mt += fs.statSync(_mf).mtimeMs + ':'; } catch (_) { _mt += 'x:'; }
    }
    return _mt;
  } catch (_) { return 'err'; }
}
function cardMirrorMap() {
  const _mStamp = _mirrorManifestStamp();
  if (_cardMirrorMap && _cardMirrorMapStamp === _mStamp) return _cardMirrorMap;
  _cardMirrorMapStamp = _mStamp;
  _cardMirrorMap = new Map();
  {
    const base = path.join(__dirname, '..', '..', '..', '..', 'scripts', 'shoob-miner', 'media');
    let _manifestsLoaded = 0;
    for (const mf of [path.join(base, 'manifest.json'), path.join(base, 'regular', 'manifest.json')]) {
      // per-manifest try (2026-12-29): a missing root manifest.json must not abort the regular one
      try {
        const j = JSON.parse(fs.readFileSync(mf, 'utf8'));
        const files = j.files || j;
        for (const [id, e] of Object.entries(files)) {
          if (e && e.file && (!e.status || e.status === 'ok' || e.status === 'cached')
              && !_cardMirrorMap.has(String(id)) && fs.existsSync(e.file)) {
            _cardMirrorMap.set(String(id), e.file);
          }
        }
        _manifestsLoaded++;
      } catch (_e) { /* manifest absent or unreadable - skip it */ }
    }
    if (_manifestsLoaded) console.log(`[CardSystem] local card mirror ready: ${_cardMirrorMap.size} cards servable from disk (${_manifestsLoaded} manifest(s) loaded)`);
    else console.error('[CardSystem] card mirror load failed - no readable manifest; unmirrored cards will serve placeholder art');
  }
  return _cardMirrorMap;
}
function getCardMedia(card, opts = {}) {
  const f = card && card.id ? cardMirrorMap().get(String(card.id)) : null;
  if (f) {
    try {
      let _md = fs.readFileSync(f);
      if (f.endsWith('.br')) _md = require('zlib').brotliDecompressSync(_md); // backfill v2 stores brotli - serve transparently
      return _normalizeMirrorArt(_md, f); // webp preview -> jpeg (2026-12-29)
    }
    catch (e) { console.error(`[CardSystem] mirror read failed for ${card.id}: ${e.message}`); }
  }
  // 2026-12-29 CF-wall retirement: remote shoob image fetches are retired
  // (Cloudflare wall 403s everything; hammering it got the box IPs blocked).
  // No local mirror hit -> serve the committed placeholder. Zero network.
  return Promise.resolve({ status: 200, data: cardPlaceholderImage(card), fromPlaceholder: true });
}

// card placeholder buffer for any card without local mirror art (2026-12-29).
// Reuses the committed art_pending.png (same asset artPending cards render).
const _placeholderBufCache = new Map();
function cardPlaceholderImage(card) {
  let b = _placeholderBufCache.get('ap');
  if (b === undefined) {
    try { b = fs.readFileSync(ART_PENDING_PATH); }
    catch (e) { b = false; }
    _placeholderBufCache.set('ap', b);
  }
  if (b) return b;
  // last resort: 1x1 transparent PNG so media senders never crash
  return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
}

// ── MIRROR ART NORMALIZATION (2026-12-29, r2 alpha-preserving) ────────────
// Mirror v3 stores every regular card as a ?size=400 WebP preview WITH
// transparency. WhatsApp image messages mislabel raw webp bytes (Baileys
// defaults image/jpeg), which shipped regular cards with a broken thumbnail
// and a shrunken bubble box. r1 normalized to JPEG flattened onto WHITE -
// that put a white matte around every card on grids and single views
// ("weird white border background instead of it being transparent").
// Normalize webp -> PNG with alpha intact, ONCE per mirror file (cached by
// path+mtime), so the canvas / grid compositing shows the dark background
// through the art again. Animated art (GIF/WebM) and PNG/JPEG mirrors pass
// through untouched.
function isWebpBuf(b) {
  return Buffer.isBuffer(b) && b.length > 12 &&
    b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';
}
const _mirrorArtCache = new Map(); // "path:mtimeMs" -> PNG Buffer (alpha intact)
async function _normalizeMirrorArt(buf, f) {
  if (!isWebpBuf(buf)) return { status: 200, data: buf, fromMirror: true };
  let key = null;
  try { key = `${f}:${fs.statSync(f).mtimeMs}`; } catch (_) { key = null; }
  if (key) {
    const hit = _mirrorArtCache.get(key);
    if (hit) return { status: 200, data: hit, fromMirror: true };
  }
  try {
    const r = await sharpChild.runJob('webp-png', buf, {});
    if (r && r.buf) {
      const out = Buffer.from(r.buf);
      if (key) {
        if (_mirrorArtCache.size > 200) _mirrorArtCache.clear(); // PNGs are ~8x jpegs - cap ~60MB
        _mirrorArtCache.set(key, out);
      }
      return { status: 200, data: out, fromMirror: true };
    }
  } catch (e) {
    console.error(`[CardSystem] mirror webp->png failed for ${f}: ${e.message}`);
  }
  return { status: 200, data: buf, fromMirror: true }; // fail-open: raw webp beats no art
}

// ── ANIMATED MIRROR ART (2026-12-29) ──────────────────────────────────────
// Single-card animated views used to call goService.convertCardImage(url),
// which downloads from shoob - a certain 403 (and a 90s stall) since the CF
// wall. Serve animated mirror bytes (event mirrors hold the real GIF/WebM)
// through the sniffing sender instead; static-only mirrors fall through to
// the normal getCardMedia send below.
async function getMirrorAnimatedBuf(card) {
  try {
    const r = await getCardMedia(card, { responseType: 'arraybuffer' });
    if (!r || !r.data || r.fromPlaceholder) return null;
    const b = Buffer.from(r.data);
    const isGif = b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;
    const isWebm = b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3;
    return (isGif || isWebm) ? b : null;
  } catch (_) { return null; }
}

// ── GRID TILE RESOLVER (2026-12-29) ───────────────────────────────────────
// Grids used to post raw shoob URLs to the Go renderer; since the CF wall
// every one of those fetches 403s, so coll/deck grids filled with "?" glyphs.
// Resolve each tile from the local mirror and ship the art INLINE (dataB64).
// A card without mirror art sends no url at all - the Go renderer draws the
// committed placeholder tile for it. Zero network in both cases.
async function gridTileFromCard(card, extra = {}) {
  const tile = { ...extra };
  if (!card || !card.id) return tile;
  try {
    const res = await getCardMedia(card, { responseType: 'arraybuffer' });
    if (res && res.data && !res.fromPlaceholder) tile.dataB64 = Buffer.from(res.data).toString('base64');
  } catch (_) { /* no local art - placeholder tile */ }
  return tile;
}
async function getTopTiles(topCards, labelFn) {
  const tiles = [];
  for (const uc of topCards) {
    const card = uc && uc.cardId ? CARD_INDEX()[uc.cardId] : null;
    if (!card) continue;
    const tile = await gridTileFromCard(card, {
      animated: isAnimatedCard(card),
      name: card.cardName || '',
      tier: String(card.tier || ''),
    });
    if (labelFn) { const s = labelFn(uc, card); if (s) tile.sub = s; }
    tiles.push(tile);
  }
  return tiles;
}

const animatedMedia = require('../../../utils/animatedMedia'); // webm→mp4 remux (WhatsApp can't render webm)
const goService = require('../../../utils/goImageService'); // 💡 singleton (PERF PATCH 2026-07-27)
const spinEvent = require('./spinEvent');
const tussle = require('./tussle');
const updatebot = require('./updatebot'); // 💡 owner self-update (.j updatebot) + boot announce (2026-11-11)
const christmas = { on: () => false, head: (t) => `*${t}*`, withChat: (c, fn) => fn(), markDecorated: (b) => b, isDecorated: () => false };
const sharpChild = require('../../../utils/sharpChild');
const claimMonitor = require('./claimMonitor');

// BUILD MARKER (47-k5, 2026-10-19): proves which build the RUNNING process
// loaded. Incident 47-k5: a pm2 restart fired inside a git-reset window
// (18:08:02-18:10:02) so the process served the pre-fix cardSystem all day
// while the disk file was already fixed. If the file mtime printed below is
// NEWER than the process start time in future logs -> stale-process incident.
try {
  const __buildMtime = fs.statSync(__filename).mtime.toISOString();
  console.log(`[cardSystem] BUILD cardsys-v7-myscoll loaded | pid=${process.pid} | file mtime=${__buildMtime} | loaded at ${new Date().toISOString()}`);
} catch (e) { console.log('[cardSystem] BUILD marker stat failed: ' + e.message); }

// 47-k8c: background cache warmer — after a deploy every .j base/guild render
// is invalidated (CODE_VER key change), so the first viewers eat the full
// 13s/6s bake. renderWarmer journals each bake's state and replays them
// ~45s after boot. Optional: failures here must never affect card loading.
try { require('../shared/renderWarmer').schedule(); } catch (e) { console.log('[cardSystem] renderWarmer not scheduled: ' + e.message); }

// ── Mongoose Models ──────────────────────────────────────────────────────────
const CardStat   = require('../../../models/CardStat');
const UserCard   = require('../../../models/UserCard');
const CardMarket = require('../../../models/CardMarket');
const CardDeck   = require('../../../models/CardDeck');
// 💡 TASK 15C (owner 2026-10-21: "removes all of someone's cards and make a back
// up of his so that you can place it back"): every Super RC wipe now snapshots
// the full collection into cardBackups BEFORE deleting — restorable via .j unsrc.
const CardBackup = require('../../../models/CardBackup');
// 🧾 2026-12-07: permanent deletion audit — one row per deleted card, no TTL
// (owner: "players losing cards magically for months" — deletions were
// untraceable before, making loss reports impossible to verify).
const CardAuditLog = require('../../../models/CardAuditLog');
// 💡 RESTART-SAFE SPAWNS (2026-10-08): persist unclaimed spawns so a bot
// restart/deploy no longer erases them ("cards randomly disappearing").
const CardSpawn  = require('../../../models/CardSpawn');
const User       = require('../../../models/User');
const System     = require('../../../models/System');
const economy    = require('../economy/economy');

// ── OWNER IDENTITY MERGE (Task 15, owner 2026-10-21: "lost most of their card
// collection") ────────────────────────────────────────────────────────────────
// A player's messages arrive under DIFFERENT jid forms (phone @s.whatsapp.net
// in some chats, @lid in LID groups) — card claims landed on whichever form the
// bot saw, so a collection can silently SPLIT across identities and the player
// only sees one shard ("my collection is gone"). Every owner-keyed READ below
// now goes through ownerOf(): the exact jid PLUS every other form mapped to the
// same phone via LidMapping. Writes stay on the arrival form (no data moves,
// no balance changes) — reads just show the WHOLE collection.
const _ownerVariantsCache = new Map(); // jid -> { v: [jid...], ts }
const OWNER_VARIANTS_TTL_MS = 5 * 60 * 1000;

async function cardOwnerVariants(jid) {
  const key = String(jid || '');
  if (!key.includes('@')) return [key];
  const hit = _ownerVariantsCache.get(key);
  if (hit && Date.now() - hit.ts < OWNER_VARIANTS_TTL_MS) return hit.v;
  const v = [key];
  try {
    const digits = key.split('@')[0];
    const isPhone = key.endsWith('@s.whatsapp.net');
    const isLid = key.endsWith('@lid');
    if (isPhone || isLid) {
      const LidMapping = require('../../../models/LidMapping');
      let phone = null;
      if (isPhone) phone = digits;
      else {
        const m = await LidMapping.findOne({ lid: digits }).lean();
        if (m && m.phone) phone = m.phone;
      }
      if (phone) {
        const phoneForm = phone + '@s.whatsapp.net';
        if (!v.includes(phoneForm)) v.push(phoneForm);
        const lids = await LidMapping.find({ phone }).lean();
        for (const lm of lids) {
          const f = lm.lid + '@lid';
          if (!v.includes(f)) v.push(f);
        }
      }
    }
  } catch (e) {
    console.log('[cardSystem] ownerVariants fallback (single identity):', e.message);
  }
  _ownerVariantsCache.set(key, { v, ts: Date.now() });
  return v;
}

// The owner-keyed filter for reads/guards — spread it FIRST so extra fields win.
async function ownerOf(jid) {
  const v = await cardOwnerVariants(jid);
  return v.length === 1 ? { userId: jid } : { userId: { $in: v } };
}

// 🧾 CARD AUDIT (2026-12-07): permanent one-row-per-deletion trail (no TTL).
// Must NEVER throw — auditing rides on top of the gameplay path it observes.
async function cardAudit(action, doc, extra = {}) {
  try {
    if (!doc && !extra.note) return;
    await CardAuditLog.create({
      botId: botConfig.getBotId(),
      action,
      cardId: (doc && doc.cardId) || null,
      copyNumber: doc && typeof doc.copyNumber === 'number' ? doc.copyNumber : null,
      userId: (doc && doc.userId) || null,
      actorJid: extra.actor || null,
      chatId: extra.chatId || null,
      note: extra.note || null,
    });
  } catch (e) { console.log('[CardSystem] cardAudit write failed (non-fatal):', e.message); }
}

// 💡 FIX 2026-10-24 (owner: "the Coll number in .j fc is wrong sometimes, recurring"):
// ONE definition of the numbered collection. Every command that prints or
// consumes a "Coll #" (coll, fc, gift, burn, t2deck, t2cdeck) must index THIS
// list: non-deck, non-custom, non-sale, orphans dropped, in-auction cards KEPT
// (so numbers never shift under the player), and a stable _id tie-break so
// cards claimed in the same millisecond can't swap numbers between queries.
// Before: fc counted orphans, burn/t2deck/t2cdeck dropped auction cards, and
// createdAt ties were unordered - each skewed the number differently.
async function getNumberedCollection(jid) {
  const owned = await UserCard.find({
    ...(await ownerOf(jid)), inMainDeck: false, inCustomDeck: false, forSale: false,
  }).sort({ createdAt: 1, _id: 1 });
  return owned.filter((o) => CARD_INDEX()[o.cardId]);
}

// ── Config ───────────────────────────────────────────────────────────────────
const botConfig  = require('../../../../botConfig');
const ZENI       = () => botConfig.getCurrency().symbol;
const P          = () => botConfig.getPrefix().toLowerCase();

// ═══════════════════════════════════════════════════════════════════════════
//  SECTION 1 - CONSTANTS & TABLES
// ═══════════════════════════════════════════════════════════════════════════

const CARDS_DB_PATH = path.join(__dirname, '..', '..', '..', 'data', 'cards_data.json');
const BASE_MAX   = { '1': 500, '2': 300, '3': 150, '4': 80, '5': 20, '6': 5, 'S': 1, 'E': 1000 };
const BASE_PRICE = { '1': 10,  '2': 25,  '3': 60, '4': 150, '5': 400, '6': 1200, 'S': 9999, 'E': 500 };

const TIER_STARS = {
  '1': '✦', '2': '✦✦', '3': '✦✦✦',
  '4': '✦✦✦✦', '5': '✦✦✦✦✦', '6': '❖❖❖❖❖❖', 'S': '👑', 'E': '🎁'
};

const TIER_LABEL = {
  '1': 'TIER  I',  '2': 'TIER  II',  '3': 'TIER  III',
  '4': 'TIER  IV', '5': 'TIER  V',   '6': 'TIER  VI',  'S': 'TIER  S', 'E': 'EVENT'
};

// 💡 OWNER 2026-10-28 v3 (Mellow): GUARANTEED tier-keyed payouts — no RNG.
// "tier 2 is always 2, tier 4 is always 5" — a token-bearing claim pays its
// card tier's row, always. Two tables, toggleable PER GROUP by mods via
// `.j event rate low|high` (owner: "a command so that I can turn it on in
// specific gcs"); default everywhere = low.
//   low  (v5, 10-30 +1 each): T1→3 T2→5 T3→7 T4→11 T5→17 (T6/S/E ride the cap = 17)
//   high (v1 "old high"): T1→5 T2→10 T3→15 T4→20 T5→25 T6→30, S/E→35
// 💡 OWNER 2026-10-29 v4 (Mellow): "Double the minimum token spawns so the
// tier 5 is now 16 not 8, 1 now 2 yada yada" — every low row doubled.
// 💡 OWNER 2026-10-30 v5 (Mellow): "increase the event rate low by 1 tokens
// each, so if it was 2 it's 3 now" — every low row +1.
const TOKEN_PAY_LOW  = { '1': 3, '2': 5, '3': 7, '4': 11, '5': 17, '6': 17, 'S': 17, 'E': 17 };
const TOKEN_PAY_HIGH = { '1': 5, '2': 10, '3': 15, '4': 20, '5': 25, '6': 30, 'S': 35, 'E': 35 };
const TOKEN_RATE_MODES = { low: TOKEN_PAY_LOW, high: TOKEN_PAY_HIGH };

// Per-GC rate mode ('low' | 'high'), persisted in System key token_rate_modes
// so it survives restarts. Missing group = 'low' (v3 default).
const _tokenRateModes = new Map(); // chatJid -> 'low' | 'high'

function getTokenRateMode(chatJid) {
  return _tokenRateModes.get(chatJid) || 'low';
}

function tokenPayFor(chatJid, tier) {
  const _table = TOKEN_RATE_MODES[getTokenRateMode(chatJid)] || TOKEN_PAY_LOW;
  const _amt = _table[String(tier)];
  if (_amt != null) return _amt;
  return _table['1']; // unknown tier fallback — never NaN into the economy
}

async function loadTokenRateModes() {
  try {
    const doc = await System.findOne({ key: 'token_rate_modes' }).lean();
    _tokenRateModes.clear();
    if (doc && doc.value && doc.value.modes) {
      for (const [jid, mode] of Object.entries(doc.value.modes)) {
        if (mode === 'high' || mode === 'low') _tokenRateModes.set(jid, mode);
      }
    }
    const _hi = [..._tokenRateModes.values()].filter(m => m === 'high').length;
    console.log(`[cardSystem] token rate modes loaded: ${_tokenRateModes.size} group(s) pinned (${_hi} high, rest default low)`);
  } catch (e) { console.error('[cardSystem] loadTokenRateModes failed:', e.message); }
}

async function setTokenRateMode(chatJid, mode) {
  if (mode !== 'low' && mode !== 'high') return { success: false, message: '❌ Mode must be `low` or `high`.' };
  _tokenRateModes.set(chatJid, mode);
  try {
    await System.findOneAndUpdate(
      { key: 'token_rate_modes' },
      { $set: { value: { modes: Object.fromEntries(_tokenRateModes) } } },
      { upsert: true }
    );
  } catch (e) {
    console.error('[cardSystem] setTokenRateMode persist failed:', e.message);
    return { success: false, message: '⚠️ Mode applied in memory but the save failed — it may revert on restart.' };
  }
  const _tbl = TOKEN_RATE_MODES[mode];
  const _rows = ['1', '2', '3', '4', '5', '6', 'S', 'E']
    .map(t => `${TIER_LABEL[t] ? TIER_LABEL[t].replace(/\s+/g, ' ').trim() : 'T' + t} → ${_tbl[t]}`).join(' · ');
  return {
    success: true,
    message: `🎫 *Token drops: ${mode.toUpperCase()}* for this group\n\n${_rows}\n\nPayouts are guaranteed per card tier (no RNG). _Saves across restarts._`,
  };
}

// 💡 Default tier spawn weights. Can be overridden per-bot via .g spawnset tier.
// Weights are relative (not percentages). The system normalizes them.
// T5 and T6 have separate "per-interval chance" gates that fire BEFORE
// the weighted pool - if the gate passes, that tier is selected directly.
// S and E tiers are disabled by default (weight=0, no per-interval gate).
// Owners can enable them with: .g spawnset tier S 5
const DEFAULT_SPAWN_WEIGHTS = {
  '1': 20,
  '2': 15,
  '3': 10,
  '4':  8,
  '5':  0,  // controlled by T5_PER_INTERVAL gate by default
  '6':  0,  // controlled by T6_PER_INTERVAL gate by default
  'S':  0,  // disabled by default - enable with .g spawnset tier S <weight>
  'E':  0,  // disabled by default - event cards, enable with .g spawnset tier E <weight>
};

const DEFAULT_T5_CHANCE = 1 / 144;  // ~0.7% per spawn
const DEFAULT_T6_CHANCE = 1 / 672;  // ~0.15% per spawn
const DEFAULT_S_CHANCE  = 0;        // disabled by default
const DEFAULT_E_CHANCE  = 0;        // disabled by default
const CLAIM_WINDOW_MS = 30 * 60 * 1000; 
const MAIN_DECK_SIZE = 12;

// ═══════════════════════════════════════════════════════════════════════════
//  SECTION 2 - RUNTIME STATE (Multi-Tenant)
// ═══════════════════════════════════════════════════════════════════════════

const instances = new Map();

// 2026-12-06 (owner: "when someone gets an event card, update the 3 or is it 4
// gcs we did whatever the Xmas something in ... add an animation with the card
// too, tag all silently, don't add any text telling people you tagged, basically
// show someone won the card with an animation to go along with it"): every
// wheel win of an EVENT card (Tier 5 / Tier 6 / legendary pull) is broadcast to
// the OTHER card-active groups. Each target gets the same wheel clip + result
// caption, and every group member rides in the mentions array — the silent tag:
// everyone gets pinged while the caption text itself never shows tag wording.
// The winner's own group is skipped — it already saw the live clip + result.
async function broadcastSpinWin({ chatId, senderJid, cap, mp4, card, winnerName, legendary }) {
  // 🎉 the cross-GC announcement is a CELEBRATION clip (confetti, fireworks, the won card), not the spinning wheel again;
  // the wheel clip stays as the fallback if the celebration can't render
  try { if (card) mp4 = await require('./winCelebration').renderWinClip({ card, winnerName, legendary: !!legendary }) || mp4; } catch (e) { console.error('[spin] celebration render failed, using wheel clip:', e && e.message); }
  const inst = getInst();
  const sock = inst.sock_ref;
  if (!sock || typeof sock.groupMetadata !== 'function') return;
  const targets = Array.from(inst.activeGroups || []).filter((gid) => gid && gid !== chatId);
  if (!targets.length) return;
  for (const gid of targets) {
    try {
      let mentions;
      try {
        const meta = await sock.groupMetadata(gid);
        const members = (meta && meta.participants ? meta.participants : [])
          .map((p) => p.id).filter(Boolean);
        mentions = Array.from(new Set([senderJid, ...members]));
      } catch (metaErr) {
        // 2026-12-06: lid-form group JIDs reject the group-metadata query
        // ("missing <group> node") — deliver the announcement without the
        // silent tag rather than dropping the group entirely.
        console.log(`[spin] event win broadcast: no group metadata for ${gid} (${metaErr && metaErr.message}) — sending without silent tag`);
      }
      const payload = mentions ? { mentions } : {};
      if (mp4) {
        payload.video = mp4;
        payload.gifPlayback = true;
        payload.mimetype = 'video/mp4';
        payload.caption = cap;
      } else {
        payload.text = cap;
      }
      await sock.sendMessage(gid, payload);
      console.log(`[spin] event win broadcast -> ${gid} (${mentions ? mentions.length + ' silent mentions' : 'no tag'}${mp4 ? ', wheel clip' : ', text-only'})`);
      await new Promise((r) => setTimeout(r, 800));
    } catch (e) {
      console.error(`[spin] event win broadcast failed for ${gid}:`, e && e.message);
    }
  }
}

// 2026-12-06 (owner: "make sure it sends for the last card the one [won]
// earlier. it should send that once immediately on boot so that they know
// someone has won something for now"): backlog catch-up for event-card wins
// that happened while the live broadcast was not yet running. A queued
// systems doc spin_win_catchup { jid, cardId, legendary } is announced to ALL
// card-active groups (wheel clip + caption, silent all-tag) exactly once,
// then the doc is deleted — the queue only ever carries backlog; normal wins
// announce live via broadcastSpinWin and never queue.
async function spinWinBootCatchup() {
  try {
    const doc = await System.findOne({ key: 'spin_win_catchup' }).lean();
    const q = doc && doc.value;
    if (!q || !q.jid || !q.cardId) return;
    const inst = getInst();
    const sock = inst.sock_ref;
    if (!sock || typeof sock.groupMetadata !== 'function') return;
    const card = CARD_INDEX()[q.cardId];
    if (!card) {
      console.error('[spin] catch-up: card missing from index:', q.cardId);
      await System.deleteOne({ key: 'spin_win_catchup' });
      return;
    }
    const name = economy.getDisplayName(q.jid);
    const tier = card.tier;
    const head = q.legendary ? '🌈 *LEGENDARY UNLOCKED*' : (tier === '6' ? '🎰👑 *JACKPOT — TIER 6!*' : '🎰✨ *TIER 5 PULL!*');
    const cap = `${head}\n\n@${name} won *${card.cardName}*\n📺 _${card.animeName}_\n\n📦 _Fresh from the Krismasuu wheel_`;
    let mp4 = null;
    try { mp4 = await require('./winCelebration').renderWinClip({ card, winnerName: name, legendary: !!q.legendary }); } catch (e) { /* fall back to the wheel clip */ }
    if (!mp4) { try { mp4 = await spinEvent.render({ card, legendary: !!q.legendary }, CARD_INDEX()); } catch (e) { /* text-only fallback */ } }
    const targets = Array.from(inst.activeGroups || []).filter(Boolean);
    for (const gid of targets) {
      try {
        let mentions;
        try {
          const meta = await sock.groupMetadata(gid);
          const members = (meta && meta.participants ? meta.participants : []).map((p) => p.id).filter(Boolean);
          mentions = Array.from(new Set([q.jid, ...members]));
        } catch (metaErr) {
          console.log(`[spin] catch-up: no group metadata for ${gid} (${metaErr && metaErr.message}) — sending without silent tag`);
        }
        const payload = mentions ? { mentions } : {};
        if (mp4) { payload.video = mp4; payload.gifPlayback = true; payload.mimetype = 'video/mp4'; payload.caption = cap; }
        else payload.text = cap;
        await sock.sendMessage(gid, payload);
        console.log(`[spin] catch-up win broadcast -> ${gid} (${mentions ? mentions.length + ' silent mentions' : 'no tag'}${mp4 ? ', wheel clip' : ', text-only'})`);
        await new Promise((r) => setTimeout(r, 800));
      } catch (e) {
        console.error(`[spin] catch-up broadcast failed for ${gid}:`, e && e.message);
      }
    }
    await System.deleteOne({ key: 'spin_win_catchup' });
    console.log('[spin] catch-up queue drained (fired once)');
  } catch (e) {
    console.error('[spin] catch-up error:', e && e.message);
  }
}

function getInst() {
  const id = botConfig.getBotId();
  if (!instances.has(id)) {
    instances.set(id, {
      botId:         id, // 💡 2026-08-31: needed by rebuildSpawnTimersForInstance when rebuilding OTHER bots' timers
      sock_ref:      null,
      activeGroups:  new Set(),
      spawnTimer:    null,
      ownerJid:      null,
      adminJids:     new Set(),
      modJids:       new Set(),
      activeSpawns:  new Map(),
      pendingBurns:  new Map(),
      ALL_CARDS:     [],
      CARD_INDEX:    {},
      CARDS_BY_TIER: {},
      // 💡 TOKEN EVENT STATE
      tokenEventActive: false,     // toggled via .g event start/stop
      tokenEventStart: 0,          // timestamp event started
      tokenEventMode: 'shop',
      // 💡 TOKEN RATES (2026-10-08 requirements doc; rate retuned 2026-10-23):
      //   - Spawn-based: 1 token per 2 cards spawned, PER GROUP (independent
      //     counters - activity in one group never affects another group's
      //     progression). Owner 2026-10-23: "tokens guaranteed with every 2
      //     cards that spawn" — was 1 per 10 (which replaced every-3rd + 25% RNG).
      //   - Command-based (hidden): 1 token per 15 eligible player commands
      //     (claim excluded). Per-user counter.
      tokenSpawnCounters: new Map(),  // groupJid -> spawn count since last token
      tokenCmdCounters:   new Map(),  // userJid  -> eligible command count since last token
      // Legacy global counter (no longer used - kept so old snapshots don't crash)
      spawnCounter: 0,
      // 💡 TIER SPAWN CONFIG - per-bot configurable tier weights + chances.
      // Loaded from DB on init, overridden via .g spawnset tier.
      tierWeights: { ...DEFAULT_SPAWN_WEIGHTS },
      tierChances: {
        '5': DEFAULT_T5_CHANCE,
        '6': DEFAULT_T6_CHANCE,
        'S': DEFAULT_S_CHANCE,
        'E': DEFAULT_E_CHANCE,
      },
      // 💡 PHASE 7 FIX 2026-08-30: random spawn interval - pick a random delay
      // in [min, max] for each fire instead of a fixed interval.
      // Backward compat: spawnIntervalMs is still read in places that expect a single value;
      // it's kept at the max value for legacy code paths.
      // 💡 2026-10-08: beta spawn-rate reset to 30 min = 2 cards/hour (§6).
      // 💡 2026-10-21: raised to 12 min = 5 cards/hour (Mellow's request).
      // 💡 OWNER 2026-12-05 (Mellow): default 10-30 min random per GC; the
      // persisted DB value (card_spawn_interval_global) overrides on load.
      spawnIntervalMinMs: 10 * 60 * 1000,
      spawnIntervalMaxMs: 30 * 60 * 1000,
      spawnIntervalMs: 30 * 60 * 1000,  // legacy alias = max (for old code that reads this)
      // 💡 ESHOP DECK STATE
      eshopDeck: new Array(16).fill(null), // 16 slots, each null or { cardId, cardName, imageUrl, tier, anime, price }
      // 💡 PERF 2026-07-27: per-user render mode cache (hybrid vs static).
      // Avoids hitting MongoDB on every .jk coll / .jk deck invocation.
      // Key: userId (normalized phone@... JID), Value: 'hybrid' | 'static'
      userRenderModes: new Map(),
      // 💡 HIDDEN CARD SETS (2026-10-25, Mellow): sets that never spawn or
      // surface anywhere until a group opts in via .j hiddenset <set> on.
      // Per-group state is persisted in System key card_hidden_sets and
      // cached here. Cards carry hidden:true (+ hiddenSet:'<name>'); cards
      // still missing artwork carry artPending:true and stay invisible
      // everywhere so no surface can ever render a broken image.
      hiddenSetChats: new Map(), // groupJid -> Set<setName>
      HIDDEN_SET_INDEX: {},      // setName -> [cardId, ...]
    });
  }
  return instances.get(id);
}

const ALL_CARDS     = () => getInst().ALL_CARDS;
const CARD_INDEX    = () => getInst().CARD_INDEX;
const CARDS_BY_TIER = () => getInst().CARDS_BY_TIER;

// 💡 Helper: identify event cards by ID prefix (E-XXXXX).
// Event cards now have real tiers (1-6, S) extracted from shoob.gg,
// so we can't rely on tier === 'E' anymore. The ID prefix 'E-' is
// the reliable way to identify event cards.
function isEventCard(card) {
  return card && card.id && String(card.id).startsWith('E-');
}

// ── HIDDEN CARD SETS (2026-10-25, Mellow) ────────────────────────────────
// Some cards must never spawn or surface anywhere until a GROUP opts in
// via .j hiddenset <set> on. Visibility is per-group-chat; the toggle
// state lives in Mongo (System key card_hidden_sets), cached in
// inst.hiddenSetChats. Non-group contexts (DMs, global listings) never
// see hidden cards.
function hiddenSetsForGroup(groupJid) {
  return (groupJid && getInst().hiddenSetChats.get(groupJid)) || null;
}

// 💡 opts.discovery (2026-10-25, Mellow round 2): discovery surfaces (name
// search, series listing, info lookup) in a chat that opted IN may BROWSE
// artPending cards — they render with the committed art_pending.png
// placeholder, so nothing breaks. Spawns always block artPending (the spawn
// canvas needs real art). Without opts.discovery the old strict rule holds:
// artPending = invisible everywhere.
function cardBlockedForGroup(card, groupJid, opts = {}) {
  if (!card || !card.hidden) return false;
  const sets = groupJid && getInst().hiddenSetChats.get(groupJid);
  const optedIn = !!(card.hiddenSet && sets && sets.size && sets.has(card.hiddenSet));
  if (card.artPending) return !(opts.discovery && optedIn);
  if (!optedIn) return true;
  return false;
}

// Filtered catalog view for one chat. Use this anywhere players can
// DISCOVER cards (spawn rolls, searches, listings). Direct-ID paths
// (claim) intentionally bypass this so enabled groups can claim spawns.
function visibleCardsFor(groupJid) {
  const cards = ALL_CARDS() || [];
  return cards.filter(c => !cardBlockedForGroup(c, groupJid, { discovery: true }));
}

// 💡 ART PENDING placeholder (2026-10-25, Mellow round 2): hidden-set cards
// without artwork render this committed PNG on discovery surfaces instead of
// trying to fetch an empty URL (which used to mean "invisible everywhere").
const ART_PENDING_PATH = path.join(__dirname, '..', '..', '..', 'data', 'art_pending.png');
let _artPendingBuf = null;
function artPendingImage() {
  if (_artPendingBuf !== null) return _artPendingBuf;
  try { _artPendingBuf = fs.readFileSync(ART_PENDING_PATH); }
  catch (e) { _artPendingBuf = false; }
  return _artPendingBuf;
}

// 💡 FIX 2026-09-11: single source of truth for "is this card animated".
// Tier 6/S and event cards are animated by convention, but ANY card whose
// imageUrl points at a .gif/.webp/.webm is animated too - new drops can
// attach animated assets to lower tiers (owners report animated 5-star
// cards). Used by grid flagging AND every single-card view so the two
// paths can never disagree again.
const ANIMATED_URL_RE = /\.(gif|webp|webm)(\?|$)/i;
function isAnimatedCard(card) {
  if (!card) return false;
  return String(card.tier) === '6' || String(card.tier) === 'S' || isEventCard(card) ||
    ANIMATED_URL_RE.test(String(card.imageUrl || ''));
}

// 💡 Helper: escape regex special characters in a deck name before using it
// in `new RegExp(...)`. Without this, deck names like "Best (Girls)" or
// "S+ Tiers" throw SyntaxError or silently fail to match.
// Used by: cmdCDeck, cmdCDeckRemove, cmdEShopDeckTrading(sell),
//          cmdRenameDeck, cmdDeleteDeck.
function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 💡 FIX 2026-10-08 (vanishing cards / broken gifts): mentions were used RAW
// as ownership identities. WhatsApp group mentions arrive as @lid JIDs while
// some long-time players' economy accounts (and cards) live under
// <phone>@s.whatsapp.net - and vice versa. A raw-mention transfer wrote the
// card to the WRONG identity: the sender lost it, the recipient never saw it
// (154 stranded cards found in the live DB audit). Every mention that is used
// as an ownership/roster key MUST go through lidResolver.resolveJid(), which
// picks the identity the economy DB actually knows (lid first, then phone,
// with bidirectional mapping). Never blind-swap here - an unmapped swap would
// mint a THIRD identity nothing knows about.
function resolveMentionJid(jid) {
  if (!jid) return jid;
  try {
    const lidResolver = require('../../../utils/lidResolver');
    const resolved = lidResolver.resolveJid(jid);
    if (resolved) return resolved;
  } catch (e) { /* resolver unavailable - fall through */ }
  return jid;
}

// 💡 FIX 2026-10-08 (owner report: "tagging is broken - you can @ but it's
// also supposed to work when you mention/quote or reply to a message").
// Target selection must accept BOTH tag shapes:
//   * @mention            -> contextInfo.mentionedJid[0]
//   * reply/quote         -> contextInfo.participant (the quoted msg's author,
//                            often as a @lid - run through resolveMentionJid)
// Mentions win when both are present. Replying to one of the BOT's own
// messages must NOT target the bot - treated as "no tag" so the command
// falls through to its usage error. Scans every common message shape, not
// just extendedTextMessage (photo/sticker replies carry their own contextInfo).
function getTaggedJid(m) {
  const msg = m?.message || {};
  const ctx = msg.extendedTextMessage?.contextInfo
    || msg.imageMessage?.contextInfo
    || msg.videoMessage?.contextInfo
    || msg.documentMessage?.contextInfo
    || msg.stickerMessage?.contextInfo
    || null;
  const mentioned = ctx?.mentionedJid || [];
  if (mentioned.length > 0 && mentioned[0]) return mentioned[0];
  const participant = ctx?.participant;
  if (!participant) return null;
  try {
    const botUser = getInst()?.sock_ref?.user || {};
    const norm = (j) => String(j || '').split('@')[0].split(':')[0];
    const botIds = [botUser.id, botUser.lid].filter(Boolean).map(norm);
    if (botIds.length && botIds.includes(norm(participant))) return null;
  } catch (e) { /* bot identity unavailable - keep the participant */ }
  return participant;
}

// 💡 Helper: get all event cards (by ID prefix, not tier)
function getEventCards() {
  return ALL_CARDS().filter(c => isEventCard(c));
}

function loadCardsDB() {
  const inst = getInst();
  try {
    const raw     = JSON.parse(fs.readFileSync(CARDS_DB_PATH, 'utf8'));
    let cards     = Array.isArray(raw.cards) ? raw.cards : Object.values(raw.cards);

    // 💡 34f GUARD: 'Card back' entries are unrevealed placeholder slots scraped
    // from shoob.gg. If a future miner merge re-adds them (placeholder listed
    // before the real card is revealed), never let them into the pool - a
    // spawn titled "Card back" looks broken to players. Log loudly so the
    // dataset gets refreshed with the revealed names instead.
    const isPlaceholderName = (n) => String(n || '').trim().toLowerCase().replace(/[-_]/g, ' ') === 'card back';
    const ph = cards.filter(c => isPlaceholderName(c.cardName));
    if (ph.length > 0) {
      console.warn(`[CardSystem][${botConfig.getBotId()}] WARNING: ${ph.length} unrevealed 'Card back' placeholder cards in cards_data.json - excluded from pool (${ph.map(c => c.id).join(', ')})`);
      cards = cards.filter(c => !isPlaceholderName(c.cardName));
    }

    inst.ALL_CARDS     = cards;
    inst.CARD_INDEX    = {};
    inst.CARDS_BY_TIER = {};
    inst.EVENT_CARDS   = []; // 💡 Event cards by ID prefix (E-XXXXX)
    
    for (const card of inst.ALL_CARDS) {
      inst.CARD_INDEX[card.id] = card;
      const t = String(card.tier);
      if (!inst.CARDS_BY_TIER[t]) inst.CARDS_BY_TIER[t] = [];
      inst.CARDS_BY_TIER[t].push(card);
      // 💡 Track event cards by ID prefix
      if (isEventCard(card)) {
        inst.EVENT_CARDS.push(card);
      }
    }
    // 💡 HIDDEN SETS: index hidden cards per set for .j hiddenset status
    inst.HIDDEN_SET_INDEX = {};
    for (const card of inst.ALL_CARDS) {
      if (card.hidden) {
        const s = card.hiddenSet || 'default';
        if (!inst.HIDDEN_SET_INDEX[s]) inst.HIDDEN_SET_INDEX[s] = [];
        inst.HIDDEN_SET_INDEX[s].push(card.id);
      }
    }
    const _hTotal = Object.values(inst.HIDDEN_SET_INDEX).reduce((n, a) => n + a.length, 0);
    if (_hTotal) {
      console.log(`[CardSystem][${botConfig.getBotId()}] Hidden sets: ${_hTotal} card(s) across ${Object.keys(inst.HIDDEN_SET_INDEX).length} set(s): ${Object.keys(inst.HIDDEN_SET_INDEX).join(', ')}`);
    }
    console.log(`[CardSystem][${botConfig.getBotId()}] Loaded ${inst.ALL_CARDS.length} cards across ${Object.keys(inst.CARDS_BY_TIER).length} tiers (${inst.EVENT_CARDS.length} event cards).`);
  } catch (e) {
    console.error('[CardSystem] Failed to load cards_data.json:', e.message);
  }
}

async function saveActiveGroups() {
  const inst = getInst();
  const id = botConfig.getBotId();
  await System.findOneAndUpdate(
    { key: `card_active_groups_${id}` },
    { value: Array.from(inst.activeGroups) },
    { upsert: true, returnDocument: 'after' }
  );
}

async function saveRoles() {
  const inst = getInst();
  const id = botConfig.getBotId();
  await System.findOneAndUpdate(
    { key: `card_roles_${id}` },
    { value: { admins: Array.from(inst.adminJids), mods: Array.from(inst.modJids) } },
    { upsert: true, returnDocument: 'after' }
  );
}

async function loadActiveGroups() {
  const inst = getInst();
  const id = botConfig.getBotId();
  const data = await System.findOne({ key: `card_active_groups_${id}` });
  if (data && Array.isArray(data.value)) {
    inst.activeGroups = new Set(data.value);
    if (inst.activeGroups.size > 0) ensureTimerRunning();
  }
}

async function loadRoles() {
  const inst = getInst();
  const id = botConfig.getBotId();
  const data = await System.findOne({ key: `card_roles_${id}` });
  if (data && data.value) {
    if (Array.isArray(data.value.admins)) data.value.admins.forEach(j => inst.adminJids.add(j));
    if (Array.isArray(data.value.mods)) data.value.mods.forEach(j => inst.modJids.add(j));
  }
}

// 💡 FIX 2026-08-31: shared per-instance timer (re)builder. Works for ANY
// instance (not just the current getInst()) so cross-bot sync can rebuild
// other bots' timers instead of clearing them and leaving them dead.
function rebuildSpawnTimersForInstance(inst) {
  if (!inst) return;
  if (inst.perGroupTimers) {
    for (const [gid, timer] of inst.perGroupTimers) clearTimeout(timer);
    inst.perGroupTimers.clear();
  } else {
    inst.perGroupTimers = new Map();
  }
  if (inst.activeGroups.size === 0) {
    inst.spawnTimer = null;
    return;
  }

  const minMs = inst.spawnIntervalMinMs || (10 * 60 * 1000);
  const maxMs = inst.spawnIntervalMaxMs || (30 * 60 * 1000);

  // 💡 FIX 2026-08-31 (stale closure): read the interval LIVE from `inst` at
  // every fire instead of closing over minMs/maxMs - a running timer chain
  // now adopts new spawnset values on the next fire.
  const randomDelay = () => {
    const lo = inst.spawnIntervalMinMs || (10 * 60 * 1000);
    const hi = inst.spawnIntervalMaxMs || (30 * 60 * 1000);
    if (lo === hi) return lo;
    return Math.floor(Math.random() * (hi - lo + 1)) + lo;
  };

  for (const gid of inst.activeGroups) {
    if (inst.perGroupTimers.has(gid)) continue; // already has a timer

    // Random initial delay in [0, maxMs) so groups desync on first fire.
    const initialDelay = Math.floor(Math.random() * maxMs);

    const scheduleNext = (delay) => {
      const timer = setTimeout(() => {
        if (!inst.activeGroups.has(gid)) {
          inst.perGroupTimers.delete(gid);
          return;
        }
        // 💡 FIX 2026-08-31: catch async failures - doSpawn hits Mongo
        // (getOrInitStat/stat.save); an unhandled rejection from a timer
        // callback kills the process on Node >=15. The chain must ALSO
        // continue scheduling on failure or the group goes spawn-dead.
        Promise.resolve(doSpawn(null, null, false, gid)).catch((spawnErr) => {
          console.error(`[CardSystem] timer doSpawn failed for ${gid}:`, spawnErr?.message || spawnErr);
        });
        // Schedule the next fire at a fresh random delay
        scheduleNext(randomDelay());
      }, delay);
      inst.perGroupTimers.set(gid, timer);
    };
    scheduleNext(initialDelay);
  }

  // Keep a dummy spawnTimer reference so the old `if (inst.spawnTimer)` check works
  inst.spawnTimer = true;
  console.log(`[CardSystem][${inst.botId || botConfig.getBotId()}] Per-group spawn timers started: ${inst.perGroupTimers.size} groups, interval=random ${Math.round(minMs/60000)}-${Math.round(maxMs/60000)}min (staggered first-fire)`);
}

function ensureTimerRunning() {
  const inst = getInst();
  // 💡 FIX 2026-08-31: NO early return on `inst.spawnTimer` - that boolean
  // gate made ensureTimerRunning a one-shot: groups enabled AFTER the first
  // call never received a per-group timer (one immediate spawn, then silence
  // until restart). The per-group loop below is idempotent (line: `if
  // (perGroupTimers.has(gid)) continue`), so calling this repeatedly is safe.
  if (inst.activeGroups.size === 0) return;
  if (!inst.perGroupTimers) inst.perGroupTimers = new Map();
  if (inst.spawnTimer && inst.perGroupTimers.size >= inst.activeGroups.size) {
    // Every active group already has a timer - nothing to do.
    return;
  }

  // 💡 FIX §8: per-group spawn timers instead of a single shared timer.
  // Previously, one timer rotated through groups, so each group only got
  // a spawn every interval × numberOfGroups. Now each group gets its own
  // independent timer at the configured interval.
  //
  // 💡 FIX (Item #13 - "card spawn hive mind"): stagger the first spawn
  // for each group by a random offset within the interval, so groups
  // don't all spawn at the same wall-clock minute.
  // 💡 PHASE 7 FIX 2026-08-30: random spawn delay - pick a random delay
  // in [spawnIntervalMinMs, spawnIntervalMaxMs] for each fire.
  // NOTE: rebuild clears + recreates chains only when at least one group
  // is missing a timer (checked above), so a fully-timered instance is
  // left untouched and keeps its stagger clock.
  rebuildSpawnTimersForInstance(inst);
}

// 💡 Restart the spawn timer with a new interval. Called by .g spawnset.
// Clears the existing timer and re-creates it with the new interval.
function restartSpawnTimer() {
  const inst = getInst();
  rebuildSpawnTimersForInstance(inst);
}

// 💡 PHASE 7 FIX 2026-08-30: setSpawnInterval supports range syntax (min-max).
// Three call modes:
//   setSpawnInterval(20)              → sets both min=max=20 (backward compat)
//   setSpawnInterval('15-30')        → random within 15-30 min (string with dash)
//   setSpawnInterval(15, 30)          → random within 15-30 min (two args)
// Persists { min, max } to card_spawn_interval_global. Backward-compat: if old
// single-number value exists in DB, loadSpawnInterval migrates it to { min: x, max: x }.
// Returns { success, message }.
async function setSpawnInterval(minutesOrRange, callerJid, isOwner, maxMinutes) {
  const inst = getInst();
  if (!isOwner) {
    return { success: false, message: '❌ Only moderators and above can change the spawn interval.' };
  }
  // Parse the input: support "20", "15-30", 20 (number), or two args (15, 30)
  let minMins, maxMins;
  if (typeof minutesOrRange === 'string' && minutesOrRange.includes('-')) {
    const parts = minutesOrRange.split('-').map(s => Number(s.trim()));
    if (parts.length !== 2 || parts.some(n => !Number.isFinite(n) || n < 1 || n > 1440)) {
      return { success: false, message: '❌ Invalid range. Use `<min>-<max>` where both are between 1 and 1440 minutes.\nExample: `15-30` for random 15-30 min intervals.' };
    }
    [minMins, maxMins] = parts;
  } else {
    minMins = Number(minutesOrRange);
    maxMins = maxMinutes !== undefined ? Number(maxMinutes) : minMins;
  }
  if (!Number.isFinite(minMins) || minMins < 1 || minMins > 1440
      || !Number.isFinite(maxMins) || maxMins < 1 || maxMins > 1440) {
    return { success: false, message: '❌ Invalid interval. Use a number between 1 and 1440 minutes (24 hours), or `<min>-<max>` for a random range.\nExample: `20` (fixed) or `15-30` (random range)' };
  }
  if (minMins > maxMins) {
    // Swap so min <= max (don't reject - user may have typed them backwards)
    [minMins, maxMins] = [maxMins, minMins];
  }
  inst.spawnIntervalMinMs = minMins * 60 * 1000;
  inst.spawnIntervalMaxMs = maxMins * 60 * 1000;
  inst.spawnIntervalMs = inst.spawnIntervalMaxMs;  // legacy alias = max
  // 💡 P3 (2026-08-16): Cross-bot sync - persist spawn interval GLOBALLY
  // (not per-bot). All bot instances read the same key, so setting it on
  // one bot applies to all. Was: card_spawn_interval_<botId>. Now: card_spawn_interval_global.
  try {
    // 💡 PHASE 7 FIX 2026-08-30: persist {min, max} object (was single number)
    await System.findOneAndUpdate(
      { key: `card_spawn_interval_global` },
      { value: { min: inst.spawnIntervalMinMs, max: inst.spawnIntervalMaxMs } },
      { upsert: true }
    );
    // 💡 Sync to ALL running bot instances in this process
    for (const [botId, otherInst] of instances) {
      if (botId !== botConfig.getBotId()) {
        otherInst.spawnIntervalMs = inst.spawnIntervalMs;
        otherInst.spawnIntervalMinMs = inst.spawnIntervalMinMs;
        otherInst.spawnIntervalMaxMs = inst.spawnIntervalMaxMs;
        // 💡 FIX 2026-08-31: previously this CLEARED the other bot's
        // per-group timers but never re-created them ("can't switch botId"),
        // and their `spawnTimer` stayed `true` so ensureTimerRunning
        // early-returned forever - every other bot went spawn-dead until
        // process restart. rebuildSpawnTimersForInstance() takes the inst
        // directly (no getInst()/ALS dependency), so we can now properly
        // rebuild their timers with the new interval.
        if (otherInst.activeGroups.size > 0) {
          rebuildSpawnTimersForInstance(otherInst);
        }
      }
    }
  } catch (e) {
    console.error('[CardSystem] Failed to persist spawn interval:', e.message);
    return { success: false, message: `⚠️ Interval set in memory but failed to persist: ${e.message}` };
  }
  // Restart timer if it's running
  if (inst.activeGroups.size > 0) {
    restartSpawnTimer();
  }
  // 💡 PHASE 7 FIX 2026-08-30: message uses min/max + isRandom
  const intervalLabel = minMins === maxMins ? `${minMins} minutes` : `${minMins}-${maxMins} minutes (random)`;
  const avgMinutes = (minMins + maxMins) / 2;
  const spawnsPerHour = Math.round(60 / avgMinutes * 10) / 10;
  // 💡 2026-10-30 v6: event-scoped — while an event runs EVERY spawn pays,
  // so token drops/hour == spawns/hour; outside events the rate is zero.
  const tokensPerHour = spawnsPerHour;
  return {
    success: true,
    message: `✅ Spawn interval set to *${intervalLabel}* for ${botConfig.getBotId()}.

📊 Approximate rates (based on avg ${avgMinutes} min):
• ${spawnsPerHour} spawns/hour
• ~${tokensPerHour} token drops/hour per group while an event is ACTIVE (every card pays) — zero outside events

_Interval persists across bot restarts._`
  };
}

// 💡 Get current spawn interval info for display.
// 💡 PHASE 7 FIX 2026-08-30: getSpawnIntervalInfo returns min/max + isRandom
function getSpawnIntervalInfo() {
  const inst = getInst();
  const minMs = inst.spawnIntervalMinMs || (10 * 60 * 1000);
  const maxMs = inst.spawnIntervalMaxMs || (30 * 60 * 1000);
  const ms = maxMs;  // legacy
  const minMinutes = Math.round(minMs / 60000);
  const maxMinutes = Math.round(maxMs / 60000);
  const isRandom = minMs !== maxMs;
  // Average rate based on midpoint of range
  const avgMinutes = (minMinutes + maxMinutes) / 2;
  const spawnsPerHour = Math.round(60 / avgMinutes * 10) / 10;
  // 💡 2026-10-30 v6: event-scoped — every spawn pays during events.
  const tokensPerHour = spawnsPerHour;
  return {
    minutes: maxMinutes,  // legacy field (kept for backward compat)
    minMinutes,
    maxMinutes,
    isRandom,
    ms,
    minMs,
    maxMs,
    spawnsPerHour,
    tokensPerHour,
    activeGroups: inst.activeGroups.size,
    timerRunning: !!inst.spawnTimer,
  };
}

// 💡 Load persisted spawn interval from System collection on startup.
// 💡 P3 (2026-08-16): Reads GLOBAL key (card_spawn_interval_global) so all
// bot instances share the same spawn interval. Falls back to per-bot key
// for backward compatibility (if global doesn't exist yet).
async function loadSpawnInterval() {
  const inst = getInst();
  try {
    // Try global key first
    let doc = await System.findOne({ key: `card_spawn_interval_global` });
    if (!doc) {
      // Backward compat: fall back to per-bot key, then migrate to global
      doc = await System.findOne({ key: `card_spawn_interval_${botConfig.getBotId()}` });
      if (doc) {
        // Migrate to global
        await System.findOneAndUpdate(
          { key: `card_spawn_interval_global` },
          { value: doc.value },
          { upsert: true }
        );
        console.log(`[CardSystem][${botConfig.getBotId()}] Migrated spawn interval to global key`);
      }
    }
    // 💡 PHASE 7 FIX 2026-08-30: loadSpawnInterval handles both formats
    if (doc) {
      if (doc.value && typeof doc.value === 'object' && typeof doc.value.min === 'number' && typeof doc.value.max === 'number') {
        // New format: { min, max }
        inst.spawnIntervalMinMs = doc.value.min;
        inst.spawnIntervalMaxMs = doc.value.max;
        inst.spawnIntervalMs = doc.value.max;  // legacy alias = max
        console.log(`[CardSystem][${botConfig.getBotId()}] Loaded spawn interval: random ${Math.round(doc.value.min/60000)}-${Math.round(doc.value.max/60000)}min (global)`);
      } else if (typeof doc.value === 'number' && doc.value > 0) {
        // Old format: single number. Migrate to {min: x, max: x} so future saves use new format.
        inst.spawnIntervalMinMs = doc.value;
        inst.spawnIntervalMaxMs = doc.value;
        inst.spawnIntervalMs = doc.value;
        console.log(`[CardSystem][${botConfig.getBotId()}] Loaded spawn interval: ${Math.round(doc.value/60000)}min (global, legacy - will migrate to range on next save)`);
      }
    }
  } catch (e) {
    console.error('[CardSystem] Failed to load spawn interval:', e.message);
  }
}

// 💡 Load per-group hidden-set toggles (System key card_hidden_sets).
async function loadHiddenSetConfig() {
  const inst = getInst();
  try {
    const doc = await System.findOne({ key: 'card_hidden_sets' });
    inst.hiddenSetChats = new Map();
    if (doc && doc.value) {
      for (const [g, sets] of Object.entries(doc.value)) {
        if (Array.isArray(sets) && sets.length) inst.hiddenSetChats.set(g, new Set(sets));
      }
      if (inst.hiddenSetChats.size) {
        console.log(`[CardSystem][${botConfig.getBotId()}] Hidden-set toggles loaded for ${inst.hiddenSetChats.size} group(s)`);
      }
    }
  } catch (e) {
    console.error('[CardSystem] Failed to load hidden-set config:', e.message);
  }
}

async function saveHiddenSetConfig() {
  const inst = getInst();
  const obj = {};
  for (const [g, sets] of inst.hiddenSetChats) obj[g] = [...sets];
  await System.findOneAndUpdate({ key: 'card_hidden_sets' }, { value: obj }, { upsert: true });
}

// 💡 Load persisted tier spawn config from System collection on startup.
async function loadTierConfig() {
  const inst = getInst();
  try {
    const doc = await System.findOne({ key: `card_tier_config_${botConfig.getBotId()}` });
    if (doc && doc.value) {
      if (doc.value.tierWeights) inst.tierWeights = { ...DEFAULT_SPAWN_WEIGHTS, ...doc.value.tierWeights };
      if (doc.value.tierChances) inst.tierChances = { '5': DEFAULT_T5_CHANCE, '6': DEFAULT_T6_CHANCE, 'S': 0, 'E': 0, ...doc.value.tierChances };
      console.log(`[CardSystem][${botConfig.getBotId()}] Loaded tier config: weights=${JSON.stringify(inst.tierWeights)} chances=${JSON.stringify(inst.tierChances)}`);
    }
  } catch (e) {
    console.error('[CardSystem] Failed to load tier config:', e.message);
  }
}

// 💡 Set a tier's spawn weight or chance. Persisted to DB.
// For T1-T4: use weight (relative number, higher = more common)
// For T5/T6/S/E: use chance (0.0-1.0 per-spawn probability) OR weight
// Setting weight to 0 disables the tier from the weighted pool.
// Setting chance to 0 disables the per-interval gate.
async function setTierConfig(tier, type, value) {
  const inst = getInst();
  const validTiers = ['1', '2', '3', '4', '5', '6', 'S', 'E'];
  if (!validTiers.includes(tier)) {
    return { success: false, message: `❌ Invalid tier. Valid: ${validTiers.join(', ')}` };
  }
  const numVal = Number(value);
  if (!Number.isFinite(numVal) || numVal < 0) {
    return { success: false, message: `❌ Invalid value. Use a number >= 0.` };
  }

  if (type === 'weight') {
    if (numVal > 100) {
      return { success: false, message: `❌ Weight must be 0-100. Use 0 to disable.` };
    }
    inst.tierWeights[tier] = numVal;
  } else if (type === 'chance') {
    if (numVal > 1) {
      return { success: false, message: `❌ Chance must be 0.0-1.0 (e.g. 0.05 = 5% per spawn). Use 0 to disable.` };
    }
    inst.tierChances[tier] = numVal;
  } else {
    return { success: false, message: `❌ Invalid type. Use 'weight' or 'chance'.` };
  }

  // Persist
  try {
    await System.findOneAndUpdate(
      { key: `card_tier_config_${botConfig.getBotId()}` },
      { value: { tierWeights: inst.tierWeights, tierChances: inst.tierChances } },
      { upsert: true }
    );
  } catch (e) {
    return { success: false, message: `⚠️ Set in memory but failed to persist: ${e.message}` };
  }

  return {
    success: true,
    message: `✅ Tier ${tier} ${type} set to ${numVal}.\n\n_Current config:_\n${formatTierConfig(inst)}`,
  };
}

function formatTierConfig(inst) {
  let lines = [];
  const tiers = ['1', '2', '3', '4', '5', '6', 'S', 'E'];
  for (const t of tiers) {
    const w = inst.tierWeights[t] || 0;
    const c = inst.tierChances[t] || 0;
    let status = '';
    if (w > 0) status += `weight=${w}`;
    if (c > 0) status += (status ? ', ' : '') + `chance=${(c * 100).toFixed(2)}%`;
    if (!status) status = 'disabled';
    lines.push(`  T${t}: ${status}`);
  }
  return lines.join('\n');
}

// 💡 Reset tier config to defaults.
async function resetTierConfig() {
  const inst = getInst();
  inst.tierWeights = { ...DEFAULT_SPAWN_WEIGHTS };
  inst.tierChances = { '5': DEFAULT_T5_CHANCE, '6': DEFAULT_T6_CHANCE, 'S': 0, 'E': 0 };
  try {
    await System.findOneAndUpdate(
      { key: `card_tier_config_${botConfig.getBotId()}` },
      { value: { tierWeights: inst.tierWeights, tierChances: inst.tierChances } },
      { upsert: true }
    );
  } catch (e) {}
  return { success: true, message: `✅ Tier config reset to defaults.\n\n${formatTierConfig(inst)}` };
}

// ═══════════════════════════════════════════════════════════════════════════
//  SECTION 3 - CORE ENGINE
// ═══════════════════════════════════════════════════════════════════════════

function getRarityLabel(copyNumber, maxCopies) {
  const pct = copyNumber / maxCopies;
  if (copyNumber === 1) return { label: 'SOLO COPY',             emoji: '💠' };
  if (copyNumber <= 3)  return { label: 'TOP 3 COPY',            emoji: '💎' };
  if (pct <= 0.05)      return { label: 'ULTRA RARE',            emoji: '✨' };
  if (pct <= 0.15)      return { label: 'LEGENDARY CIRCULATION', emoji: '🔮' };
  if (pct <= 0.35)      return { label: 'RARE',                  emoji: '🌟' };
  if (pct <= 0.70)      return { label: 'UNCOMMON',              emoji: '🎴' };
  return                       { label: 'COMMON',                emoji: '📦' };
}

function calcPrice(tier, totalSpawned, maxCopies) {
  const base  = BASE_PRICE[String(tier)] || 10;
  const ratio = maxCopies / Math.max(totalSpawned, 1);
  return Math.max(Math.round(base * ratio), base);
}

// Fetch user name helper
async function getUserName(jid) {
    try {
        const u = await User.findOne({ userId: jid });
        if (u?.nickname && u.nickname !== 'Adventurer') return u.nickname;
        return u?.profile?.whatsappName || u?.nickname || 'Adventurer';
    } catch (e) { return 'Adventurer'; }
}

function buildCardDetailCaption(card, uc, stat, location = 'Collection', index = null, ownerName = 'Player') {
  const tier  = String(card.tier);
  // 🎴 UNIVERSAL CAPTION STYLE (owner spec 2026-10-08): every card caption in
  // the system renders the same "CARD DETAIL" block — `emoji ⟢ *Label:* _value_`.
  // Tier label single-spaced per spec ("TIER VI").
  const label = String(TIER_LABEL[tier] || `TIER ${tier}`).replace(/\s+/g, ' ').trim();

  // 💡 FIX: Only show "Player's Coll" when there IS an owner (uc != null).
  // For database lookups (info command, no owner), use the location
  // parameter directly - defaults to 'Global Database' or 'Event Database'.
  let locStr;
  if (uc) {
    // Player owns this card - show their collection/deck info
    locStr = `${ownerName}'s Coll`;
    if (index !== null) locStr += ` (#${index})`;
    if (uc.inMainDeck) locStr = `${ownerName}'s Main Deck (Slot #${uc.mainDeckSlot})`;
    else if (uc.inCustomDeck) locStr = `Deck: ${uc.customDeckName} (Slot #${uc.customDeckSlot})`;
  } else {
    // No owner - this is a database lookup, not a player's card
    locStr = location;
  }

  const copyLine  = uc ? `\n📋 ⟢ *Copy:* _#${uc.copyNumber} / ${stat?.maxCopies || '?'}_${uc.stars > 0 ? `\n⭐ ⟢ *Merged:* _${starBar(uc.stars)}  (${uc.stars}/${STAR_MAX})_` : ''}` : '';
  const ownerLine = uc ? `\n👤 ⟢ *Owner:* _@${economy.getDisplayName(uc.userId)}_` : '';

  // 💡 artPending note (2026-10-25): browsable preview while artwork is missing
  const artLine = (card.artPending && !card.imageUrl)
    ? `\n🎨 ⟢ *Art:* _pending — spawns unlock when artwork lands_` : '';

  // 💡 DATA MODEL (2026-10-08): animeName = the card's REAL anime/series,
  // eventName = the event the card belongs to. Two separate concepts, two
  // separate lines (owner rule: "the event should be separate from the
  // series"). Series line = animeName; Event line = eventName.
  const seriesDisplay = card.animeName || 'Unknown';
  let eventLine = '';
  if (isEventCard(card)) {
    eventLine = `\n🎪 ⟢ *Event:* _${card.eventName || card.animeName}_`;
  }

  // 💡 Description follows the house format "<Name> from <Series>" (data
  // regenerated 2026-10-08 for every event card).
  const descLine = card.description ? `\n📝 ⟢ *Description:* _${card.description}_` : '';

  // owned/tagged/database contexts ALWAYS carry the location line —
  // only the spawn caption omits it (owner rule)
  return (
`🎴  ${christmas.head('CARD DETAIL')}

🏷️ ⟢ *Name:* _${card.cardName}_
📺 ⟢ *Series:* _${seriesDisplay}_
🏆 ❖ *Tier:* _${label}_${artLine}
🎨 ⟢ *Artist:* _${card.creator || 'Unknown'}_${eventLine}${descLine}${copyLine}${ownerLine}

📍 ⟢ *Location:* _${locStr}_`
  );
}

function buildSpawnCaption(card, copyNumber, maxCopies, price) {
  const tier  = String(card.tier);
  // 🎴 UNIVERSAL CAPTION STYLE (owner spec 2026-10-08) — the same "CARD
  // DETAIL" block as buildCardDetailCaption. Spawning cards show NO
  // location line; the claim footer keeps the spawn actionable.
  const label = String(TIER_LABEL[tier]  || `TIER ${tier}`).replace(/\s+/g, ' ').trim();

  // Same data model as buildCardDetailCaption (see 2026-10-08 note there):
  // Series = animeName (real series), Event = eventName (separate line).
  const seriesDisplay = card.animeName || 'Unknown';
  let eventLine = '';
  if (isEventCard(card)) {
    eventLine = `\n🎪 ⟢ *Event:* _${card.eventName || card.animeName}_`;
  }

  const descLine = card.description ? `\n📝 ⟢ *Description:* _${card.description}_` : '';

  // 💡 2026-10-08 (owner): a card that spawns in the group says
  // "CARD APPEARED" - "CARD DETAIL" stays for owned/database views.
  return (
`🎴  ${christmas.head('CARD APPEARED')}

🏷️ ⟢ *Name:* _${card.cardName}_
📺 ⟢ *Series:* _${seriesDisplay}_
🏆 ❖ *Tier:* _${label}_
🎨 ⟢ *Artist:* _${card.creator || 'Unknown'}_${eventLine}${descLine}

🆔 ⟢ _${card.id}_
⌨️ ⟢ _Type ${P()} claim ${card.id}_`
  );
}

// ── ★ STAR MERGE SYSTEM (owner 2026-11-12) ──────────────────────────────────────────────────────────────
// "Copies are not worthless": merging a T4 with a plain copy of the same card adds a ★ (max 4). Merging a 4★ T4 with one more
// copy PROMOTES it to a T5 of the same character; if that character has no T5, a T5 from the same anime; if the anime has none
// either, a random T5. So the ladder is: copy1 + copy2 -> 1★, +copy -> 2★, +copy -> 3★, +copy -> 4★, +copy -> T5 (6 copies total).
// Tune: STAR_MAX (merges that add a star before the promotion merge). Kill switch: CARD_STARS=0 (legacy 500-Zeni merge for everything).
const STAR_TIER = '4';
const STAR_MAX = 4;
const starsOn = () => process.env.CARD_STARS !== '0';
const starBar = (n) => '★'.repeat(Math.max(0, Math.min(STAR_MAX, n || 0))) + '☆'.repeat(Math.max(0, STAR_MAX - (n || 0)));
const starSuffix = (uc) => (uc && uc.stars > 0 ? ` ${'★'.repeat(uc.stars)}` : '');

// Pick the T5 a promoted card becomes. Returns { card, scope: 'character'|'anime'|'any' } or null.
function pickPromotionCard(card) {
  const ok = (c) => String(c.tier) === '5' && !c.hidden && !isEventCard(c) && !(c.artPending && !c.imageUrl);
  const all = ALL_CARDS().filter(ok);
  const pickRand = (a) => a[Math.floor(Math.random() * a.length)];
  const sameChar = all.filter((c) => c.animeName === card.animeName && c.cardName === card.cardName);
  if (sameChar.length) return { card: pickRand(sameChar), scope: 'character' };
  const sameAnime = all.filter((c) => c.animeName === card.animeName);
  if (sameAnime.length) return { card: pickRand(sameAnime), scope: 'anime' };
  return all.length ? { card: pickRand(all), scope: 'any' } : null;
}
async function grantCardCopy(userId, card) {
  const stat = await getOrInitStat(card.id, card.tier);
  const upd = await CardStat.findOneAndUpdate({ _id: stat._id }, { $inc: { totalCirculation: 1 } }, { new: true });
  const copyNumber = (upd && upd.totalCirculation) || (stat.totalCirculation + 1);
  await UserCard.create({ userId, cardId: card.id, copyNumber });
  return copyNumber;
}

function cardLine(index, card, uc, stat) {
  const tier   = String(card.tier);
  const rarity = getRarityLabel(uc.copyNumber, stat?.maxCopies || BASE_MAX[tier] || 200);
  return `  #${index} ⟢ ${TIER_STARS[tier]} ${card.cardName}${starSuffix(uc)} _(${card.animeName})_ ${rarity.emoji}`;
}

async function getOrInitStat(cardId, tier) {
  let stat = await CardStat.findOne({ cardId });
  if (!stat) stat = await CardStat.create({ cardId, maxCopies: BASE_MAX[String(tier)] || 200 });
  return stat;
}

// 💡 (2026-10-30): the card ROLL extracted from doSpawn into a zero-side-
// effect helper (stat is NOT mutated here — doSpawn re-checks the cap and
// increments at drop time). The random path below is the old doSpawn
// else-branch verbatim (tier chances, pool shuffle, cap scan, T1 fallback),
// so rolled and live-spawned cards come from exactly the same distribution.
async function pickSpawnCard(targetGroup, forceTier) {
  const inst = getInst();
  const tier = forceTier || (() => {
    // 💡 Use per-bot configurable tier chances (T5/T6/S/E fire first)
    const chances = inst.tierChances || { '5': DEFAULT_T5_CHANCE, '6': DEFAULT_T6_CHANCE, 'S': 0, 'E': 0 };
    if (chances['6'] > 0 && Math.random() < chances['6']) return '6';
    if (chances['5'] > 0 && Math.random() < chances['5']) return '5';
    if (chances['S'] > 0 && Math.random() < chances['S']) return 'S';
    if (chances['E'] > 0 && Math.random() < chances['E']) return 'E';
    // Weighted pool for T1-T4 (+ any T5/T6/S/E with weight > 0)
    const weights = inst.tierWeights || { ...DEFAULT_SPAWN_WEIGHTS };
    const entries = Object.entries(weights).filter(([t, w]) => w > 0);
    if (entries.length === 0) return '1'; // fallback
    const total = entries.reduce((s, [, w]) => s + w, 0);
    let roll = Math.random() * total;
    for (const [t, w] of entries) { roll -= w; if (roll <= 0) return t; }
    return entries[0][0];
  })();

  // 💡 FIX 2026-08-31: 'E' is a virtual tier - there is no CARDS_BY_TIER['E']
  // bucket (event cards live in their real-tier buckets), so a random 'E'
  // roll produced an EMPTY pool and silently degraded to the T1 fallback.
  // Use the EVENT_CARDS list instead.
  const pool = String(tier).toUpperCase() === 'E'
    ? [...(inst.EVENT_CARDS || [])]
    : [...(CARDS_BY_TIER()[tier] || [])].filter(c => !isEventCard(c) && !cardBlockedForGroup(c, targetGroup));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  let card = null, stat = null;
  for (const c of pool) {
    const s = await getOrInitStat(c.id, c.tier);
    if (s.totalSpawned < s.maxCopies) { card = c; stat = s; break; }
  }

  if (!card) {
    // T1 Fallback - exclude event cards + hidden-set cards not enabled here
    const t1 = [...(CARDS_BY_TIER()['1'] || [])].filter(c => !isEventCard(c) && !cardBlockedForGroup(c, targetGroup));
    for (const c of t1) {
      const s = await getOrInitStat(c.id, '1');
      if (s.totalSpawned < s.maxCopies) { card = c; stat = s; break; }
    }
  }
  return card ? { card, stat } : null;
}

// 💡 (2026-10-30): force-card RESOLUTION extracted from doSpawn so it can
// be reused with zero side effects. Resolution rules are the old doSpawn
// forceCardId branch verbatim (index → exact name → partial name, tier guard
// incl. virtual 'E' tier, artPending never spawnable).
function resolveForceCard(forceCardId, forceTier) {
  let card = CARD_INDEX()[forceCardId];
  if (!card) {
    const q = forceCardId.toLowerCase();
    // 💡 FIX 2026-08-31: 'E' is a VIRTUAL tier - event cards carry their
    // real tier (1-6/S) with an 'E-' ID prefix, so `String(c.tier)==='E'`
    // never matched and `.g espawn <name>` ALWAYS failed (only exact
    // E-XXXXX IDs worked). When forceTier is 'E', match event cards by
    // ID prefix instead of tier.
    const tierOk = (c) => {
      if (!forceTier) return true;
      if (String(c.tier) === String(forceTier)) return true;
      if (String(forceTier).toUpperCase() === 'E' && isEventCard(c)) return true;
      return false;
    };
    card = ALL_CARDS().find(c => c.cardName.toLowerCase() === q && tierOk(c));
    if (!card) card = ALL_CARDS().find(c => c.cardName.toLowerCase().includes(q) && tierOk(c));
  }
  // 💡 HIDDEN SETS: artPending cards never render (no image = broken spawn),
  // so they are unspawnable even by explicit ID. Non-artPending hidden cards
  // CAN be force-spawned here: it is an explicit mod action (preview path).
  if (card && card.artPending) card = null;
  return card || null;
}

async function doSpawn(forceCardId = null, forceTier = null, bypassCap = false, targetGroup = null, opts = {}) {
  // 💡 MASTER GC GATE (2026-12-06): a group blacklisted via `<prefix> bot off`
  // must never receive automatic spawns. The per-group timers keep running
  // (cheap) and simply skip disabled groups; `.s bot on` resumes spawns on
  // the next tick without any state surgery.
  try {
    const { isGcEnabled } = require('../../../utils/gcGate');
    if (targetGroup && !isGcEnabled(targetGroup)) return;
  } catch (_) { /* gate module missing - behave as before */ }
  const spinGuaranteed = !!opts.spinGuaranteed;
  const inst  = getInst();
  if (!inst.sock_ref || !targetGroup) return;

  let card = null;
  let stat = null;

  if (forceCardId) {
    card = await resolveForceCard(forceCardId, forceTier);
    if (!card) return null;
    stat = await getOrInitStat(card.id, card.tier);
  } else {
    // 💡 (2026-10-30): roll extracted into pickSpawnCard() helper — same
    // distribution, same filters.
    const picked = await pickSpawnCard(targetGroup, forceTier);
    if (picked) { card = picked.card; stat = picked.stat; }
  }

  if (!card || (!bypassCap && stat.totalSpawned >= stat.maxCopies)) return;

  stat.totalSpawned += 1;
  stat.lastSpawnedAt = new Date();
  await stat.save();

  const price   = calcPrice(card.tier, stat.totalSpawned, stat.maxCopies);
  const caption = christmas.withChat(targetGroup, () => buildSpawnCaption(card, stat.totalSpawned, stat.maxCopies, price)) + (spinGuaranteed ? `\n\n🔴 *SPIN TOKEN CARD* — claim it for a guaranteed spin token!` : '');

  let spawnSent = null;
  try {
    try {
      if (isAnimatedCard(card)) {
        const gifBuffer = await getMirrorAnimatedBuf(card);
        if (gifBuffer) {
          spawnSent = await sendCardMedia(inst.sock_ref, targetGroup, gifBuffer, caption);
        } else {
          // 💡 FIX 2026-10-08: sniff the buffer - a raw .webm/.gif sent as
          // image/jpeg is unrenderable (blank card + "Mime type video/webm
          // does not support decoding" in the logs).
          const res = await getCardMedia(card, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } });
          spawnSent = await sendCardMedia(inst.sock_ref, targetGroup, Buffer.from(res.data), caption);
        }
      } else {
        const res = await getCardMedia(card, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } });
        spawnSent = await sendCardMedia(inst.sock_ref, targetGroup, Buffer.from(res.data), caption);
      }
    } catch (artErr) {
      // 💡 ART-FALLBACK (2026-12-20, Oatmeal): if neither the local mirror
      // nor the network can produce art, spawn caption-only instead of
      // dropping the roll entirely (old behavior silently ate the spawn
      // and rolled the stat back — players saw nothing at all).
      console.error(`[CardSystem] art unavailable for ${card.id} (${artErr.message}) — spawning caption-only`);
      spawnSent = await inst.sock_ref.sendMessage(targetGroup, { text: caption });
    }

    const spawnKey = `${targetGroup}_${card.id}`;
    // 💡 TOKEN RATES (2026-10-08 doc §2 + §14): tokens are EVENT-SCOPED.
    //   OWNER 2026-10-30 19:21Z clarification (Mellow, undoing the 19:15Z
    //   always-on misread — "I didn't ask you to always make events drop"):
    //   "instead of every second card having a chance of a token... every
    //   card during an event should drop a token". So while an event is
    //   ACTIVE every spawn in every group is token-bearing (the old 1-in-2
    //   per-group counter is retired); outside events nothing drops.
    let isTokenSpawn = false;
    if (await isTokenEventActive()) {
      isTokenSpawn = true;
    }
    inst.activeSpawns.set(spawnKey, {
      card, copyNumber: stat.totalSpawned, stat, price,
      groupJid: targetGroup, spawnedAt: Date.now(), expiresAt: Date.now() + CLAIM_WINDOW_MS,
      hasToken: isTokenSpawn, // 💡 marked for token drop on claim
      spinGuaranteed,
    });
    // 💡 RESTART-SAFE SPAWNS (2026-10-08): persist so a deploy/restart no
    // longer erases unclaimed cards (players read that as "cards randomly
    // disappearing"). The claim path and the expiry sweeper keep this doc
    // in sync; loadActiveSpawns() restores unexpired docs on boot.
    CardSpawn.findOneAndUpdate(
      { key: spawnKey },
      {
        key: spawnKey, botId: botConfig.getBotId(), groupJid: targetGroup,
        cardId: card.id, copyNumber: stat.totalSpawned, maxCopies: stat.maxCopies,
        price, hasToken: isTokenSpawn, spinGuaranteed,
        spawnedAt: new Date(), expiresAt: new Date(Date.now() + CLAIM_WINDOW_MS),
      },
      { upsert: true, setDefaultsOnInsert: true },
    ).catch(() => {});
    claimMonitor.recordSpawn({ botId: botConfig.getBotId(), groupJid: targetGroup, card, sent: spawnSent });
    console.log(`[CardSystem][${botConfig.getBotId()}] Spawned: ${card.cardName} (T${card.tier}) #${stat.totalSpawned}/${stat.maxCopies} in ${targetGroup}${isTokenSpawn ? ' [TOKEN BEARING]' : ''}`);
    return { card, copyNumber: stat.totalSpawned, stat, price };
  } catch (err) {
    console.error(`[CardSystem] Spawn send failed for ${card.id}:`, err.message);
    stat.totalSpawned -= 1;
    await stat.save();
  }
}

// ═══════════════════════════════════════════════════════════════════════════
//  SECTION 3.5 - TOKEN EVENT & ESHOP SYSTEM
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Check if the token event is currently active.
 * Returns true if the owner has started the event via `.g event start`.
 */
async function isTokenEventActive() {
  const inst = getInst();
  return !!inst.tokenEventActive;
}

/**
 * Start the token event. Only the bot owner can do this.
 */
const EVENT_MODES = {
  shop: '🛒 *Shop event* — claims pay event tokens, eShop open',
  spin: '🎰 *Spin event* — red spin tokens only, eShop closed',
  both: '🎉 *Both* — event tokens, spin tokens and the eShop',
};
const eventMode = () => getInst().tokenEventMode || 'shop';
const shopOn = () => { const i = getInst(); return !!i.tokenEventActive && eventMode() !== 'spin'; };
const spinOn = () => { const i = getInst(); return !!i.tokenEventActive && eventMode() !== 'shop'; };
const shopClosed = () => { const i = getInst(); return !!i.tokenEventActive && eventMode() === 'spin'; };

async function persistEventState(inst, extra = {}) {
  await System.findOneAndUpdate(
    { key: `token_event_global` },
    { $set: { value: { active: !!inst.tokenEventActive, startedAt: inst.tokenEventStart, mode: inst.tokenEventMode || 'shop', ...extra } } },
    { upsert: true }
  );
  for (const [botId, otherInst] of instances) {
    if (botId !== botConfig.getBotId()) {
      otherInst.tokenEventActive = inst.tokenEventActive;
      otherInst.tokenEventStart = inst.tokenEventStart;
      otherInst.tokenEventMode = inst.tokenEventMode;
    }
  }
}

async function setTokenEventMode(mode) {
  const inst = getInst();
  if (!EVENT_MODES[mode]) return { success: false, message: `❌ Pick one: ${Object.keys(EVENT_MODES).join(' | ')}` };
  inst.tokenEventMode = mode;
  if (mode !== 'shop' && inst.tokenEventActive) spinEvent.prewarm(CARD_INDEX());
  try { await persistEventState(inst); } catch (e) { console.error('[TokenEvent] Failed to persist mode:', e.message); }
  return { success: true, message: `🔀 *Event type changed*\n\n${EVENT_MODES[mode]}` };
}

async function startTokenEvent(ownerJid, mode = 'shop') {
  const inst = getInst();
  if (!EVENT_MODES[mode]) return { success: false, message: `❌ Pick one: ${Object.keys(EVENT_MODES).join(' | ')}` };
  if (inst.tokenEventActive) {
    return { success: false, message: `❌ Token event is already active (${eventMode()}). Switch with \`${P()} event mode <shop|spin|both>\`.` };
  }
  inst.tokenEventActive = true;
  inst.tokenEventStart = Date.now();
  inst.tokenEventMode = mode;
  if (mode !== 'shop') spinEvent.prewarm(CARD_INDEX());

  // 💡 P3 (2026-08-16): Cross-bot sync - persist token event GLOBALLY.
  // All bot instances share the same token event state.
  // Was: token_event_<botId>. Now: token_event_global.
  // Also sync to all running bot instances in this process.
  try {
    await persistEventState(inst);
  } catch (e) { console.error('[TokenEvent] Failed to persist state:', e.message); }

  const body = mode === 'spin'
    ? `Claim cards for a chance at a 🔴 *spin token*, then spin the wheel with \`${P()} spin\`.\nThe eShop is closed during this event.`
    : mode === 'both'
      ? `Claim cards to earn Event Tokens and a chance at 🔴 *spin tokens*.\nSpend tokens in the eShop: \`${P()} eshop\` · spin the wheel: \`${P()} spin\``
      : `Claim cards during the event to earn Event Tokens.\nSpend tokens in the eShop: \`${P()} eshop\`\n\nCheck your balance: \`${P()} tokens\``;
  return {
    success: true,
    message: `🎉 *TOKEN EVENT STARTED!* 🎉\n\n${EVENT_MODES[mode]}\n\n${body}`
  };
}

/**
 * Stop the token event. Only the bot owner can do this.
 */
async function stopTokenEvent(ownerJid) {
  const inst = getInst();
  if (!inst.tokenEventActive) {
    return { success: false, message: '❌ Token event is not currently active.' };
  }
  inst.tokenEventActive = false;

  try {
    // 💡 P3: Global key for cross-bot sync
    await persistEventState(inst, { stoppedAt: Date.now() });
  } catch (e) { console.error('[TokenEvent] Failed to persist state:', e.message); }

  return { success: true, message: '🛑 *Token event stopped.* No more tokens will drop.' };
}

/**
 * Load token event state from DB on startup.
 */
async function loadTokenEventState() {
  try {
    // 💡 P3: Read global key first, fall back to per-bot for backward compat
    let doc = await System.findOne({ key: `token_event_global` }).lean();
    if (!doc) {
      doc = await System.findOne({ key: `token_event_${botConfig.getBotId()}` }).lean();
      if (doc) {
        // Migrate to global
        await System.findOneAndUpdate(
          { key: `token_event_global` },
          { $set: { value: doc.value } },
          { upsert: true }
        );
        console.log(`[CardSystem][${botConfig.getBotId()}] Migrated token event state to global key`);
      }
    }
    if (doc && doc.value) {
      const inst = getInst();
      inst.tokenEventActive = !!doc.value.active;
      inst.tokenEventStart = doc.value.startedAt || 0;
      inst.tokenEventMode = EVENT_MODES[doc.value.mode] ? doc.value.mode : 'shop';
    }
  } catch (e) { /* silent - may not exist yet */ }
}

// ═══════════════════════════════════════════════════════════════════════════
//  TOKEN RATE ENGINE (2026-10-08 requirements doc §2, §3, §14)
//  - Spawn-based: 1 token / 10 spawns, PER GROUP (isolated progression)
//  - Command-based (HIDDEN): 1 token / 15 eligible player commands,
//    claim excluded. Per-user counter.
//  Counters persist to the System collection so restarts don't reset
//  progression. Event activity in one group NEVER affects another group.
// ═══════════════════════════════════════════════════════════════════════════

// 💡 RETIRED 2026-10-30 v6 (Mellow: "every card during an event should drop
// a token") — the 1-in-2 spawn counter no longer gates anything; constant
// kept only as reference.
const TOKEN_SPAWNS_PER_TOKEN  = 2;
const TOKEN_CMDS_PER_TOKEN    = 15;  // §3: 1 token per 15 eligible commands
// 💡 47-l1 (owner 2026-10-20: "card tokens are spawning in even when people
// aren't claiming cards???? recently all received tokens"): the §3 hidden
// layer pays every 15th eligible command — tokens with zero claims, which
// reads as tokens spawning from nowhere. Owner wants tokens tied to
// claiming, so the command layer ships OFF (§2 claim drops unaffected —
// a claimed token-bearing spawn still pays). Flip to true to restore the
// Oct-8 spec behavior.
const TOKEN_CMD_LAYER_ENABLED = false;
const TOKEN_SPAWN_COUNTER_KEY = 'card_token_spawn_counters_v1';
const TOKEN_CMD_COUNTER_KEY   = 'card_token_cmd_counters_v1';

// Commands that NEVER count toward the hidden command-token mechanic:
//  - claim (§3 explicitly excludes it - high-frequency)
//  - all mod/owner management commands (prevents mod farming, keeps the
//    mechanic a pure player-activity reward)
const TOKEN_CMD_EXCLUDED = new Set([
  'claim', 'claimwatch', 'monitor', 'cardmod', 'cards', 'event', 'setprice', 'spawn', 'espawn',
  'reloadcards', 'einfo', 'spawnset', 'spawninfo', 'trc', 'ci', 'rc', 'erc',
  'info', 'endauction', 'setauctiongc', 't2edeck', 'tokenreset', 'src', 'tokenlb', 'tlb',
  'unsrc', 'restorecards', // Task 15c: backup restore (mod management, never token-eligible)
  'hiddenset', // Task 31 2026-10-25: per-group hidden-set toggle (mod management)
  'movecards', 'mc', // 💡 2026-10-23: mod-level card mover — never farms tokens
  'updatebot', // 💡 2026-11-11: owner bot-update — never token-eligible
]);

// MongoDB field names can't contain '.' or '$' on old versions - sanitize JIDs
// used as counter map keys (WhatsApp JIDs look like 12345-67890@g.us).
function safeCounterKey(jid) {
  return String(jid || '').replace(/[.$]/g, '_');
}

async function persistTokenSpawnCounters() {
  const inst = getInst();
  try {
    // 💡 47-l2: merge per-key instead of replacing the whole value object.
    // All three bots share this System doc — the old wholesale $set let every
    // jake/subaru spawn erase joker's group counters (and vice versa).
    if (inst.tokenSpawnCounters.size === 0) return;
    const set = {};
    for (const [g, c] of inst.tokenSpawnCounters) set[`value.${safeCounterKey(g)}`] = c;
    await System.findOneAndUpdate(
      { key: TOKEN_SPAWN_COUNTER_KEY },
      { $set: set },
      { upsert: true }
    );
  } catch (e) { console.error('[TokenRate] Failed to persist spawn counters:', e.message); }
}

async function persistTokenCmdCounters() {
  const inst = getInst();
  try {
    // 💡 47-l2: same merge fix as persistTokenSpawnCounters — shared doc,
    // per-key $set so bots don't clobber each other's progress.
    if (inst.tokenCmdCounters.size === 0) return;
    const set = {};
    for (const [u, c] of inst.tokenCmdCounters) set[`value.${safeCounterKey(u)}`] = c;
    await System.findOneAndUpdate(
      { key: TOKEN_CMD_COUNTER_KEY },
      { $set: set },
      { upsert: true }
    );
  } catch (e) { console.error('[TokenRate] Failed to persist cmd counters:', e.message); }
}

async function loadTokenRateCounters() {
  const inst = getInst();
  try {
    const spawnDoc = await System.findOne({ key: TOKEN_SPAWN_COUNTER_KEY }).lean();
    if (spawnDoc?.value && typeof spawnDoc.value === 'object') {
      for (const [g, c] of Object.entries(spawnDoc.value)) {
        if (Number.isFinite(c)) inst.tokenSpawnCounters.set(g, c);
      }
    }
    const cmdDoc = await System.findOne({ key: TOKEN_CMD_COUNTER_KEY }).lean();
    if (cmdDoc?.value && typeof cmdDoc.value === 'object') {
      for (const [u, c] of Object.entries(cmdDoc.value)) {
        if (Number.isFinite(c)) inst.tokenCmdCounters.set(u, c);
      }
    }
    console.log(`[CardSystem][${botConfig.getBotId()}] Token rate counters loaded: ${inst.tokenSpawnCounters.size} groups, ${inst.tokenCmdCounters.size} users`);
  } catch (e) { /* silent - first run may have no docs */ }
}

/**
 * Hidden command-based token mechanic (§3). Called fire-and-forget from
 * handleCommand for every ELIGIBLE player command while a token event is
 * active. Every 15th eligible command grants that user +1 Event Token.
 * The rate/probability is never shown to players.
 * Returns a short notify string when a token drops, else null.
 */
async function noteEligibleCommand(senderJid) {
  const inst = getInst();
  try {
    if (!(await isTokenEventActive())) return null;
    // 💡 47-l2: same sanitized-key discipline as the spawn counters — the
    // loaded keys are safeCounterKey form, the lookup must match or restarts
    // reset per-user progression.
    const uKey = safeCounterKey(senderJid);
    const count = (inst.tokenCmdCounters.get(uKey) || 0) + 1;
    if (count >= TOKEN_CMDS_PER_TOKEN) {
      inst.tokenCmdCounters.set(uKey, 0);
      persistTokenCmdCounters(); // async fire-and-forget write, errors logged inside
      economy.addEventTokens(senderJid, 1); // 💡 47-l2: registration-gate-free grant
      const balance = economy.getEventTokens(senderJid);
      console.log(`[CardSystem][${botConfig.getBotId()}] 🎫 Hidden cmd-token granted to ${senderJid} (total ${balance})`);
      // §4-compliant message: tells the player they got a token, reveals
      // NOTHING about rates, probability or the mechanic.
      return `🎫 ${economy.getDisplayName(senderJid)} found an *Event Token!* (Total: ${balance})`;
    }
    inst.tokenCmdCounters.set(uKey, count);
    // Persist lazily every 5 steps so restarts don't lose too much progress
    if (count % 5 === 0) persistTokenCmdCounters();
  } catch (e) {
    console.error('[TokenRate] noteEligibleCommand failed:', e.message);
  }
  return null;
}

/**
 * Load eShop deck from DB on startup.
 */
async function loadEShopDeck() {
  try {
    const doc = await System.findOne({ key: `eshop_deck_${botConfig.getBotId()}` }).lean();
    if (doc && doc.value && Array.isArray(doc.value)) {
      const inst = getInst();
      inst.eshopDeck = doc.value;
    }
  } catch (e) { /* silent */ }
}

/**
 * Save eShop deck to DB.
 */
async function saveEShopDeck() {
  const inst = getInst();
  try {
    await System.findOneAndUpdate(
      { key: `eshop_deck_${botConfig.getBotId()}` },
      { $set: { value: inst.eshopDeck } },
      { upsert: true }
    );
  } catch (e) { console.error('[eShop] Failed to save deck:', e.message); }
}

/**
 * Add a card to the eShop deck at a specific slot (1-16).
 * Owner-only.
 */
async function eshopAddCard(slot, cardId, price) {
  const inst = getInst();
  if (slot < 1 || slot > 16) {
    return { success: false, message: '❌ Slot must be 1-16.' };
  }
  const card = CARD_INDEX()[cardId];
  if (!card) {
    return { success: false, message: `❌ Card ID "${cardId}" not found in database.` };
  }
  const priceNum = Math.max(1, Math.floor(Number(price) || 0));
  inst.eshopDeck[slot - 1] = {
    cardId: card.id,
    cardName: card.cardName,
    imageUrl: card.imageUrl,
    tier: String(card.tier),
    anime: card.animeName || '',
    price: priceNum,
    addedAt: Date.now()
  };
  await saveEShopDeck();
  return {
    success: true,
    message: `✅ Added *${card.cardName}* (T${card.tier}) to eShop slot ${slot} for 🎫 ${priceNum} tokens.`
  };
}

/**
 * Remove a card from the eShop deck at a specific slot.
 * Owner-only.
 */
async function eshopRemoveCard(slot) {
  const inst = getInst();
  if (slot < 1 || slot > 16) {
    return { success: false, message: '❌ Slot must be 1-16.' };
  }
  if (!inst.eshopDeck[slot - 1]) {
    return { success: false, message: `❌ Slot ${slot} is already empty.` };
  }
  const removed = inst.eshopDeck[slot - 1];
  inst.eshopDeck[slot - 1] = null;
  await saveEShopDeck();
  return { success: true, message: `✅ Removed *${removed.cardName}* from eShop slot ${slot}.` };
}

/**
 * Set the price for a card in the eShop deck.
 * Owner-only.
 */
async function eshopSetPrice(slot, price) {
  const inst = getInst();
  if (slot < 1 || slot > 16) {
    return { success: false, message: '❌ Slot must be 1-16.' };
  }
  const entry = inst.eshopDeck[slot - 1];
  if (!entry) {
    return { success: false, message: `❌ Slot ${slot} is empty. Add a card first with \`${P()} t2edeck add <slot> <cardId> <price>\`.` };
  }
  const priceNum = Math.max(1, Math.floor(Number(price) || 0));
  entry.price = priceNum;
  await saveEShopDeck();
  return { success: true, message: `✅ Set price for *${entry.cardName}* (slot ${slot}) to 🎫 ${priceNum} tokens.` };
}

/**
 * Buy a card from the eShop using event tokens.
 * Anyone can use this.
 */
// 💡 2026-10-29 (owner): confirmation before the tokens are spent. (2026-10-31: the one-card-per-person limit was removed.)
const _eshopPending = new Map();   // sender -> { slot, ts }   (first `eshop buy <slot>` arms it, `... confirm` completes it)
const _eshopBusy = new Set();      // senders mid-purchase (blocks parallel double buys)
const ESHOP_CONFIRM_MS = 90 * 1000;

async function eshopBuy(senderJid, slot, confirmed = false) {
  if (shopClosed()) return { success: false, message: '🔒 The eShop is closed while the spin event is running.' };
  if (_eshopBusy.has(senderJid)) return { success: false, message: '⏳ Your purchase is still processing.' };
  _eshopBusy.add(senderJid);
  try { return await _eshopBuyInner(senderJid, slot, confirmed); } finally { _eshopBusy.delete(senderJid); }
}

async function _eshopBuyInner(senderJid, slot, confirmed) {
  await syncEshopSold();
  const inst = getInst();
  if (slot < 1 || slot > 16) {
    return { success: false, message: '❌ Slot must be 1-16.' };
  }
  const entry = inst.eshopDeck[slot - 1];
  if (!entry) {
    return { success: false, message: `❌ Slot ${slot} is empty.` };
  }
  // 💡 2026-10-29 (owner): every token-event card sells ONCE - after that the slot stays on the grid with a SOLD stamp
  if (entry.sold) {
    return { success: false, message: `🛑 *SOLD OUT* - *${entry.cardName}* (slot ${slot}) was already bought. Event cards only sell once.` };
  }

  // (owner 2026-10-31: the one-event-card-per-person rule was scrapped - people can buy as many cards as they can afford)

  // confirmation step
  const pend = _eshopPending.get(senderJid);
  if (!confirmed || !pend || pend.slot !== slot || Date.now() - pend.ts > ESHOP_CONFIRM_MS) {
    _eshopPending.set(senderJid, { slot, ts: Date.now() });
    return {
      success: false,
      message: `⚠️ *CONFIRM PURCHASE*\n\n🎁 *${entry.cardName}* - _${entry.anime}_\n🎫 Price: *${entry.price}* tokens (you have ${economy.getEventTokens(senderJid)})\n\n` +
        `📌 *Rules:*\n• Each card sells *once* - nobody else can get it after you\n• All sales are final\n\n` +
        `✅ To buy it, send: \`${P()} eshop buy ${slot} confirm\` (within 90s)`
    };
  }
  _eshopPending.delete(senderJid);

  const balance = economy.getEventTokens(senderJid); // 💡 47-l2: no registration gate
  if (balance < entry.price) {
    return {
      success: false,
      message: `❌ Insufficient tokens! Need 🎫 ${entry.price}, have 🎫 ${balance}.\nClaim cards during the token event to earn more!`
    };
  }

  // Deduct tokens
  const deducted = economy.removeEventTokens(senderJid, entry.price); // 💡 47-l2
  if (!deducted) {
    return { success: false, message: '❌ Failed to deduct tokens. Try again.' };
  }
  // claim the card synchronously (no await since the entry.sold check above) so two buyers can never both get it
  entry.sold = true; entry.soldTo = senderJid; entry.soldAt = Date.now();

  // Grant the card to the user
  try {
    // Get the card stat to find the next copy number
    // 💡 FIX 2026-08-31 (duplicate copy numbers): read-modify-write across an
    // await let two concurrent buyers compute the SAME copyNumber and rewound
    // each other's counters. Use atomic $inc and read the post-increment value.
    const stat = await getOrInitStat(entry.cardId, entry.tier);
    const updatedStat = await CardStat.findOneAndUpdate(
      { _id: stat._id },
      { $inc: { totalCirculation: 1 } },
      { new: true }
    );
    const copyNumber = (updatedStat && updatedStat.totalCirculation) || (stat.totalCirculation + 1);
    await UserCard.create({ userId: senderJid, cardId: entry.cardId, copyNumber });

    await saveEShopDeck();   // persist the SOLD flag
    const newBalance = economy.getEventTokens(senderJid); // 💡 47-l2
    return {
      success: true,
      message: `✅ *PURCHASE COMPLETE!*\n\n` +
        `🎁 *${entry.cardName}* - _${entry.anime}_\n` +
        `${TIER_STARS[String(entry.tier)] || '✆'} ${TIER_LABEL[String(entry.tier)] || 'TIER ' + entry.tier} | Copy #${copyNumber}\n\n` +
        `🎫 Spent: ${entry.price} tokens\n` +
        `🎫 Remaining: ${newBalance} tokens\n\n` +
        `_Added to your collection!_`
    };
  } catch (err) {
    // Roll back the token deduction if card grant failed
    economy.addEventTokens(senderJid, entry.price); // 💡 47-l2: refund bypasses the gate too
    delete entry.sold; delete entry.soldTo; delete entry.soldAt;   // card goes back on sale
    console.error('[eShop Buy Error]', err);
    return { success: false, message: '❌ Purchase failed - tokens refunded.' };
  }
}

/**
 * 💡 2026-10-29 (owner: "when someone buys it should just automatically be locked"): event cards only enter
 * circulation through the shop, so any unsold slot whose card already has an owner (created after the slot
 * was stocked, when we know when that was) is marked SOLD automatically - covers purchases made before the
 * sold-once rule existed. Runs whenever the shop is viewed or a buy is attempted.
 */
async function syncEshopSold() {
  const inst = getInst();
  let changed = false;
  for (const e of inst.eshopDeck) {
    if (!e || e.sold) continue;
    try {
      const q = { cardId: e.cardId };
      if (e.addedAt) q.createdAt = { $gte: new Date(e.addedAt - 1000) };
      const owner = await UserCard.findOne(q).select('userId createdAt').lean();
      if (owner) { e.sold = true; e.soldTo = owner.userId; e.soldAt = owner.createdAt ? new Date(owner.createdAt).getTime() : Date.now(); changed = true; }
    } catch (err) { /* DB hiccup: leave the slot on sale */ }
  }
  if (changed) await saveEShopDeck();
}

/**
 * Generate the eShop deck image via the Go Image Service.
 * Returns a PNG buffer.
 */
async function generateEShopDeckImage() {
  await syncEshopSold();
  const inst = getInst();
  const cards = inst.eshopDeck
    .map((entry, i) => entry ? { slot: i + 1, ...entry } : null)
    .filter(Boolean);

  const payload = {
    title: '🎁 EVENT SHOP - TOKEN EVENT',
    currency: '🎫 Tokens',
    cards: cards
  };

  try {
    const result = await goService.generateEShopDeck(payload);
    // SOLD stamps + WebM posters (Go can't draw those) - see utils/eshopStamp.js
    return result ? await require('../../../utils/eshopStamp').decorate(result, cards) : result;
  } catch (err) {
    console.error('[eShop] Image generation failed:', err.message);
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
//  ESHOP FLEX VIEW — one WhatsApp message PER card, full art, big & visible
//  (owner 2026-10-20: ".j eshop 1-16 should show the cards individually
//   for ppl to see")
//  Accepted inputs: `eshop 3` | `eshop 2-7` | `eshop 1 - 16` | `eshop all`
//                   | `eshop flex` (all) | `eshop flex 1-16`
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Pure range parser so QA can hammer it without touching a live instance.
 * "3" → {start:3,end:3} · "2-7" → {start:2,end:7} · "16-3" → {start:3,end:16}
 * Out-of-bounds / garbage → null. Slots are hard-bounded 1..16 (deck size).
 */
function parseEshopFlexToken(tok) {
  if (tok === undefined || tok === null) return null;
  const m = /^\s*(\d{1,2})\s*(?:[-–—]\s*(\d{1,2}))?\s*$/.exec(String(tok));
  if (!m) return null;
  const a = parseInt(m[1], 10);
  const b = m[2] ? parseInt(m[2], 10) : a;
  if (isNaN(a) || isNaN(b) || a < 1 || b > 16) return null;
  return a <= b ? { start: a, end: b } : { start: b, end: a };
}

// Flood guard: a 1-16 flex bursts up to 17 messages, so keep a per-chat
// cooldown. Single card views share it — cheap protection against
// `.j eshop 3` spam loops too. Only set when cards will actually send,
// so an empty-range miss doesn't burn the cooldown.
const ESHOP_FLEX_COOLDOWN_MS = 15000;
const eshopFlexLastRun = new Map(); // chatId -> ts

async function eshopFlexView(senderJid, reply, chatId, startSlot, endSlot) {
  const p = P();
  const inst = getInst();
  await syncEshopSold();
  const now = Date.now();
  const single = startSlot === endSlot;
  // only the bulk burst gets throttled — a one-card peek is a normal 1-message view
  if (!single && now - (eshopFlexLastRun.get(chatId) || 0) < ESHOP_FLEX_COOLDOWN_MS) {
    return reply(`⏳  _Flex view just ran here — give it a few seconds_`);
  }

  const entries = [];
  for (let s = startSlot; s <= endSlot; s++) {
    const e = inst.eshopDeck[s - 1];
    if (e) entries.push({ slot: s, ...e });
  }
  if (entries.length === 0) {
    const label = startSlot === endSlot ? `SLOT ${startSlot}` : `SLOTS ${startSlot}-${endSlot}`;
    return reply(`📭  *NOTHING IN ${label}*\n\n🎪 ⟢ _No event cards there right now_\n\n💡 ⟢ _Browse everything with_ \`${p} eshop\``);
  }

  if (!single) eshopFlexLastRun.set(chatId, now);

  const sock = inst.sock_ref;
  if (!sock || typeof sock.sendMessage !== 'function') {
    return reply('⚠️  _Bot is reconnecting — try again in a moment_');
  }

  // Header only for multi-card bursts (instant feedback while media streams out).
  // A single-card view sends JUST the card with its caption — owner 2026-10-20:
  // "it sends one message then another? It should only send the card with its caption"
  if (!single) {
    const tokenBalance = economy.getEventTokens(senderJid); // 💡 47-l2
    const eventActive = await isTokenEventActive();
    const rangeLabel = `${startSlot}-${endSlot}`;
    const header = `${christmas.on() ? '🎄 ' : ''}🎪 *EVENT SHOP — FLEX VIEW* 🎪${christmas.on() ? ' ❄️' : ''}\n` +
      `━━━━━━━━━━━━━━━\n` +
      `🎫 Your Tokens: *${tokenBalance}*\n` +
      `📊 Event Status: ${eventActive ? '🟢 ACTIVE' : '🔴 INACTIVE'}\n` +
      `🃏 Showing *${entries.length}* cards (slots ${rangeLabel})\n\n` +
      `🛒 Buy one: \`${p} eshop buy <slot>\``;
    try { await reply(header); } catch (e) { /* header is cosmetic — cards matter more */ }
  }

  const failed = [];
  for (const entry of entries) {
    if (entry.sold) {   // one purchase per event card: no art, just the stamp
      try { await reply(`🛑 *#${entry.slot} — ${entry.cardName}* · *SOLD*\n_Already bought - event cards only sell once._`); } catch (e) { /* cosmetic */ }
      continue;
    }
    try {
      // Same fetch contract as every other single-card path (spawn/summon/info)
      const res = await getCardMedia({ id: entry.cardId, imageUrl: entry.imageUrl }, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } });
      const buf = Buffer.from(res.data);
      if (!buf || buf.length < 100) throw new Error('empty media');
      const caption = `🃏 *#${entry.slot}* — ${entry.cardName} (T${entry.tier})\n` +
        `📺 ${entry.anime || '—'}\n` +
        `🎫 ${entry.price} tokens\n` +
        `🛒 Buy: \`${p} eshop buy ${entry.slot}\``;
      // Universal magic-sniffing sender: PNG/JPEG → image, GIF → animated
      // image, WebM/MP4 → gifPlayback video (same behavior everywhere)
      await sendCardMedia(sock, chatId, buf, caption);
    } catch (err) {
      console.error(`[eShop] flex slot ${entry.slot} failed:`, err.message);
      failed.push(entry.slot);
    }
    // Gentle pacing — 16 media uploads in one burst trips WA rate limits
    if (entries.length > 1) await new Promise(r => setTimeout(r, 1200));
  }

  if (failed.length) {
    return reply(`⚠️  _Couldn't load slot${failed.length === 1 ? '' : 's'} ${failed.join(', ')} — try again in a moment_`);
  }
}

/**
 * Search for event cards by name and/or anime.
 * Used by `info <name> event | <anime>`.
 */
async function searchEventCards(nameQuery, animeQuery) {
  const inst = getInst();
  const eventCards = inst.EVENT_CARDS || [];

  let results = eventCards;

  // 💡 FIX (2026-10-08): a name query now matches the card name, the EVENT
  // name, AND the anime/series name. Before, only cardName was searched, so
  // `einfo summer` found nothing (the Summer cards are named after their
  // characters, not the event) — the owner saw event search as "all gone".
  if (nameQuery) {
    const nq = nameQuery.toLowerCase();
    results = results.filter(c =>
      c.cardName.toLowerCase().includes(nq) ||
      (c.eventName || '').toLowerCase().includes(nq) ||
      (c.animeName || '').toLowerCase().includes(nq));
  }

  if (animeQuery) {
    const aq = animeQuery.toLowerCase();
    results = results.filter(c =>
      (c.animeName || '').toLowerCase().includes(aq) ||
      (c.eventName || '').toLowerCase().includes(aq));
  }

  return results;
}

// ═══════════════════════════════════════════════════════════════════════════
//  SECTION 4 - COMMAND HANDLERS
// ═══════════════════════════════════════════════════════════════════════════

// GIF Cache
// 💡 AUDIT FIX 2026-08-01 (Round 3): added TTL + timestamp to cache entries.
// Previously entries never expired - every user who ran .coll/.deck added
// a permanent buffer to the Map. On a 954MB box with 3000+ users, this is
// a slow memory leak. Now entries expire after 60s (matches onboarding doc's
// "Hybrid grid 60s cache" note) and a sweeper runs every 2 min.
// 💡 FIX 2026-09-10: 60s → 600s. The deck hash already invalidates on ANY
// collection/deck change, so TTL only bounds staleness - and hybrid renders
// now take 15-60s on heavy decks, so re-rendering every call (old behavior)
// was brutal. 10 minutes makes repeat views instant.
const GIF_CACHE_TTL_MS = 10 * 60 * 1000;
const gifCache = {
    decks: new Map(), // key: userId_deckName, value: { hash: string, buffer: Buffer, ts: number }
    collections: new Map() // key: userId, value: { hash: string, buffer: Buffer, ts: number }
};

// Sweep expired cache entries every 2 min - prevents unbounded growth
setInterval(() => {
    const now = Date.now();
    let decksEvicted = 0, collsEvicted = 0;
    for (const [key, entry] of gifCache.decks.entries()) {
        if (now - (entry.ts || 0) > GIF_CACHE_TTL_MS) {
            gifCache.decks.delete(key);
            decksEvicted++;
        }
    }
    for (const [key, entry] of gifCache.collections.entries()) {
        if (now - (entry.ts || 0) > GIF_CACHE_TTL_MS) {
            gifCache.collections.delete(key);
            collsEvicted++;
        }
    }
    if (decksEvicted > 0 || collsEvicted > 0) {
        console.log(`🃏 [GifCache] Swept ${decksEvicted} deck + ${collsEvicted} collection entries (TTL ${GIF_CACHE_TTL_MS/1000}s).`);
    }

    // 💡 FIX 2026-08-31: sweep EXPIRED card spawns + stale pendingBurns.
    // activeSpawns entries were only removed when someone tried to CLAIM that
    // exact card - unclaimed spawns (expired after 30 min) stayed in the Map
    // forever, each pinning the full card object + a live CardStat Mongoose
    // doc. On a 954MB box this is a slow unbounded leak (~3 spawns/hour per
    // group, forever). pendingBurns entries likewise never expired if the
    // owner never accepted/declined.
    let spawnsSwept = 0, burnsSwept = 0;
    for (const [, inst] of instances) {
        if (inst.activeSpawns) {
            for (const [key, spawn] of inst.activeSpawns.entries()) {
                if (!spawn || Date.now() > (spawn.expiresAt || 0)) {
                    inst.activeSpawns.delete(key);
                    spawnsSwept++;
                    // 💡 FIX 2026-10-08 ("cards randomly disappearing"): say
                    // WHY the card is gone instead of silently deleting it,
                    // and drop the persisted doc so it can't resurrect.
                    if (spawn && inst.sock_ref && spawn.groupJid) {
                        CardSpawn.deleteOne({ key }).catch(() => {});
                        Promise.resolve(
                            inst.sock_ref.sendMessage(spawn.groupJid, {
                                text: `⌛ *${spawn.card?.cardName || 'A card'}* went unclaimed and slipped away.\n_Next spawn could be yours - keep an eye out!_`,
                            })
                        ).catch(() => {});
                    }
                }
            }
        }
        if (inst.pendingBurns) {
            const BURN_TTL = 10 * 60 * 1000; // 10 min to accept a burn
            for (const [key, req] of inst.pendingBurns.entries()) {
                if (!req || (req.ts && Date.now() - req.ts > BURN_TTL)) {
                    inst.pendingBurns.delete(key);
                    burnsSwept++;
                }
            }
        }
    }
    if (spawnsSwept > 0 || burnsSwept > 0) {
        console.log(`🃏 [SpawnSweep] Swept ${spawnsSwept} expired spawn(s) + ${burnsSwept} stale burn request(s).`);
    }
}, 2 * 60 * 1000);

function getDeckHash(cards) {
    return cards.map(c => c.cardId + (c.isLocked ? 'L' : 'U')).join('|');
}

// ── 💡 OWNER BRIEF 2026-10-09 §1: resilient card-name matching ─────────────
// "olivier armstrong" must hit "Olivier Mira Armstrong" (missing middle
// names, word order, punctuation, quote chars). Tokens AND-match, results
// ranked by relevance. Used by info / cs / ci / series.
function _nameTokens(q) {
    return String(q || '').toLowerCase().replace(/["'`\u2018\u2019\u201C\u201D]/g, ' ')
        .split(/[^a-z0-9]+/).filter(t => t.length >= 2);
}
function _cardMatchesTokens(card, tokens, includeSeries) {
    if (!tokens.length) return true;
    const name = String(card.cardName || '').toLowerCase();
    const hay = includeSeries ? `${name} ${String(card.animeName || '').toLowerCase()}` : name;
    return tokens.every(t => hay.includes(t));
}
function _cardRelevance(card, tokens) {
    const name = String(card.cardName || '').toLowerCase();
    const q = tokens.join(' ');
    if (q && name === q) return 0;
    if (q && name.startsWith(q)) return 1;
    if (tokens.length && tokens.every(t => name.includes(t))) return 2;
    return 3;
}

function sendUsage(reply, cmd, usage, example) {
  let msg = `📖  *USAGE*\n\n`;
  msg += `⌨️ ⟢ *Command:* \`${cmd}\`\n`;
  msg += `🧭 ⟢ *Usage:* \`${usage}\`\n`;
  msg += `📝 ⟢ *Example:* \`${example}\`\n\n`;
  msg += `💡 ⟢ _Make sure you are using the correct indices from your collection or deck._`;
  return reply(msg);
}

async function cmdClaim(args, senderJid, reply, chatId, m) {
  const inst = getInst();
  const claimRecvAt = Date.now();
  const cardIdInput = args.join('').trim();
  if (!cardIdInput) return sendUsage(reply, `${P()} claim`, `${P()} claim <card-id>`, `${P()} claim 3-04521`);

  // Try exact match with composite key
  const exactKey = `${chatId}_${cardIdInput}`;
  let spawn = inst.activeSpawns.get(exactKey);
  
  if (!spawn) {
      // Find case-insensitive match for this chat
      const foundKey = Array.from(inst.activeSpawns.keys()).find(k => {
          return k.toLowerCase() === exactKey.toLowerCase() || (k.startsWith(chatId + '_') && k.split('_')[1].toLowerCase() === cardIdInput.toLowerCase());
      });
      if (foundKey) spawn = inst.activeSpawns.get(foundKey);
  }

  if (!spawn || Date.now() > spawn.expiresAt) {
    if (spawn) inst.activeSpawns.delete(`${chatId}_${spawn.card.id}`);
    claimMonitor.recordClaim({ botId: botConfig.getBotId(), chatId, senderJid, m, args, spawn: null, receivedAt: claimRecvAt });
    return reply(`❌  *CARD NOT FOUND*\n\n🆔⟢ *ID:* \`${cardIdInput}\`\n📍 ⟢ _No active card in this group_`);
  }

  // 💡 FIX 2026-08-31 (claim race): remove the spawn from activeSpawns
  // IMMEDIATELY - BEFORE any await. Previously the delete happened after
  // 3 awaits (findOne/create/save); two players claiming in the same tick
  // both passed the check and BOTH created a UserCard with the same
  // copyNumber. Now the first claimer atomically "takes" the spawn; if the
  // DB write then fails we restore it (rollback) so the spawn isn't lost.
  const claimKey = `${chatId}_${spawn.card.id}`;
  inst.activeSpawns.delete(claimKey);
  claimMonitor.recordClaim({ botId: botConfig.getBotId(), chatId, senderJid, m, args, spawn, receivedAt: claimRecvAt });

  // 💡 RESTART-SAFE SPAWNS (2026-10-08): spawns restored from the CardSpawn
  // collection after a restart carry no Mongoose stat doc - resolve it here
  // so the atomic $inc below (and the rarity label) still work.
  if (!spawn.stat) {
    spawn.stat = await CardStat.findOne({ cardId: spawn.card.id })
      || await getOrInitStat(spawn.card.id, spawn.card.tier);
  }

  try {
    // Check if the user already owns at least one copy of this card.
    const alreadyOwned = await UserCard.findOne({ ...(await ownerOf(senderJid)), cardId: spawn.card.id }).lean();

    await UserCard.create({ userId: senderJid, cardId: spawn.card.id, copyNumber: spawn.copyNumber });
    // 💡 FIX 2026-08-31 (stale stat write): spawn.stat is a Mongoose doc loaded
    // at SPAWN time (up to 30 min stale). Full-document save() rewound
    // totalSpawned/uniqueOwners when the same card spawned again meanwhile,
    // causing duplicate copy numbers. Use atomic $inc instead.
    await CardStat.updateOne(
      { _id: spawn.stat._id },
      {
        $inc: {
          totalCirculation: 1,
          uniqueOwners: alreadyOwned ? 0 : 1,
        },
      }
    );
    // 💡 RESTART-SAFE SPAWNS (2026-10-08): claim fully succeeded - drop the
    // persisted doc. On rollback below the doc stays, so a retried claim
    // still works after a restart.
    await CardSpawn.deleteOne({ key: claimKey }).catch(() => {});

    // 💡 TOKEN DROP (2026-10-08 requirements doc §2 + §4):
    // Single deterministic layer - a spawn is marked hasToken at SPAWN time
    // (EVERY spawn while an event is active — see doSpawn, owner 2026-10-30
    // v6; was 1-in-2). On claim, if the event is active AND the spawn is
    // token-bearing, grant the tier-keyed payout. No RNG layer.
    // §4: the message simply tells the player they received an Event Token -
    // it must NOT reveal the spawn rate, probability, or the mechanic.
    let tokenMsg = '';
    let spinDrops = [];
    try {
      // EVENT-SCOPED (owner 2026-10-30 19:21Z Mellow): event gate restored —
      // token-bearing claims pay only while the event is active.
      const eventActive = await isTokenEventActive();
      if (eventActive && spawn.hasToken) {
        if (shopOn()) {
          // 💡 OWNER 2026-10-28 v3: guaranteed tier-keyed payout, per-GC mode
          // (low = 3/5/7/11/17 v5 · high = 5/10/15/20/25/30). Mods: `.j event rate`.
          const _tokAmt = tokenPayFor(chatId, spawn.card && spawn.card.tier);
          economy.addEventTokens(senderJid, _tokAmt); // 💡 47-l2: registration-gate-free grant
          const balance = economy.getEventTokens(senderJid);
          tokenMsg = `\n\n🎫 +${_tokAmt} *Event Token${_tokAmt === 1 ? '' : 's'}!* (Total: ${balance})\n_Spend them with \`${P()} eshop\`._`;
        }
        if (spinOn()) {
          try {
            const drop = await spinEvent.onClaim({ senderJid, chatId, prefix: P() });
            tokenMsg += drop.msg;
            spinDrops = drop.kinds;
          } catch (spinErr) { console.error('[spin] drop failed:', spinErr.message); }
        }
      }
      if (spawn.spinGuaranteed && !spinDrops.includes('spin')) {
        try {
          const drop = await spinEvent.onClaim({ senderJid, chatId, prefix: P(), guaranteed: true });
          tokenMsg += drop.msg;
          spinDrops = spinDrops.concat(drop.kinds);
        } catch (spinErr) { console.error('[spin] guaranteed drop failed:', spinErr.message); }
      }
    } catch (tokenErr) {
      // Don't fail the claim if token drop fails
      console.error('[Token Drop Error]', tokenErr.message);
    }

    const rarity = getRarityLabel(spawn.copyNumber, spawn.stat.maxCopies);
    const _claimTier = String(spawn.card.tier);
      const _claimLabel = TIER_LABEL[_claimTier] || `TIER ${_claimTier}`;
      // 💡 STYLE 2026-10-08 (owner spec): universal claim card — same field
      // emojis + ⟢ arrow as CARD DETAIL. rarity.emoji leads the header
      // (💠 for a solo copy, matching the owner's sample). Tier label is
      // single-spaced like the owner's "TIER III" sample (TIER_LABEL table
      // carries double spaces - normalize).
      const _claimTierLabel = String(_claimLabel).replace(/\s+/g, ' ').trim();
      // 💡 OWNER 2026-10-26: the CLAIMED card must TAG the person who claimed
      // it — header carries "@DisplayName" and the mentions array carries the
      // jid (same proven pattern as gift / cardmod add / rc), so the message
      // pings the claimer instead of scrolling past them.
      const claimSent = await reply(`${rarity.emoji}  ${christmas.on() ? '🎁 ' : ''}*CLAIMED by @${economy.getDisplayName(senderJid)}*${christmas.on() ? ' 🎄' : ''}\n\n🏷️⟢ _${spawn.card.cardName}_\n📺 ⟢ _${spawn.card.animeName}_\n\n🏆 _${_claimTierLabel}_  ⟢  🔢 _#${spawn.copyNumber}_\n        \`${rarity.label}\`\n\n📦 _Added to collection_${tokenMsg}`, { mentions: [senderJid] });
      for (const kind of spinDrops) sendTokenClip(chatId, kind, economy.getDisplayName(senderJid), senderJid);
      return claimSent;
  } catch (err) {
    console.error('[Claim Error]', err);
    // 💡 FIX 2026-08-31 (rollback): restore the spawn so a transient DB
    // failure doesn't destroy the card for everyone in the group.
    // Only restore if nobody else has claimed it in the meantime.
    if (!inst.activeSpawns.has(claimKey)) {
      inst.activeSpawns.set(claimKey, spawn);
    }
    return reply(`❌  *CLAIM FAILED*\n\n📍 ⟢ _The card slipped away — it is back up for grabs_`);
  }
}

function sendTokenClip(chatId, kind, name, jid) {
  const inst = getInst();
  spinEvent.renderToken(kind)
    .then((mp4) => inst.sock_ref.sendMessage(chatId, { video: mp4, gifPlayback: true, mimetype: 'video/mp4', caption: kind === 'legendary' ? '🌈 *LEGENDARY TOKEN*' : '🔴 *SPIN TOKEN*', mentions: [jid] }))
    .catch((e) => console.error('[spin] token clip failed:', e.message));
}

function getTopCards(cards) {
  // 💡 FIX: Added 'E' (Event) tier to the sort order. Event cards are
  // special and should sort just below S-tier (rarity-wise they're
  // unique event rewards). Previously they got tier 0 and sank to the
  // bottom of collection highlights, making them invisible in the GIF.
  const tierOrder = { 'S': 8, 'E': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2, '1': 1 };
  return [...cards].sort((a, b) => {
    const cardA = CARD_INDEX()[a.cardId];
    const cardB = CARD_INDEX()[b.cardId];
    const tA = tierOrder[cardA?.tier] || 0;
    const tB = tierOrder[cardB?.tier] || 0;
    if (tA !== tB) return tB - tA;
    return (b.copyNumber || 0) - (a.copyNumber || 0);
    // 💡 Top 12 cards for the 4×3 grid (matches Go grid renderer)
  }).slice(0, 12);
}

// getTopImageUrls (raw shoob URLs) was retired 2026-12-29: the CF wall 403s
// every one of them. Grids now resolve tiles through getTopTiles() - mirror
// art inline, placeholder tiles for the rest, zero network.

/**
 * Universal card-media sender - sniffs the buffer's magic bytes and picks
 * the WhatsApp message shape that actually renders/animates.
 *
 * 💡 FIX 2026-10-08 (owner: "some cards wouldn't show their gifs" +
 * "coll and deck: some animated cards don't animate"): every fallback path
 * used to send raw bytes as { image, mimetype: 'image/jpeg' }. For .webm
 * sources that produced a BLANK card plus the log line "buildThumbnail
 * failed (Mime type video/webm does not support decoding)"; for .gif
 * sources WhatsApp treated it as a broken static image. Now:
 *   - PNG/JPEG            → { image }
 *   - GIF (GIF8 magic)    → { image, gifPlayback: true }   (animates)
 * 💡 FIX 2026-10-21 (owner: ".j eshop some cards aren't showing, 9 and 4"):
 * WebM was still shipped RAW as {video} — WhatsApp cannot decode WebM, so
 * the T6 shop cards (E-03004/E-03000) arrived as invisible bubbles. Now:
 *   - WebM (EBML)         → ffmpeg remux → { video, gifPlayback, video/mp4 }
 *                           (falls back to poster PNG, then an honest text)
 *   - MP4 (ftyp)          → { video, gifPlayback, mimetype video/mp4 }
 *   - anything else       → { image } (never raw video — always white-boxed)
 * This is the single sender for every card fallback path so the render
 * behavior can never drift between spawn / coll / deck / info again.
 */
// CARD STATIC PREPARE (owner 2026-12-05 Mellow, round 2): every static
// card image goes through the sharp worker ALWAYS — (1) alpha is flattened
// onto white and the result re-encoded as opaque JPEG, because WhatsApp's
// Dec-2025 client update renders transparent PNGs composited onto dark
// surfaces and sizes their bubbles oddly ("cards look weird" — thumbnail
// and full view).
// ANY failure returns the original buffer — decoration must never break a
// card post. Animated art (GIF/WebM/MP4) is intentionally left alone.
function isTallImage(buf) {
  try {
    const d = require('../../../utils/mediaDims').fromSource(buf);
    return !!(d && d.width && d.height / d.width > 0.8);
  } catch (e) { return true; }
}

function pngHasAlpha(buf) {
  if (!(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47)) return false;
  const colorType = buf[25];
  if (colorType === 4 || colorType === 6) return true;
  const idat = buf.indexOf('IDAT');
  const end = idat > 0 ? idat : Math.min(buf.length, 4096);
  const trns = buf.indexOf('tRNS');
  return trns > 0 && trns < end;
}

const _cardPrepCache = new Map(); // sha1:theme -> prepared buffer (bounded)
async function cardStaticPrepare(buf, chatId) {
  try {
    if (!Buffer.isBuffer(buf)) return buf;
    // 💡 FIX 2026-12-25 (owner: "cards weirdly presented"): the regular-card mirror serves WebP — accept it here so
    // the 1010x1191 canvas render actually runs for webp art (sharp decodes webp natively). Previously webp bailed
    // out raw: no canvas, no decoration, undecorated transparent art straight to WhatsApp.
    const _isPngM = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47;
    const _isJpgM = buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF;
    const _isWebpM = buf.length > 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
                     buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;
    if (!_isPngM && !_isJpgM && !_isWebpM) return buf; // static images only (PNG/JPEG/WebP)
    // 📐 NATIVE CARDS (2026-12-05, owner: "other communities' cards have the correct dimensions"): outside the Christmas theme a
    // card is sent EXACTLY as its art is - same pixels, same aspect, same transparency, no flatten, no padding. The previous
    // flatten + 5:4 blur-pad shrank every portrait card to ~60% width. CARD_NATIVE=flat restores the old flatten-only behaviour.
    const flat = process.env.CARD_NATIVE === 'flat';
    // 🃏 grid-style canvas (default; CARD_CANVAS=0 = send the raw art): same fixed width / ratio / dark background as the collection grid
    if (process.env.CARD_CANVAS !== '0') {
      try {
        const ck = 'cv:' + require('crypto').createHash('sha1').update(buf).digest('hex');
        let cb = _cardPrepCache.get(ck);
        if (!cb) {
          const cres = await sharpChild.runJob('card-canvas', buf, {});
          cb = (cres && cres.changed && cres.buf) ? Buffer.from(cres.buf) : buf;
          if (_cardPrepCache.size > 120) _cardPrepCache.clear();
          _cardPrepCache.set(ck, cb);
        }
        buf = cb;
      } catch (e) { /* fall through with the raw art */ }
    }
    if (!christmas.on(chatId) && (!flat || !pngHasAlpha(buf))) return buf;
    const crypto = require('crypto');
    const sha = crypto.createHash('sha1').update(buf).digest('hex');
    const theme = christmas.on(chatId) ? 'x' : 'p';
    const key = `${sha}:${theme}:${flat ? 'f' : 'n'}`;
    const hit = _cardPrepCache.get(key);
    if (hit) return hit;
    const res = await sharpChild.runJob('card-static-prepare', buf, { xmas: theme === 'x', keepAlpha: !flat });
    const out = (res && res.buf) ? res.buf : buf;
    if (res && res.buf && theme === 'x') christmas.markDecorated(out);
    if (_cardPrepCache.size > 120) _cardPrepCache.clear();
    _cardPrepCache.set(key, out);
    return out;
  } catch (e) {
    return buf; // fail-open: undecorated card still posts
  }
}

async function sendCardMedia(sock, chatId, buffer, caption, mentions) {
  const m = mentions ? { mentions } : {};
  const isPng  = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47;
  const isJpeg = buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF;
  const isWebp = buffer.length > 12 && buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
                 buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50;
  if (isPng || isJpeg || isWebp) {
    const decorated = await cardStaticPrepare(buffer, chatId);
    // label the bytes with their REAL type: Baileys defaults every image to image/jpeg, so transparent PNG cards went out as
    // "jpeg" - the one protocol-level difference from a normal bot's card
    const dPng = decorated[0] === 0x89 && decorated[1] === 0x50 && decorated[2] === 0x4E && decorated[3] === 0x47;
    // 💡 FIX 2026-12-25 (owner: "cards weirdly presented + white blank thumbnails"): webp cards used to fall through RAW
    // and go on the wire labeled image/jpeg (Baileys default) — VP8 bytes as JPEG = WhatsApp renders them weird/blank.
    // Canvas render now runs for webp; if it still skipped (non-portrait art / worker down) the honest image/webp mime
    // makes WhatsApp decode the bytes correctly instead of choking on them.
    const dWebp = decorated.length > 12 && decorated[0] === 0x52 && decorated[1] === 0x49 && decorated[2] === 0x46 && decorated[3] === 0x46 &&
                  decorated[8] === 0x57 && decorated[9] === 0x45 && decorated[10] === 0x42 && decorated[11] === 0x50;
    const dMime = dPng ? 'image/png' : (dWebp ? 'image/webp' : 'image/jpeg');
    try { const d = require('../../../utils/mediaDims').fromSource(decorated); if (process.env.CARD_SEND_LOG === '1') console.log(`[CardSend] ${d ? d.width + 'x' + d.height : '?'} ${dPng ? 'png' : (dWebp ? 'webp' : 'jpeg')} ${decorated.length}B`); } catch (e) { /* log only */ }
    return await sock.sendMessage(chatId, { image: decorated, mimetype: dMime, caption, ...m });
  }
  const isGif  = buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38; // 'GIF8'
  if (isGif) {
    return await sock.sendMessage(chatId, { image: buffer, gifPlayback: true, caption, ...m });
  }
  // 💡 FIX 2026-10-21 (owner: ".j eshop some cards aren't showing, 9 and 4"):
  // the two T6 deck cards (E-03004 Sylphiette, E-03000 Kurisu) are shoob
  // *.webm files and WhatsApp CANNOT render WebM — the old code shipped the
  // raw webm bytes as {video} and they arrived as an invisible/broken bubble.
  // Route WebM through the local-ffmpeg → H.264 mp4 pipeline (identical to
  // the proven mentoringCommands fix for this exact card, 2026-10-08) so the
  // card plays as an animated GIF-style video. Poster frame / honest text
  // fallbacks guarantee the slot is never silently invisible again.
  const isWebm = buffer[0] === 0x1A && buffer[1] === 0x45 && buffer[2] === 0xDF && buffer[3] === 0xA3; // EBML
  const isMp4  = buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70; // 'ftyp'
  if (isWebm || isMp4) {
    let mp4 = buffer;
    if (isWebm) {
      mp4 = await animatedMedia.webmToMp4(buffer);
      if (!mp4) {
        // remux refused — show the static first frame instead of nothing
        const poster = await animatedMedia.webmPoster(buffer);
        if (poster) {
          return await sock.sendMessage(chatId, { image: poster, caption, ...m });
        }
        return await sock.sendMessage(chatId, { text: `${caption}\n\n⚠️  _Animated card art couldn't be processed right now — try again soon_` });
      }
    }
    return await sock.sendMessage(chatId, {
      video: await animatedMedia.frameMp4(mp4),
      gifPlayback: true,
      mimetype: 'video/mp4',
      caption,
      ...m,
    });
  }
  // Unknown bytes (webp/avif/html…) used to fall through as {video}, which
  // always white-screened. An image message is the only remaining chance of
  // a visible render, so that's the default now — never raw video.
  return await sock.sendMessage(chatId, { image: buffer, caption, ...m });
}

async function cmdCardsTier(senderJid, reply, chatId) {
  const inst = getInst();
  const p = P();
  const owned = await UserCard.find({ ...(await ownerOf(senderJid)), inMainDeck: false, inCustomDeck: false, forSale: false }).sort({ createdAt: 1, _id: 1 });
  if (!owned.length) return reply(`📭  *COLLECTION EMPTY*\n\n💡 ⟢ _Claim cards from group spawns to start collecting_`);

  // Group by Tier
  // 💡 FIX: Added 'E' (Event) tier. Previously event cards were silently
  // dropped from the tier view because `tiers[String(card.tier)]` was
  // undefined for 'E', so the `if (tiers[t])` check skipped them.
  const tiers = { 'S': [], 'E': [], '6': [], '5': [], '4': [], '3': [], '2': [], '1': [] };
  const tierEmoji = { 'S': '👑', 'E': '🎁', '6': '💎', '5': '✨', '4': '🎗', '3': '🔮', '2': '🌈', '1': '🎴' };
  
  owned.forEach((uc, i) => {
    const card = CARD_INDEX()[uc.cardId];
    if (card) {
      const t = String(card.tier);
      if (tiers[t]) tiers[t].push({ name: card.cardName, index: i + 1 });
    }
  });

  let finalMsg = `🃏 *Cards | Tier View*\n\n`;
  // 💡 FIX: Added 'E' to the iteration order (right after S)
  for (const t of ['S', 'E', '6', '5', '4', '3', '2', '1']) {
    if (tiers[t].length > 0) {
      const label = TIER_LABEL[t] || `TIER ${t}`;
      finalMsg += `${tierEmoji[t]} *${label}*\n`;
      tiers[t].forEach((item) => {
        finalMsg += `*#${item.index} ⟢ ${item.name}*\n`;
      });
      finalMsg += `\n`;
    }
  }

  finalMsg += `*[Use ${p} coll <card_index> to see more detail about this card]*`;

  // GIF generation for Tier View (Top 6 Highlights)
  const topCards = getTopCards(owned);
  const imageUrls = await getTopTiles(topCards);
  if (imageUrls.length > 0) {
    const currentHash = getDeckHash(topCards);
    const cached = gifCache.collections.get(senderJid);
    
    let gifBuffer;
    if (cached && cached.hash === currentHash && (Date.now() - (cached.ts || 0)) < GIF_CACHE_TTL_MS) {
        gifBuffer = cached.buffer;
    } else {
        gifBuffer = await goService.generateCardGrid(imageUrls, "COLLECTION HIGHLIGHTS");
        if (gifBuffer) gifCache.collections.set(senderJid, { hash: currentHash, buffer: gifBuffer, ts: Date.now() });
    }

    if (gifBuffer) {
      return await inst.sock_ref.sendMessage(chatId, { image: await cardStaticPrepare(gifBuffer, chatId), caption: finalMsg });
    }
  }

  return reply(finalMsg);
}

// ═══════════════════════════════════════════════════════════════════════════
//  USER RENDER MODE PREFERENCE (hybrid vs static)
// ═══════════════════════════════════════════════════════════════════════════
// Added 2026-07-27 when hybrid became the default rendering mode.
// Persists per-user preference in MongoDB System collection so it survives
// bot restarts. In-memory cache in inst.userRenderModes avoids DB hits on
// every .jk coll / .jk deck invocation.
//
// Default = 'hybrid' (the new animated MP4 grid)
// Toggle via: .jk anim on | .jk anim off | .jk anim (status)
// One-shot override via: .jk coll --static | .jk coll --anim

async function getUserRenderMode(userId) {
  const inst = getInst();
  if (inst.userRenderModes.has(userId)) {
    return inst.userRenderModes.get(userId);
  }
  // Lazy load from DB
  const id = botConfig.getBotId();
  try {
    const doc = await System.findOne({ key: `card_render_mode_${id}_${userId}` }).lean();
    const mode = doc?.value === 'static' ? 'static' : 'hybrid';
    inst.userRenderModes.set(userId, mode);
    return mode;
  } catch (e) {
    // DB read failed - default to hybrid (best experience)
    return 'hybrid';
  }
}

async function setUserRenderMode(userId, mode) {
  const inst = getInst();
  const id = botConfig.getBotId();
  try {
    await System.findOneAndUpdate(
      { key: `card_render_mode_${id}_${userId}` },
      { value: mode },
      { upsert: true }
    );
  } catch (e) {
    console.error(`[cardSystem] failed to persist render mode for ${userId}:`, e.message);
  }
  inst.userRenderModes.set(userId, mode);
}

/**
 * cmdAnim - `.jk anim [on|off|status]` - toggle per-user render mode.
 *   .jk anim           → show current status
 *   .jk anim on         → enable animated hybrid (DEFAULT)
 *   .jk anim off        → switch to static PNG
 *   .jk anim hybrid     → alias for 'on'
 *   .jk anim static     → alias for 'off'
 */
async function cmdAnim(senderJid, reply, chatId, args = []) {
  const p = P();
  const sub = args[0]?.toLowerCase();

  if (sub === 'on' || sub === 'hybrid' || sub === 'anim') {
    await setUserRenderMode(senderJid, 'hybrid');
    return reply(
      `🎬 *Animated Hybrid - ENABLED*\n\n` +
      `${p} coll and ${p} deck will now produce animated MP4s by default.\n\n` +
      `*Commands:*\n` +
      `• \`${p} anim off\` - switch to static PNG\n` +
      `• \`${p} coll --static\` - one-shot static (overrides preference)\n` +
      `• \`${p} coll --anim\` - one-shot hybrid (overrides preference)`
    );
  }

  if (sub === 'off' || sub === 'static') {
    await setUserRenderMode(senderJid, 'static');
    return reply(
      `🖼️ *Static PNG - ENABLED*\n\n` +
      `${p} coll and ${p} deck will now produce static PNGs by default.\n\n` +
      `*Commands:*\n` +
      `• \`${p} anim on\` - switch back to animated hybrid (default)\n` +
      `• \`${p} coll --anim\` - one-shot hybrid (overrides preference)\n` +
      `• \`${p} coll --static\` - one-shot static (overrides preference)`
    );
  }

  // No arg (or unknown arg) - show current status
  const mode = await getUserRenderMode(senderJid);
  const isHybrid = mode === 'hybrid';
  return reply(
    `🎬 *Card Render Mode*\n\n` +
    `Current: *${isHybrid ? 'Animated Hybrid (MP4)' : 'Static PNG'}*\n\n` +
    `*Commands:*\n` +
    `• \`${p} anim on\` - animated hybrid (default)\n` +
    `• \`${p} anim off\` - static PNG\n` +
    `• \`${p} coll --static\` - one-shot static\n` +
    `• \`${p} coll --anim\` - one-shot hybrid`
  );
}

async function cmdColl(senderJid, reply, chatId, args = []) {
  console.log(`🃏 [cmdColl] ENTERED | senderJid=${senderJid?.split('@')[0]} | args=${JSON.stringify(args)}`);
  const inst = getInst();
  const p = P();

  // 💡 FEATURE 2026-07-27: hybrid is now the DEFAULT render mode.
  // User can toggle globally via .jk anim on|off (persists in MongoDB).
  // One-shot overrides:
  //   .jk coll --anim     → force hybrid this once (regardless of preference)
  //   .jk coll --static   → force static PNG this once
  //   .jk coll -a         → shortcut for --anim
  //   .jk coll -s         → shortcut for --static
  // If no flag: use user's saved preference (default = hybrid).
  let useHybridAnim;
  const animFlagIdx = args.findIndex(a => a === '--anim' || a === '-a' || a === '--animated');
  const staticFlagIdx = args.findIndex(a => a === '--static' || a === '-s');
  if (animFlagIdx !== -1) {
    useHybridAnim = true;
    args.splice(animFlagIdx, 1);
    console.log(`🃏 [cmdColl] --anim flag (one-shot override) → hybrid`);
  } else if (staticFlagIdx !== -1) {
    useHybridAnim = false;
    args.splice(staticFlagIdx, 1);
    console.log(`🃏 [cmdColl] --static flag (one-shot override) → static`);
  } else {
    // No flag - use user's saved preference
    const mode = await getUserRenderMode(senderJid);
    useHybridAnim = (mode === 'hybrid');
    console.log(`🃏 [cmdColl] user preference: ${mode}`);
  }

  if (args.length > 0) {
    const input = args[0];
    if (input === '--tier') return cmdCardsTier(senderJid, reply, chatId);

    // 💡 FEATURE 2026-10-29 (owner: ".j coll 1,2,3 make it a collection
    // collage like the deck or collection ones — images easier with their
    // Location and Id stated under them"): comma-separated picks render ONE
    // labeled collage grid instead of N separate sends. Parts can be coll
    // indices (1,2,3) or card ids (E-03004,...). Every tile states its coll
    // id under the image so the numbers feed straight into
    // `cdeck <deck> add <coll#>`.
    const joinedArgs = args.join('').replace(/\s+/g, '');
    if (joinedArgs.includes(',')) {
      const parts = joinedArgs.split(',').filter(Boolean);
      const listedPicks = await getNumberedCollection(senderJid); // same numbering as the bare view
      const picks = [];
      const errors = [];
      const seenIds = new Set();
      for (const part of parts) {
        if (picks.length >= 12) { errors.push(`⚠️ Collage cap is 12 — extra picks were skipped`); break; }
        let pickUc = null;
        let locLabel = null;
        if (/^\d+$/.test(part)) {
          const idx = parseInt(part);
          pickUc = listedPicks[idx - 1];
          locLabel = `Coll #${idx}`;
          if (!pickUc) errors.push(`❌ #${idx} — not in your collection`);
        } else {
          pickUc = await UserCard.findOne({ ...(await ownerOf(senderJid)), cardId: part });
          if (pickUc && !CARD_INDEX()[pickUc.cardId]) pickUc = null;
          locLabel = part.toUpperCase();
          if (!pickUc) errors.push(`❌ ${part} — not found`);
        }
        if (!pickUc || seenIds.has(String(pickUc._id))) continue;
        seenIds.add(String(pickUc._id));
        picks.push({ uc: pickUc, card: CARD_INDEX()[pickUc.cardId], locLabel });
      }
      if (!picks.length) {
        return reply(`📭  *NO CARDS PICKED*\n\n${errors.join('\n') || 'Nothing matched.'}\n\n💡 ⟢ _Try:_ \`${p} coll 1,2,3\``);
      }

      const pickUrls = [];
      for (const pk of picks) {
        pickUrls.push(await gridTileFromCard(pk.card, {
          animated: isAnimatedCard(pk.card),
          name: pk.card.cardName || '',
          tier: String(pk.card.tier || ''),
          // 💡 per-tile label: Location + Id under each image (owner spec)
          sub: `📍 ${pk.locLabel}`,
        }));
      }

      let cap = `🎴 *COLLECTION PICKS*\n━━━━━━━━━━━━━━━\n\n`;
      picks.forEach((pk, i) => {
        cap += `*${i + 1}.* 🏷️ _${pk.card.cardName}_ (T${pk.card.tier}) · 📍 _${pk.locLabel}_\n`;
      });
      if (errors.length) cap += `\n${errors.join('\n')}\n`;
      cap += `\n💡 ⟢ _Detail:_ \`${p} coll <id>\` · _Deck it:_ \`${p} cdeck <deck> add <id>\``;

      console.log(`🃏 [cmdColl] picks collage: ${picks.length} card(s), mode=${useHybridAnim ? 'hybrid' : 'static'}`);
      let pickBuf = null;
      let pickContentType = null;
      if (useHybridAnim) {
        const pickHybrid = await goService.generateHybridGrid(pickUrls, 'COLLECTION PICKS');
        if (pickHybrid) { pickBuf = pickHybrid.buffer; pickContentType = pickHybrid.contentType; }
      }
      if (!pickBuf) pickBuf = await goService.generateCardGrid(pickUrls, 'COLLECTION PICKS');
      if (pickBuf) {
        const isVideo = pickContentType && pickContentType.includes('video');
        console.log(`🃏 [cmdColl] sending picks collage (${isVideo ? 'video' : 'image'})`);
        if (isVideo) return await inst.sock_ref.sendMessage(chatId, { video: await animatedMedia.frameMp4(pickBuf), gifPlayback: true, caption: cap });
        return await inst.sock_ref.sendMessage(chatId, { image: await cardStaticPrepare(pickBuf, chatId), caption: cap });
      }
      console.log(`🃏 [cmdColl] picks collage render failed - text fallback`);
      return reply(cap); // renderer down — text list still carries Location + Id
    }

    let uc = null;
    let collIndex = null;
    if (input.includes('-')) uc = await UserCard.findOne({ ...(await ownerOf(senderJid)), cardId: input });
    else {
      const idx = parseInt(input);
      if (!isNaN(idx)) {
        // 💡 FIX 2026-10-08: index against the SAME list the collection prints.
        uc = (await getNumberedCollection(senderJid))[idx - 1];
        collIndex = idx;
      }
    }
    if (uc && !CARD_INDEX()[uc.cardId]) {
      // 💡 Orphaned card: its id vanished from the source catalog (e.g. the
      // site deleted it). Keep it stored, but say so instead of crashing.
      return reply(`⚠️ *${uc.cardId}* is no longer in the card database (the source catalog removed it).\nYour copy is still safely stored in your collection data.`);
    }
    if (uc) {
      const card = CARD_INDEX()[uc.cardId];
      const stat = await CardStat.findOne({ cardId: uc.cardId });
      const ownerName = await getUserName(uc.userId);
      const caption = buildCardDetailCaption(card, uc, stat, 'Collection', collIndex, ownerName);
      try {
        if (isAnimatedCard(card)) {
          const gifBuffer = await getMirrorAnimatedBuf(card);
          if (gifBuffer) {
            return await sendCardMedia(inst.sock_ref, chatId, gifBuffer, caption, [uc.userId]);
          }
        }
        // 💡 FIX 2026-10-08: magic-byte sniffed sender (GIF/WebM fallbacks
        // used to go out as image/jpeg = blank card).
        const res = await getCardMedia(card, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } });
        return await sendCardMedia(inst.sock_ref, chatId, Buffer.from(res.data), caption, [uc.userId]);
      } catch (e) { return reply(caption); }
    }
    return sendUsage(reply, `${p} coll`, `${p} coll [index or card_id]\n• Tier View: \`${p} coll --tier\`\n• Animated grid: \`${p} coll --anim\``, `${p} coll 5`);
  }

  console.log(`🃏 [cmdColl] querying UserCard.find | senderJid=${senderJid?.split('@')[0]}`);
  const owned = await UserCard.find({ ...(await ownerOf(senderJid)), inMainDeck: false, inCustomDeck: false, forSale: false }).sort({ createdAt: 1, _id: 1 });
  console.log(`🃏 [cmdColl] UserCard.find returned ${owned.length} cards`);
  if (!owned.length) {
    console.log(`🃏 [cmdColl] collection empty, sending text reply`);
    return reply(`📭  *COLLECTION EMPTY*\n\n💡 ⟢ _Claim cards from group spawns to start collecting_`);
  }

  // 💡 FIX 2026-10-08: orphan-consistent listing. Rows whose cardId is no
  // longer in CARD_INDEX were silently skipped in the list while Total
  // counted them - players compared the two and read the difference as
  // "my cards are randomly disappearing". Filter once; Total, the printed
  // rows and `.j coll <index>` now all agree. (getTopCards tolerates the
  // filtered shape - it looks cards up by cardId the same way.)
  const listed = owned.filter(o => CARD_INDEX()[o.cardId]);
  const orphanCount = owned.length - listed.length;
  if (orphanCount > 0) {
    console.log(`🃏 [cmdColl] ${orphanCount} orphaned card(s) hidden from listing (cardId not in catalog)`);
  }

  // Build flat list with simple style
  let msg = `🎴 *Collection*\n`;
  msg += `━━━━━━━━━━━━━━━\n`;
  msg += `📦 *Total:* ${listed.length}\n\n`;

  const lines = [];
  for (let i = 0; i < listed.length; i++) {
    const card = CARD_INDEX()[listed[i].cardId];
    lines.push(`*#${i + 1}* ⟢ 🏷️ _${card.cardName}_`);
  }

  // GIF generation for collection (Top 15 Highlights)
  const topCards = getTopCards(listed);
  // 💡 FEATURE 2026-10-29 (owner: "Location and Id stated under them"):
  // per-tile "Coll #n" sub-labels on the highlights grid — same numbering the
  // text list prints, so every tile can be fed straight into `.j coll <n>`.
  // topCards ⊆ listed (orphan-filtered upstream) so index alignment holds.
  const collIdxOf = new Map(listed.map((o, i) => [String(o._id), i + 1]));
  const imageUrls = await getTopTiles(topCards, (uc) => {
    const collNum = collIdxOf.get(String(uc._id));
    return collNum ? `📍 Coll #${collNum}` : null;
  });
  if (imageUrls.length > 0) {
    const currentHash = getDeckHash(topCards);
    const cached = gifCache.collections.get(senderJid);
    const modeKey = useHybridAnim ? 'hybrid' : 'static';

    let gifBuffer;
    let hybridContentType = null;
    if (cached && cached.hash === currentHash && cached.mode === modeKey && (Date.now() - (cached.ts || 0)) < GIF_CACHE_TTL_MS) {
        // 💡 FIX 2026-09-10: cache BOTH modes - hybrid renders take 15-60s on
        // heavy decks. Deck hash invalidates on change; mode key prevents
        // anim/static cross-contamination (an MP4 sent as image would break).
        console.log(`🃏 [cmdColl] using cached ${modeKey} grid buffer`);
        gifBuffer = cached.buffer;
        hybridContentType = cached.contentType || null;
    } else if (useHybridAnim) {
        // 💡 Hybrid animated grid - styled static grid + animated overlays.
        // Returns video/mp4 (if ≥1 animated card) or image/png (if none animated).
        console.log(`🃏 [cmdColl] calling goService.generateHybridGrid | urls=${imageUrls.length}`);
        const hybridResult = await goService.generateHybridGrid(imageUrls, "COLLECTION (TOP 12)");
        if (hybridResult) {
          gifBuffer = hybridResult.buffer;
          hybridContentType = hybridResult.contentType;
          console.log(`🃏 [cmdColl] generateHybridGrid returned: ${gifBuffer.length} bytes (${hybridContentType})`);
          // 💡 FIX 2026-09-11: surface silent animation loss. The Go endpoint
          // falls back to the styled static PNG when ffmpeg fails; without
          // this line the only symptom was "animated cards render as stills".
          const animFlagCount = imageUrls.filter(u => u && u.animated).length;
          if (animFlagCount > 0 && hybridContentType && !hybridContentType.includes('video')) {
            console.log(`⚠️ [cmdColl] hybrid PNG fallback despite ${animFlagCount} animated card(s) - check go service [HybridGrid] logs`);
          }
          gifCache.collections.set(senderJid, { hash: currentHash, buffer: gifBuffer, mode: modeKey, contentType: hybridContentType, ts: Date.now() });
        } else {
          console.log(`🃏 [cmdColl] generateHybridGrid returned null`);
        }
    } else {
        console.log(`🃏 [cmdColl] calling goService.generateCardGrid | urls=${imageUrls.length}`);
        gifBuffer = await goService.generateCardGrid(imageUrls, "COLLECTION (TOP 12)");
        console.log(`🃏 [cmdColl] generateCardGrid returned: ${gifBuffer ? gifBuffer.length + ' bytes' : 'null'}`);
        if (gifBuffer) gifCache.collections.set(senderJid, { hash: currentHash, buffer: gifBuffer, mode: modeKey, ts: Date.now() });
    }

    if (gifBuffer) {
      const fullText = msg + lines.join('\n') + `\n\n*[Use ${p} coll <card_index> to see more detail]*`;
      if (useHybridAnim) {
        // 💡 Send as single message. Hybrid may return MP4 or PNG.
        // MP4 (animated cards): send as { video, gifPlayback, caption }
        // PNG (no animated cards): send as { image, caption }
        const isVideo = hybridContentType && hybridContentType.includes('video');
        console.log(`🃏 [cmdColl] sending ${isVideo ? 'video' : 'image'} (hybrid) with caption`);
        if (isVideo) {
          return await inst.sock_ref.sendMessage(chatId, { video: await animatedMedia.frameMp4(gifBuffer), gifPlayback: true, caption: fullText });
        }
        return await inst.sock_ref.sendMessage(chatId, { image: await cardStaticPrepare(gifBuffer, chatId), caption: fullText });
      }
      console.log(`🃏 [cmdColl] sending image with caption`);
      return await inst.sock_ref.sendMessage(chatId, { image: await cardStaticPrepare(gifBuffer, chatId), caption: fullText });
    }
  }

  // Fallback text-only (Send as one message)
  console.log(`🃏 [cmdColl] sending text-only fallback`);
  return reply(msg + lines.join('\n') + `\n\n*[Use ${p} coll <card_index> to see more detail]*`);
}

async function cmdDeck(senderJid, reply, chatId, args = []) {
  const inst = getInst();
  const p = P();

  // 💡 FEATURE 2026-07-27: hybrid is now the DEFAULT render mode.
  // Same flag/preference logic as cmdColl - see comment there for details.
  let useHybridAnim;
  const animFlagIdx = args.findIndex(a => a === '--anim' || a === '-a' || a === '--animated');
  const staticFlagIdx = args.findIndex(a => a === '--static' || a === '-s');
  if (animFlagIdx !== -1) {
    useHybridAnim = true;
    args.splice(animFlagIdx, 1);
    console.log(`🃏 [cmdDeck] --anim flag (one-shot override) → hybrid`);
  } else if (staticFlagIdx !== -1) {
    useHybridAnim = false;
    args.splice(staticFlagIdx, 1);
    console.log(`🃏 [cmdDeck] --static flag (one-shot override) → static`);
  } else {
    const mode = await getUserRenderMode(senderJid);
    useHybridAnim = (mode === 'hybrid');
    console.log(`🃏 [cmdDeck] user preference: ${mode}`);
  }

  if (args.length > 0) {
    const slot = parseInt(args[0]);
    if (!isNaN(slot)) {
        const uc = await UserCard.findOne({ ...(await ownerOf(senderJid)), inMainDeck: true, mainDeckSlot: slot });
        if (uc) {
            const card = CARD_INDEX()[uc.cardId];
            const stat = await CardStat.findOne({ cardId: uc.cardId });
            const ownerName = await getUserName(uc.userId);
            const caption = buildCardDetailCaption(card, uc, stat, 'Main Deck', slot, ownerName);
            try {
                if (isAnimatedCard(card)) {
                    const gifBuffer = await getMirrorAnimatedBuf(card);
                    if (gifBuffer) {
                        return await sendCardMedia(inst.sock_ref, chatId, gifBuffer, caption, [uc.userId]);
                    }
                }
                // 💡 FIX 2026-10-08: magic-byte sniffed sender (GIF/WebM
                // fallbacks used to go out as image/jpeg = blank card).
                const res = await getCardMedia(card, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } });
                return await sendCardMedia(inst.sock_ref, chatId, Buffer.from(res.data), caption, [uc.userId]);
            } catch (e) { return reply(caption); }
        }
    }
    return sendUsage(reply, `${p} deck`, `${p} deck [slot_number]\n• Animated grid: \`${p} deck --anim\``, `${p} deck 1`);
  }

  const deck = await UserCard.find({ ...(await ownerOf(senderJid)), inMainDeck: true }).sort({ mainDeckSlot: 1 });
  if (!deck.length) return reply(`📭  *MAIN DECK EMPTY*\n\n💡 ⟢ _Move cards in from your collection to build your deck_`);

  // Build requested template
  let msg = `🎴 *Main Deck* 🎴\n`;
  msg += `━━━━━━━━━━━━━━━\n`;
  msg += `📦 *Total:* ${deck.length}\n\n`;
  
  const lines = deck.map(uc => {
    const card = CARD_INDEX()[uc.cardId];
    const name = card ? card.cardName : 'Unknown';
    const tier = card ? String(card.tier) : '?';
    // 💡 STYLE 2026-10-08 (owner spec): deck rows use the SAME field emojis
    // as CARD DETAIL / claim — 🏷️ name, 📺 series, 🏆 tier, 🔢 slot — with
    // the house ⟢ arrow. Was: 🃏 Name / ✨ Tier.
    const tierLabel = String(TIER_LABEL[tier] || `TIER ${tier}`).replace(/\s+/g, ' ').trim();
    const series = card ? (card.animeName || 'Unknown') : 'Unknown';
    return `🔢 ⟢ _#${uc.mainDeckSlot}_\n   🏷️⟢ _${name}_\n   📺 ⟢ _${series}_\n   🏆 ⟢ _${tierLabel}_\n━━━━━━━━━━━━━━━`;
  });
  
  msg += lines.join('\n');
  msg += `\n\n*[Use ${p} deck <card_index> to see more detail about this card]*`;

  // GIF generation for deck (Top 15)
  const topCards = getTopCards(deck);
  const imageUrls = await getTopTiles(topCards);
  if (imageUrls.length > 0) {
    const currentHash = getDeckHash(topCards);
    const cached = gifCache.decks.get(`${senderJid}_main`);
    const modeKey = useHybridAnim ? 'hybrid' : 'static';

    let gifBuffer;
    let hybridContentType = null;
    if (cached && cached.hash === currentHash && cached.mode === modeKey && (Date.now() - (cached.ts || 0)) < GIF_CACHE_TTL_MS) {
        // 💡 FIX 2026-09-10: cache both modes (see cmdColl note - hybrid
        // renders are expensive now that big GIFs actually render).
        gifBuffer = cached.buffer;
        hybridContentType = cached.contentType || null;
    } else if (useHybridAnim) {
        const hybridResult = await goService.generateHybridGrid(imageUrls, "MAIN DECK (TOP 12)");
        if (hybridResult) {
          gifBuffer = hybridResult.buffer;
          hybridContentType = hybridResult.contentType;
          // 💡 FIX 2026-09-11: surface silent animation loss (see cmdColl note).
          const animFlagCount = imageUrls.filter(u => u && u.animated).length;
          if (animFlagCount > 0 && hybridContentType && !hybridContentType.includes('video')) {
            console.log(`⚠️ [cmdDeck] hybrid PNG fallback despite ${animFlagCount} animated card(s) - check go service [HybridGrid] logs`);
          }
          gifCache.decks.set(`${senderJid}_main`, { hash: currentHash, buffer: gifBuffer, mode: modeKey, contentType: hybridContentType, ts: Date.now() });
        }
    } else {
        gifBuffer = await goService.generateCardGrid(imageUrls, "MAIN DECK (TOP 12)");
        if (gifBuffer) gifCache.decks.set(`${senderJid}_main`, { hash: currentHash, buffer: gifBuffer, mode: modeKey, ts: Date.now() });
    }

    if (gifBuffer) {
        if (useHybridAnim) {
          const isVideo = hybridContentType && hybridContentType.includes('video');
          if (isVideo) {
            return await inst.sock_ref.sendMessage(chatId, { video: await animatedMedia.frameMp4(gifBuffer), gifPlayback: true, caption: msg });
          }
          return await inst.sock_ref.sendMessage(chatId, { image: await cardStaticPrepare(gifBuffer, chatId), caption: msg });
        }
        return await inst.sock_ref.sendMessage(chatId, { image: await cardStaticPrepare(gifBuffer, chatId), caption: msg });
    }
  }

  return reply(msg);
}

async function cmdScc(senderJid, reply, chatId, args = []) {
  const inst = getInst();
  const p = P();

  let page = 1;
  const pageIdx = args.findIndex(a => a === '--page' || a === '-p');
  if (pageIdx !== -1 && args[pageIdx+1]) {
    page = parseInt(args[pageIdx+1]) || 1;
    args.splice(pageIdx, 2);
  }

  const animeQuery = args.join(' ').toLowerCase().trim();
  if (!animeQuery) return sendUsage(reply, `${p} scc`, `${p} scc <anime_name> [--page n]`, `${p} scc dragon ball`);

  // 💡 BUG-03 fix: fetch ALL owned cards (for display) but build the coll-number
  // map from COLL-ONLY cards (matching .g coll numbering). The old code built
  // collNumberMap from ALL cards, so the numbers didn't match what .g coll
  // showed - and the collNum was computed but never rendered in the output.
  const allOwned = await UserCard.find({ ...(await ownerOf(senderJid)) }).sort({ createdAt: 1, _id: 1 });

  // Build coll-number map from COLL-ONLY cards (not in deck, not for sale).
  // This matches the numbering used by .g coll, .g t2deck, .g burn, .g cg, etc.
  const collOnly = await getNumberedCollection(senderJid); // same list as .coll/.fc (2026-10-24)
  const collNumberMap = new Map();
  collOnly.forEach((uc, i) => {
    collNumberMap.set(uc._id.toString(), i + 1);
  });

  const filtered = [];

  // 💡 FIX (BUG 3: "scc doesn't show coll numbers, gives random ones, needs
  // redesign"). The old scc used a sequential `collIndex = i + 1` based on
  // position in the OWNED array - but that index was only valid within the
  // filtered chunk, not the actual collection. Now we compute the TRUE
  // collection index by counting only non-deck, non-sale cards (matching
  // the coll/coll display the user sees elsewhere). Also redesigned the
  // output to match the user's requested format: grouped by tier with
  // proper icons (👑 for S, 💎 for 6, ✨ for 5, etc.), tier S gets a crown,
  // and it's a flex mechanism not a paginated list.

  allOwned.forEach((uc) => {
    const card = CARD_INDEX()[uc.cardId];
    if (card?.animeName.toLowerCase().includes(animeQuery)) {
      // Determine location
      let location = '📜 Collection';
      if (uc.inMainDeck) location = '🎴 Main Deck';
      else if (uc.inCustomDeck) location = '📁 Custom Deck';
      else if (uc.forSale) location = '🏷️ Market';

      // Coll number only exists for cards in the loose collection.
      // Deck/market cards have no coll number (shown as -).
      const collNum = collNumberMap.has(uc._id.toString())
        ? collNumberMap.get(uc._id.toString())
        : null;

      filtered.push({
        uc,
        card,
        collNum,
        location,
      });
    }
  });

  if (!filtered.length) return reply(`🔍  *NO RESULTS*\n\n🔎 ⟢ *Anime:* _${animeQuery}_\n📭 ⟢ _No cards found for this anime_`);

  // Sort by tier descending (S > 6 > 5 > 4 > 3 > 2 > 1 > E), then by coll number
  const tierOrder = { 'S': 100, '6': 90, '5': 80, '4': 70, '3': 60, '2': 50, '1': 40, 'E': 30 };
  // 💡 BUG-03 fix: sort uses collNum - null (deck/market cards) sort after
  // numbered cards so they appear at the end of each tier group.
  filtered.sort((a, b) => {
    const ta = tierOrder[String(a.card.tier)] || 0;
    const tb = tierOrder[String(b.card.tier)] || 0;
    if (tb !== ta) return tb - ta;
    // Cards with coll numbers sort first (ascending), then nulls last
    if (a.collNum === null && b.collNum === null) return 0;
    if (a.collNum === null) return 1;
    if (b.collNum === null) return -1;
    return a.collNum - b.collNum;
  });

  // Pagination
  const pageSize = 25;
  const totalPages = Math.ceil(filtered.length / pageSize);
  if (page > totalPages) page = totalPages;
  const start = (page - 1) * pageSize;
  const chunk = filtered.slice(start, start + pageSize);

  // 💡 Flex-style format matching the user's example
  const tierIcons = { 'S': '👑', '6': '💎', '5': '✨', '4': '🎗', '3': '🔮', '2': '🌈', '1': '🎴', 'E': '🎁' };

  let msg = `🔍 *Found ${filtered.length} card(s)* with "${animeQuery}":\n\n`;
  for (const item of chunk) {
    const icon = tierIcons[String(item.card.tier)] || '🃏';
    // 💡 BUG-03 fix: render the coll number (was computed but never shown).
    // Deck/market cards show no coll number (just the location).
    const numStr = item.collNum ? ` [#${item.collNum}]` : '';
    msg += `${icon} *${item.card.cardName}* (Tier ${item.card.tier})${numStr} in ${item.location}\n`;
  }

  if (totalPages > 1) {
    msg += `\n📖 Page ${page}/${totalPages} - \`${p} scc ${animeQuery} --page ${page + 1 <= totalPages ? page + 1 : 1}\` for more`;
  }

  return reply(msg);
}

async function cmdMaker(senderJid, reply, chatId, args = []) {
  const inst = getInst();
  const makerQuery = args.join(' ').replace(/["']/g, '').toLowerCase().trim();
  if (!makerQuery) return sendUsage(reply, `${P()} maker`, `${P()} maker "<maker_name>"`, `${P()} maker Mah_xee`);

  const owned = await UserCard.find({ ...(await ownerOf(senderJid)) }).sort({ createdAt: 1, _id: 1 });
  const filtered = owned.filter(uc => {
    const card = CARD_INDEX()[uc.cardId];
    return card?.creator?.toLowerCase().includes(makerQuery);
  });

  if (!filtered.length) return reply(`🔍  *NO RESULTS*\n\n🔎 ⟢ *Maker:* _${makerQuery}_\n📭 ⟢ _No owned cards found for this maker_`);

  // 💡 FIX: Added 'E' (Event) tier. Previously this code CRASHED with
  // "TypeError: Cannot read property 'push' of undefined" if the user
  // owned any event cards, because `tiers['E']` was undefined.
  const tiers = { 'S': [], 'E': [], '6': [], '5': [], '4': [], '3': [], '2': [], '1': [] };
  const tierEmoji = { 'S': '👑', 'E': '🎁', '6': '💎', '5': '✨', '4': '🎗', '3': '🔮', '2': '🌈', '1': '🎴' };

  filtered.forEach(uc => {
    const card = CARD_INDEX()[uc.cardId];
    if (card) {
      const t = String(card.tier);
      if (tiers[t]) tiers[t].push(card.cardName);
    }
  });

  let msg = `🎨 *Cards | Made by ${makerQuery}*\n\n`;
  // 💡 FIX: Added 'E' to the iteration order
  for (const t of ['S', 'E', '6', '5', '4', '3', '2', '1']) {
    if (tiers[t].length > 0) {
      const label = TIER_LABEL[t] || `TIER ${t}`;
      msg += `${tierEmoji[t]} *${label}*\n`;
      tiers[t].forEach((name, i) => {
        msg += `🔹 *#${i + 1} ⟢ ${name}*\n`;
      });
      msg += `\n`;
    }
  }

  return reply(msg);
}

// ── 2026-10-24 (Mellow: "Add a command that shows how many cards a maker has
// made, and a way to search my anime, character name, tier and what not across
// all the cards not just the one you own") ───────────────────────────────────
// Two GLOBAL-pool tools beside the owned-only .maker/.scc/.fc family. Both
// read the in-memory ALL_CARDS index only — zero DB round-trips, so they are
// effectively instant even on the 2-vCPU boxes.
//   .mcount <maker>              → pool-wide maker stats (total, tier breakdown)
//   .gs <text> [key=value …]     → multi-facet browse of the WHOLE card pool
// Consistency: .maker already lists E-tier card names to players and .escc
// browses event/S cards ungated, so .gs shows the full pool to everyone too.

const GS_TIER_ORDER = { 'S': 100, '6': 90, '5': 80, '4': 70, '3': 60, '2': 50, '1': 40, 'E': 30 };
const GS_TIER_ICONS = { 'S': '👑', 'E': '🎁', '6': '💎', '5': '✨', '4': '🎗', '3': '🔮', '2': '🌈', '1': '🎴' };

async function cmdMCount(reply, args = []) {
  const p = P();
  const q = args.join(' ').replace(/["'`]/g, '').toLowerCase().trim();
  if (!q) return sendUsage(reply, `${p} mcount`, `${p} mcount <maker>`, `${p} mcount Mah_xee`);

  // Group every pool card by its exact creator tag (substring, case-insensitive).
  const groups = new Map();
  for (const c of ALL_CARDS()) {
    const maker = String(c.creator || '').trim();
    if (!maker || maker.toLowerCase() === 'unknown') continue;
    if (!maker.toLowerCase().includes(q)) continue;
    const k = maker.toLowerCase();
    if (!groups.has(k)) groups.set(k, { display: maker, cards: [] });
    groups.get(k).cards.push(c);
  }

  if (!groups.size) {
    return reply(`🔍  *NO RESULTS*\n\n🎨 ⟢ *Maker:* _${q}_\n📭 ⟢ _No cards by this maker in the pool_\n\n💡 ⟢ _Maker tags appear on every card — try \`${p} gs <card name>\` to see one._`);
  }

  // Ambiguous short queries ("mah") can hit several distinct tags — ask, don't guess.
  if (groups.size > 1) {
    const ranked = [...groups.values()].sort((a, b) => b.cards.length - a.cards.length);
    let msg = `🎨 *MAKERS matching "${q}"*\n\n`;
    ranked.slice(0, 12).forEach((g) => {
      msg += `🔹 *${g.display}* — ${g.cards.length} card${g.cards.length === 1 ? '' : 's'}\n`;
    });
    if (ranked.length > 12) msg += `…and ${ranked.length - 12} more — type more of the name\n`;
    msg += `\n💡 Refine: \`${p} mcount ${ranked[0].display}\``;
    return reply(msg);
  }

  const { display, cards } = [...groups.values()][0];
  const events = cards.filter(isEventCard).length;
  const tierCounts = {};
  cards.forEach((c) => {
    if (isEventCard(c)) return; // event cards report on the 🎁 line, not their real tier
    const t = String(c.tier);
    tierCounts[t] = (tierCounts[t] || 0) + 1;
  });
  const tierLine = Object.keys(GS_TIER_ORDER)
    .filter(t => tierCounts[t])
    .map(t => `${GS_TIER_ICONS[t]} ${t}: *${tierCounts[t]}*`)
    .join(' · ');
  const seriesCount = new Set(cards.map(c => String(c.animeName || '').toLowerCase())).size;

  let msg = `🎨 *MAKER STATS*\n\n`;
  msg += `🎨 ⟢ *Maker:* _${display}_\n`;
  msg += `🃏 ⟢ *Total cards:* *${cards.length}*\n`;
  msg += `📚 ⟢ *Series covered:* *${seriesCount}*\n`;
  if (events) msg += `🎁 ⟢ *Event cards:* *${events}*\n`;
  if (tierLine) msg += `\n${tierLine}\n`;
  msg += `\n💡 Browse their work: \`${p} gs maker=${display}\`\n`;
  msg += `💡 Your copies: \`${p} maker ${display}\``;
  return reply(msg);
}

// .gs filter grammar: value = quoted string ("attack on titan") or one token
// (mah_xee, 4,5). Unquoted multi-word would swallow the user's free text, so
// it is not supported — quotes are the documented way (same convention as
// .ci "<name> | <tier>").
const GS_FILTER_RE = new RegExp(
  '\\b(tier|series|artist|character|anime|maker|name|char|t)\\s*=\\s*("[^"]*"|\'[^\']*\'|\\S+)',
  'gi'
);
const GS_KNOWN_KEYS = ['tier', 't', 'maker', 'artist', 'anime', 'series', 'name', 'character', 'char'];

async function cmdGs(reply, args = []) {
  const p = P();
  let page = 1;
  const pageIdx = args.findIndex(a => a === '--page' || a === '-p');
  if (pageIdx !== -1 && args[pageIdx + 1]) {
    page = parseInt(args[pageIdx + 1]) || 1;
    args.splice(pageIdx, 2);
  }
  const raw = args.join(' ').trim();

  // Unknown filter keys get a friendly redirect instead of silently polluting
  // the free-text query ("color=red" would otherwise be searched as words).
  const seenKeys = [...raw.matchAll(/\b([a-z]+)\s*=/gi)].map(m => m[1].toLowerCase());
  const unknown = seenKeys.find(k => !GS_KNOWN_KEYS.includes(k));
  if (unknown) {
    return reply(`❌ Unknown filter \`${unknown}=\`\n\n✅ Valid: \`tier=\` \`maker=\` \`anime=\` \`name=\`\n\n📝 Example: \`${p} gs naruto tier=5 maker=mah\``);
  }

  const filters = { tiers: [], makers: [], animes: [], names: [] };
  let freeText = raw;
  for (const m of [...raw.matchAll(GS_FILTER_RE)]) {
    const key = m[1].toLowerCase();
    let val = String(m[2] || '').replace(/^["']|["']$/g, '').replace(/["'`]/g, ' ').trim().toLowerCase();
    if (!val) continue;
    if (key === 'tier' || key === 't') filters.tiers.push(...val.split(','));
    else if (key === 'maker' || key === 'artist') filters.makers.push(...val.split(','));
    else if (key === 'anime' || key === 'series') filters.animes.push(...val.split(','));
    else filters.names.push(...val.split(','));
    freeText = freeText.replace(m[0], ' ');
  }
  filters.tiers = filters.tiers.map(t => t.trim().toUpperCase()).filter(Boolean);
  filters.makers = filters.makers.map(s => s.trim()).filter(Boolean);
  filters.animes = filters.animes.map(s => s.trim()).filter(Boolean);
  filters.names = filters.names.map(s => s.trim()).filter(Boolean);

  const badTier = filters.tiers.find(t => t !== 'S' && !/^[1-7]$/.test(t));
  if (badTier) return reply(`❌ Invalid tier \`${badTier}\`. Use S or 1-7 — comma list works too (e.g. \`tier=4,5\`).`);

  const tokens = _nameTokens(freeText);
  if (!tokens.length && !filters.tiers.length && !filters.makers.length && !filters.animes.length && !filters.names.length) {
    return sendUsage(reply, `${p} gs`, `${p} gs <text> [tier=] [maker=] [anime=] [name=] [--page n]`, `${p} gs naruto tier=5 maker=mah`);
  }

  const lc = s => String(s || '').toLowerCase();
  const cards = ALL_CARDS().filter((c) => {
    // free text = resilient token AND-match over character + series (owner
    // brief 2026-10-09 §1 — same matcher as info/cs/series)
    if (tokens.length && !_cardMatchesTokens(c, tokens, true)) return false;
    if (filters.tiers.length && !filters.tiers.includes(String(c.tier).toUpperCase())) return false;
    if (filters.makers.length && !filters.makers.some(m => lc(c.creator).includes(m))) return false;
    if (filters.animes.length && !filters.animes.some(a => lc(c.animeName).includes(a))) return false;
    if (filters.names.length && !filters.names.some(n => lc(c.cardName).includes(n))) return false;
    return true;
  });

  const chips = [];
  if (tokens.length) chips.push(`🔎 _"${freeText.replace(/\s+/g, ' ').trim()}"_`);
  if (filters.tiers.length) chips.push(`🎯 tier: _${filters.tiers.join(', ')}_`);
  if (filters.makers.length) chips.push(`🎨 maker: _${filters.makers.join(', ')}_`);
  if (filters.animes.length) chips.push(`📚 anime: _${filters.animes.join(', ')}_`);
  if (filters.names.length) chips.push(`👤 name: _${filters.names.join(', ')}_`);

  if (!cards.length) {
    let m = `🔍  *NO RESULTS*\n\n`;
    chips.forEach(x => { m += `${x}\n`; });
    m += `📭 ⟢ _Nothing in the pool matches_.\n\n💡 ⟢ _Try fewer filters, shorter text, or quotes around multi-word values._`;
    return reply(m);
  }

  // Rarity-first (S → 1), then name, then ID — same ordering culture as scc.
  cards.sort((a, b) =>
    (GS_TIER_ORDER[String(b.tier)] || 0) - (GS_TIER_ORDER[String(a.tier)] || 0) ||
    String(a.cardName).localeCompare(String(b.cardName)) ||
    String(a.id).localeCompare(String(b.id)));

  const byTier = {};
  cards.forEach((c) => { const t = String(c.tier); byTier[t] = (byTier[t] || 0) + 1; });
  const tierLine = Object.keys(GS_TIER_ORDER)
    .filter(t => byTier[t])
    .map(t => `${t}×${byTier[t]}`)
    .join(' · ');

  const pageSize = 15;
  const totalPages = Math.max(1, Math.ceil(cards.length / pageSize));
  if (page > totalPages) page = totalPages;
  const start = (page - 1) * pageSize;
  const chunk = cards.slice(start, start + pageSize);

  let msg = `🔎 *GLOBAL CARD SEARCH*\n\n`;
  chips.forEach(x => { msg += `${x}\n`; });
  msg += `📦 ⟢ *${cards.length}* matches${tierLine ? ` · ${tierLine}` : ''}\n`;
  msg += `📖 Page: ${page} / ${totalPages}\n\n`;
  chunk.forEach((c) => {
    msg += `${GS_TIER_ICONS[String(c.tier)] || '🃏'} *${c.cardName}* (T${c.tier})\n`;
    msg += `   ➥ 📚 _${c.animeName || 'Unknown'}_ · 🎨 _${c.creator || 'Unknown'}_ · 🆔 \`${c.id}\`\n`;
  });
  if (totalPages > 1) {
    msg += `\n💡 Use \`${p} gs ${raw} --page ${page < totalPages ? page + 1 : 1}\` for more.`;
  }
  return reply(msg);
}

async function cmdBurn(senderJid, reply, chatId, args = []) {
  const inst = getInst();
  const index = parseInt(args[0]);
  if (isNaN(index)) return sendUsage(reply, `${P()} burn`, `${P()} burn <coll_index>`, `${P()} burn 12`);

  // 💡 FIX 2026-10-08: exclude inAuction too - burning an auction-committed
  // card let the auction later "sell" a card that no longer existed (winner
  // paid for nothing).
  const owned = await getNumberedCollection(senderJid);
  const uc = owned[index - 1];
  if (!uc) return reply(`❌  *CARD NOT FOUND*\n\n📍 ⟢ _Not in your collection_`);
  if (uc.inAuction) return reply(`🔨  *IN AUCTION*\n\n📍 ⟢ _Card #${index} is committed to an auction and can't be burned_`);

  const card = CARD_INDEX()[uc.cardId];
  const p = P();

  // 🔥 FIX 2026-10-08 (owner: "the card burn animation lol it never worked"):
  // the Go service now renders a real fire-over-card animation (bundled fire
  // overlay + additive screen blend — the old fire URLs were 404 so this was
  // ALWAYS text-only). Caption also moved onto the universal ⟢ theme.
  const tierLabel = TIER_LABEL[String(card.tier)] || `TIER ${card.tier}`;
  const gifBuffer = card.imageUrl ? await goService.generateBurnGif(card.imageUrl) : null;
  const caption = `🔥  *BURN CONFIRMATION*\n\n` +
    `🃏 ⟢ *Card:* _${card.cardName}_\n` +
    `🏆 ⟢ *Tier:* _${tierLabel}_\n` +
    `🆔 ⟢ *ID:* \`${uc.cardId}\`\n\n` +
    `⚠️ ⟢ _This will delete the card_ **_forever_**\n` +
    `→ ⟢ _Type_ \`${p} accept\` _to confirm or_ \`${p} decline\` _to cancel_`;

  if (gifBuffer) {
    await inst.sock_ref.sendMessage(chatId, { video: await animatedMedia.frameMp4(gifBuffer), gifPlayback: true, caption });
  } else {
    await reply(caption);
  }

  // keep the card's imageUrl so the ACCEPT step can replay the burn animation
  inst.pendingBurns.set(`${chatId}_${senderJid}`, { ucId: uc._id, cardName: card.cardName, imageUrl: card.imageUrl || null });
}

async function cmdAccept(senderJid, reply, chatId) {
  const inst = getInst();
  const key = `${chatId}_${senderJid}`;
  const pending = inst.pendingBurns.get(key);
  if (!pending) return false;

  try {
    // 💡 FIX 2026-10-08 (vanishing cards): re-verify ownership at ACCEPT
    // time. The card could have been sold / auctioned away / settled between
    // the burn preview and the confirmation - the old code deleted by id
    // blindly, destroying a card the user no longer owned (worst case: the
    // buyer's freshly purchased card went up in smoke).
    const stillMine = await UserCard.findOne({ _id: pending.ucId, ...(await ownerOf(senderJid)) });
    if (!stillMine) {
      inst.pendingBurns.delete(key);
      await reply(`❌  *BURN CANCELLED*\n\n📍 ⟢ _That card is no longer in your collection_`);
      return true;
    }
    await UserCard.findByIdAndDelete(pending.ucId);
    await cardAudit('burn', stillMine, { actor: senderJid, chatId });
    inst.pendingBurns.delete(key);
    // 🔥 2026-10-08: replay the burn animation as the card actually goes up in
    // flames (the Go service caches the render per card URL, so this is
    // instant right after the preview). Falls back to text if rendering fails.
    const burnCaption = `🔥  *BURNED TO ASHES*\n\n🃏 ⟢ *Card:* _${pending.cardName}_\n📍 ⟢ _Deleted from your collection — forever_`;
    try {
      const ashBuffer = pending.imageUrl ? await goService.generateBurnGif(pending.imageUrl) : null;
      if (ashBuffer) {
        await inst.sock_ref.sendMessage(chatId, { video: ashBuffer, gifPlayback: true, caption: burnCaption });
      } else {
        await reply(burnCaption);
      }
    } catch (animErr) {
      await reply(burnCaption);
    }
    return true;
  } catch (err) {
    await reply(`❌  *BURN FAILED*\n\n📍 ⟢ _Could not delete the card — try again_`);
    return true;
  }
}

async function cmdDecline(senderJid, reply, chatId) {
  const inst = getInst();
  const key = `${chatId}_${senderJid}`;
  if (inst.pendingBurns.has(key)) {
    inst.pendingBurns.delete(key);
    await reply(`✅  *BURN CANCELLED*\n\n🃏 ⟢ _Your card is safe... for now_`);
    return true;
  }
  return false;
}

async function cmdCltr(reply, chatId, args = []) {
  const p = P();
  const query = args.join(' ').toLowerCase().trim();
  if (!query) {
    return sendUsage(reply, `${p} cltr`, `${p} cltr <series_name>`, `${p} cltr fullmetal`);
  }

  try {
    // 1. Find all cards in this series (hidden-set cards only show in chats
    // that enabled their set via .j hiddenset)
    const seriesCards = visibleCardsFor(chatId).filter(c => c.animeName.toLowerCase().includes(query));
    if (seriesCards.length === 0) {
      return reply(`🔍  *NO RESULTS*\n\n🔎 ⟢ *Series:* _"${query}"_\n📭 ⟢ _No cards found for this series_`);
    }

    const cardIds = seriesCards.map(c => c.id);

    // 2. Aggregate owners
    const collectors = await UserCard.aggregate([
      { $match: { cardId: { $in: cardIds } } },
      { $group: { _id: "$userId", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]);

    if (collectors.length === 0) {
      return reply(`📭  *NO COLLECTORS YET*\n\n🔎 ⟢ *Series:* _"${query}"_\n📍 ⟢ _No one owns cards from this series yet_`);
    }

    // 3. Format Message
    const topSeriesName = seriesCards[0].animeName;
    let msg = `👑 *Top ${topSeriesName} Collectors* 👑\n\n`;
    msg += `━━━━━━━━━━━━━━━━━━━━\n\n`;

    const medals = ['🥇', '🥈', '🥉'];
    const mentions = [];

    collectors.forEach((col, i) => {
      const emoji = medals[i] || '🔹';
      msg += `${emoji} *${i + 1}. @${economy.getDisplayName(col._id)}*\n`;
      msg += `   📊 ${col.count} card(s)\n\n`;
      mentions.push(col._id);
    });

    msg += `━━━━━━━━━━━━━━━━━━━━\n`;
    msg += `🔍 Searched: "${query}"`;

    return reply(msg, { mentions });
  } catch (err) {
    console.error('[Cltr] Error:', err);
    return reply(`❌  *FETCH FAILED*\n\n📍 ⟢ _Could not load the top collectors — try again_`);
  }
}

async function cmdEScc(reply, args = []) {
  const p = P();
  let page = 1;
  const pageIdx = args.findIndex(a => a === '--page' || a === '-p');
  if (pageIdx !== -1 && args[pageIdx+1]) {
    page = parseInt(args[pageIdx+1]) || 1;
    args.splice(pageIdx, 2);
  }

  const query = args.join(' ').toLowerCase().trim();
  if (!query) return sendUsage(reply, `${p} escc`, `${p} escc <series_name> [--page n]`, `${p} escc fullmetal`);

  // 💡 HIDDEN SETS: escc has no group context, so hidden cards never show here
  const matches = ALL_CARDS().filter(c => !c.hidden && c.animeName.toLowerCase().includes(query) && c.tier === 'S');
  if (matches.length === 0) return reply(`🔍  *NO RESULTS*\n\n🔎 ⟢ *Series:* _"${query}"_\n🎪 ⟢ _No event (Tier S) cards found_`);

  const pageSize = 15;
  const totalPages = Math.ceil(matches.length / pageSize);
  if (page > totalPages) page = totalPages;
  const start = (page - 1) * pageSize;
  const chunk = matches.slice(start, start + pageSize);

  let msg = `✨ *Event Cards | ${matches[0].animeName.toUpperCase()}* ✨\n`;
  msg += `━━━━━━━━━━━━━━━\n`;
  msg += `📦 Total Matches: ${matches.length}\n`;
  msg += `📖 Page: ${page} / ${totalPages}\n\n`;

  chunk.forEach(c => {
    msg += `▫️ *${c.cardName}*\n   ➥ ID: \`${c.id}\`\n`;
  });

  if (totalPages > 1) {
    msg += `\n💡 Use \`${p} escc ${query} --page ${page + 1 <= totalPages ? page + 1 : 1}\` for more.`;
  }

  return reply(msg);
}

async function cmdFc(senderJid, reply, args = []) {
  const p = P();
  const query = args.join(' ').toLowerCase().trim();
  if (!query) return sendUsage(reply, `${p} fc`, `${p} fc <card_name or id>`, `${p} fc goku`);

  // 💡 FIX (BUG 2: "fc command only shows one card if you have 2 of the same
  // name, needs to show all and their coll number"):
  // The old cmdFc used `return reply(...)` on the FIRST match in each
  // location, so if you had 2 "Akatsuki" cards in your collection, only
  // the first was shown. Now we collect ALL matches across all locations
  // (main deck, custom decks, collection) and display them in a single
  // message with their location + coll number.
  const matches = [];

  // 1. Search Main Deck
  const deck = await UserCard.find({ ...(await ownerOf(senderJid)), inMainDeck: true }).sort({ mainDeckSlot: 1 });
  for (const uc of deck) {
    const card = CARD_INDEX()[uc.cardId];
    if (uc.cardId.toLowerCase() === query || (card?.cardName && card.cardName.toLowerCase().includes(query))) {
      matches.push({
        card,
        cardId: uc.cardId,
        copyNumber: uc.copyNumber,
        location: `Main Deck (Slot #${uc.mainDeckSlot})`,
        ucId: uc._id,
      });
    }
  }

  // 2. Search Custom Decks
  const customDecks = await CardDeck.find({ ...(await ownerOf(senderJid)) });
  for (const cd of customDecks) {
    for (let i = 0; i < cd.cards.length; i++) {
      const ucId = cd.cards[i];
      const uc = await UserCard.findById(ucId);
      if (uc) {
        const card = CARD_INDEX()[uc.cardId];
        if (uc.cardId.toLowerCase() === query || (card?.cardName && card.cardName.toLowerCase().includes(query))) {
          matches.push({
            card,
            cardId: uc.cardId,
            copyNumber: uc.copyNumber,
            location: `Deck: ${cd.name} (Slot #${i + 1})`,
            ucId: uc._id,
          });
        }
      }
    }
  }

  // 3. Search Collection (cards not in any deck, not for sale)
  // Numbered with the SAME list .coll prints (see getNumberedCollection).
  const numbered = await getNumberedCollection(senderJid);
  for (let i = 0; i < numbered.length; i++) {
    const uc = numbered[i];
    const card = CARD_INDEX()[uc.cardId];
    if (uc.cardId.toLowerCase() === query || (card?.cardName && card.cardName.toLowerCase().includes(query))) {
      matches.push({
        card,
        cardId: uc.cardId,
        copyNumber: uc.copyNumber,
        location: `Collection (Coll #${i + 1})${uc.inAuction ? ' · in auction' : ''}`,
        ucId: uc._id,
      });
    }
  }

  if (matches.length === 0) {
    return reply(`❌  *CARD NOT FOUND*\n\n🔎 ⟢ *Query:* _"${query}"_\n📍 ⟢ _Not in your decks or collection_`);
  }

  return reply(buildFcResultsMessage(query, matches));
}

// 💡 FIX (issue 567139, 2026-09-01): the .fc result list used to show the raw
// MongoDB ObjectId (a 24-char hex string like 66f0a3b2c1d4e5f6a7b8c9d0) in the
// 🆔 line. No command accepts that hex as input and it means nothing to users.
// Now each match shows the card library ID (the cards_data.json .id field,
// e.g. "3-04521") plus the global Copy #, which is how every other card
// display (claim, trade, market) identifies a copy. Rendering extracted into
// this pure function so it is unit-testable without a DB connection.
function buildFcResultsMessage(query, matches) {
  const tierIcons = { '6': '💎', '5': '✨', '4': '🎗', '3': '🔮', '2': '🌈', '1': '🎴', 'S': '👑', 'E': '🎁' };
  let msg = `🔍 *Found ${matches.length} card(s)* matching "${query}":\n\n`;
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    // 💡 P3 (2026-08-16): Flag cards not in the database
    if (!m.card) {
      msg += `⚠️ *Unknown Card* (not in database)\n`;
      msg += `   📍 ${m.location}\n`;
      msg += `   🆔 Card ID: \`${m.cardId || '???'}\` - this card is not in cards_data.json\n\n`;
      continue;
    }
    const icon = tierIcons[String(m.card?.tier)] || '🃏';
    msg += `${icon} *${m.card?.cardName}* (Tier ${m.card?.tier})\n`;
    msg += `   📍 ${m.location}\n`;
    if (matches.length > 1) {
      // 💡 issue 567139: cardId + copyNumber instead of raw hex ucId
      const copyLabel = (typeof m.copyNumber === 'number') ? ` · Copy #${m.copyNumber}` : '';
      msg += `   🆔 \`${m.cardId}\`${copyLabel}\n`;
    }
    msg += `\n`;
  }
  if (matches.length > 1) {
    msg += `_Reference a copy by its Coll # (collection) or Card ID + Copy #._`;
  }
  return msg;
}

async function cmdInfo(reply, chatId, args = [], perms = {}) {
  // 💡 perms = { isOwner, isCardMod, p }
  // Event card lookups require mod permissions. Regular card lookups
  // are available to everyone.
  const isOwner = perms.isOwner || false;
  const isCardMod = perms.isCardMod || false;
  const canViewEvents = isOwner || isCardMod;
  const p = perms.p || P();
  let query = args.join(' ').toLowerCase().trim();
  let animeFilter = null;

  // Support both `|` separator and space-separated anime filter
  // e.g. "info Roy event | fullmetal" or "info Roy event fullmetal"
  let eventMode = false;
  // FIX (2026-12-12): `info uma musume | T3` treated "T3" as an anime name,
  // matched nothing, and the series fallback below silently dropped it
  // (180 results, all tier 1). A pipe segment that is a tier token (T3,
  // tier 3, 3, S, E) is now a tier filter; any other segment is the anime.
  let tierFilter = null;
  const _tierSeg = (s) => {
    const m = String(s || '').trim().match(/^(?:t(?:ier)?\s*)?(\d|s|e)$/i);
    return m ? m[1].toUpperCase() : null;
  };
  if (query.includes('|')) {
    const parts = query.split('|').map(s => s.trim());
    query = parts[0];
    for (const seg of parts.slice(1)) {
      if (!seg) continue;
      const t = _tierSeg(seg);
      if (t) tierFilter = t;
      else animeFilter = animeFilter ? `${animeFilter} ${seg}` : seg;
    }
  }
  // Space form: "info uma musume tier 3" / "info uma musume t3"
  {
    const m = query.match(/^(.*?)\s+(?:t(?:ier)?\s*)(\d|s)$/i);
    if (m && m[1]) { query = m[1].trim(); tierFilter = m[2].toUpperCase(); }
  }
  if (tierFilter === 'E') { eventMode = true; tierFilter = null; }

  // Check for "event" keyword - triggers event card search mode
  // e.g. "roy event" or "roy event | fullmetal"
  if (query.includes(' event')) {
    eventMode = true;
    query = query.replace(' event', '').trim();
  }
  // Also handle "event" at the start: "event roy"
  if (query.startsWith('event ')) {
    eventMode = true;
    query = query.substring(6).trim();
  }
  // FIX (2026-10-19): `einfo <query> | <anime>` delegates here as
  // [query, anime, 'event'] - joined, the trailing 'event' lands AFTER the
  // pipe and the block above never saw it, so eventMode stayed false and
  // the search fell through to the generic card search. The keyword can
  // ride on the anime side too - strip it there as well.
  if (animeFilter) {
    if (animeFilter.includes(' event')) {
      eventMode = true;
      animeFilter = animeFilter.replace(' event', '').trim();
    }
    if (animeFilter.startsWith('event ')) {
      eventMode = true;
      animeFilter = animeFilter.substring(6).trim();
    }
    if (animeFilter === 'event') {
      eventMode = true;
      animeFilter = null;
    }
  }

  if (!query && !eventMode) return sendUsage(reply, `${p} info`, `${p} info <card_name or id> | [anime]`, `${p} info Winry | fullmetal alchemist`);

  // 💡 MOD-ONLY GATE: Event card search requires mod permissions.
  // Non-mods get a friendly message instead of the event search results.
  if (eventMode && !canViewEvents) {
    return reply(`❌  *MOD ONLY*\n\n🎪 ⟢ _Event cards don't spawn naturally — they're managed by mods via the token event eShop_\n\n💡 ⟢ _Use_ \`${p} eshop\` _to buy them during active token events_`);
  }

  // 💡 MOD-ONLY GATE: Looking up an E-tier card by exact ID also requires
  // mod permissions (prevents non-mods from viewing event card details).
  if (query && !eventMode) {
    const exactCard = CARD_INDEX()[query];
    if (exactCard && isEventCard(exactCard) && !canViewEvents) {
      return reply(`❌  *MOD ONLY*\n\n🎪 ⟢ _This is an event-tier card — use_ \`${p} eshop\` _to buy event cards during active token events_`);
    }
  }

  // 💡 EVENT CARD SEARCH MODE
  // `info <name> event | <anime>` → search event-tier cards by name and anime
  // `info E-00001 event` → also check exact ID first
  if (eventMode) {
    // 💡 FIX: Check if query is an exact E-XXXXX ID first
    if (query) {
      // 💡 FIX (2026-10-08): CARD_INDEX is keyed by the verbatim id ("E-03201")
      // but cmdInfo lowercases its query — exact-id lookups for event cards
      // always missed ("Card not found" even though the id exists).
      const exactEventCard = CARD_INDEX()[query] || CARD_INDEX()[query.toUpperCase()];
      if (exactEventCard && isEventCard(exactEventCard)) {
        // Found by exact ID - show details directly
        const stat = await CardStat.findOne({ cardId: exactEventCard.id });
        const caption = buildCardDetailCaption(exactEventCard, null, stat, 'Event Database');
        try {
          if (isAnimatedCard(exactEventCard)) {
            const gifBuffer = await goService.convertCardImage(exactEventCard.imageUrl);
            if (gifBuffer) {
              return await getInst().sock_ref.sendMessage(chatId, { video: await animatedMedia.frameMp4(gifBuffer), gifPlayback: true, caption });
            }
          }
          // 💡 FIX 2026-10-08: sniffed sender (GIF/WebM fallbacks used to be
          // sent as image/jpeg = blank card).
          const res = await getCardMedia(exactEventCard, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } });
          return await sendCardMedia(getInst().sock_ref, chatId, Buffer.from(res.data), caption);
        } catch (e) {
          return reply(caption);
        }
      }
    }

    const results = await searchEventCards(query, animeFilter);
    if (results.length === 0) {
      return reply(`🔍  *NO RESULTS*\n\n🎪 ⟢ _No event cards found${query ? ` matching _"${query}"_` : ''}${animeFilter ? ` in anime _"${animeFilter}"_` : ''}_\n\n💡 ⟢ _Event cards are special — they only drop via the eShop during token events_`);
    }

    let msg = `🎁 *EVENT CARD SEARCH* 🎁\n`;
    msg += `📦 Found ${results.length} event card${results.length === 1 ? '' : 's'}${results.length > 40 ? ' (showing first 40)' : ''}:\n\n`;
    // FIX (2026-10-19): uncapped listing - Summer/Valentines/Chinese New Year
    // are 600+ cards each, a 35k+ char wall. Cap at 40 like the generic
    // search caps at 15, and teach the `| <anime>` narrowing instead.
    results.slice(0, 40).forEach(c => {
      // 💡 FIX (2026-10-08): this line printed animeName as the Event. That
      // was only "correct" while the data bug held (animeName holding the
      // event name); with real series data it must read eventName.
      msg += `▫️ *${c.cardName}* (T${c.tier})\n   ➥ ID: \`${c.id}\` | Event: _${c.eventName || c.animeName}_ \u2014 _${c.animeName || '?'}_\n`;
    });
    if (results.length > 40) {
      msg += `\n_…and ${results.length - 40} more. Narrow it: \`${p} einfo ${query} | <anime>_\n`;
    }
    msg += `\n💡 Use \`${p} info <id>\` to see full details.`;
    return reply(msg);
  }

  // Exact ID check first
  // 💡 FIX (2026-10-08): case-insensitive id lookup (see eventMode note above)
  // 💡 HIDDEN SETS (2026-10-25): hidden cards stay invisible to ID lookups
  // in chats that have not enabled their set; opted-in chats can browse
  // them (artPending cards come back with the placeholder image).
  const _exactRaw = CARD_INDEX()[query] || CARD_INDEX()[query.toUpperCase()];
  // 💡 HIDDEN SETS round 2 (2026-10-25): discovery pass — in chats that opted
  // in, artPending cards are BROWSABLE here (placeholder art, no spawn).
  const exact = (_exactRaw && !cardBlockedForGroup(_exactRaw, chatId, { discovery: true })) ? _exactRaw : null;
  if (exact) {
    const stat = await CardStat.findOne({ cardId: exact.id });
    const caption = buildCardDetailCaption(exact, null, stat, 'Global Database');
    try {
      // 💡 artPending: no real image yet — send the committed placeholder
      if (exact.artPending && !exact.imageUrl) {
        const ph = artPendingImage();
        if (ph) return await getInst().sock_ref.sendMessage(chatId, { image: ph, caption });
        return reply(caption);
      }
      if (isAnimatedCard(exact)) {
        const gifBuffer = await goService.convertCardImage(exact.imageUrl);
        if (gifBuffer) {
          return await getInst().sock_ref.sendMessage(chatId, { video: await animatedMedia.frameMp4(gifBuffer), gifPlayback: true, caption });
        }
      }
      // 💡 FIX 2026-10-08: sniffed sender (GIF/WebM fallbacks used to be
      // sent as image/jpeg = blank card).
      const res = await getCardMedia(exact, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } });
      return await sendCardMedia(getInst().sock_ref, chatId, Buffer.from(res.data), caption);
    } catch (e) { return reply(caption); }
  }

  // 💡 P3 (2026-08-16): If query looks like a card ID (N-NNNNN format) but
  // wasn't found in CARD_INDEX, explicitly flag it as missing from the DB
  // instead of falling through to a generic name search.
  if (/^\d+-\d+$/.test(query) || /^E-\d+$/i.test(query) || /^S-\d+$/i.test(query) || /^V-\d+$/i.test(query)) {
    return reply(`⚠️  *ID NOT IN DATABASE*\n\n🆔 ⟢ *ID:* _"${query}"_\n📍 ⟢ _Standard format, but no card with this ID exists_\n\n💡 ⟢ _Use_ \`${p} info <card name>\` _to search by name instead_`);
  }

  // Partial name search — 💡 OWNER BRIEF 2026-10-09 §1: token-AND matching +
  // relevance ranking. The old whole-string includes() missed "olivier
  // armstrong" vs the stored "Olivier Mira Armstrong" (missing middle name).
  const tokens = _nameTokens(query);
  const animeTokens = _nameTokens(animeFilter);
  let matches = visibleCardsFor(chatId).filter(c =>
      _cardMatchesTokens(c, tokens, false) &&
      (!animeTokens.length || animeTokens.every(t => String(c.animeName || '').toLowerCase().includes(t)))
  );
  if (!matches.length && tokens.length) {
      // second chance: let series names satisfy the tokens before giving up
      matches = visibleCardsFor(chatId).filter(c => _cardMatchesTokens(c, tokens, true));
  }
  if (tierFilter) matches = matches.filter(c => String(c.tier).toUpperCase() === tierFilter);
  matches.sort((a, b) =>
      _cardRelevance(a, tokens) - _cardRelevance(b, tokens) ||
      String(a.tier).localeCompare(String(b.tier), undefined, { numeric: true }) ||
      String(a.id).localeCompare(String(b.id)));

  if (matches.length === 0) return reply(`❌  *CARD NOT FOUND*\n\n🔎 ⟢ *Query:* _"${query}"_${tierFilter ? `\n🎚️ ⟢ *Tier:* _${tierFilter}_` : ''}${animeFilter ? `\n📺 ⟢ *Anime:* _${animeFilter}_` : ''}`);

  if (matches.length === 1) {
    const card = matches[0];
    const stat = await CardStat.findOne({ cardId: card.id });
    const caption = buildCardDetailCaption(card, null, stat, 'Global Database');
    try {
      // 💡 artPending: no real image yet — send the committed placeholder
      if (card.artPending && !card.imageUrl) {
        const ph = artPendingImage();
        if (ph) return await getInst().sock_ref.sendMessage(chatId, { image: ph, caption });
        return reply(caption);
      }
      if (isAnimatedCard(card)) {
        const gifBuffer = await getMirrorAnimatedBuf(card);
        if (gifBuffer) {
          return await sendCardMedia(getInst().sock_ref, chatId, gifBuffer, caption);
        }
      }
      const res = await getCardMedia(card, { responseType: 'arraybuffer' });
      return await sendCardMedia(getInst().sock_ref, chatId, Buffer.from(res.data), caption);   // grid-style card canvas
    } catch (e) { return reply(caption); }
  }

  // Multiple matches
  let msg = `🔍 *Search Results for "${query}"*${tierFilter ? ` (Tier ${tierFilter})` : ''}\n`;
  msg += `📦 Found ${matches.length} matches. Showing top 15:\n\n`;

  matches.slice(0, 15).forEach(c => {
    msg += `▫️ *${c.cardName}* (${c.tier})\n   ➥ ID: \`${c.id}\` | Series: _${c.animeName}_\n`;
  });

  msg += `\n💡 Use \`${p} info <id>\` to see full details.`;
  return reply(msg);
}

async function cmdT2Deck(senderJid, reply, args = []) {
  const p = P();
  if (!args.length) return sendUsage(reply, `${p} t2deck`, `${p} t2deck <coll_index> [index2] [index3]...`, `${p} t2deck 1\n${p} t2deck 10 21 3`);

  // Parse all indices (skip non-numbers)
  const indices = [...new Set(args.map(a => parseInt(a)).filter(n => !isNaN(n) && n > 0))];
  if (!indices.length) return sendUsage(reply, `${p} t2deck`, `${p} t2deck <coll_index> [index2] [index3]...`, `${p} t2deck 10 21 3`);

  // 💡 FIX 2026-10-08: exclude inAuction - moving an auction-committed card
  // into the deck/custom-deck desyncs the auction settlement.
  const owned = await getNumberedCollection(senderJid);
  const deck  = await UserCard.find({ ...(await ownerOf(senderJid)), inMainDeck: true }).sort({ mainDeckSlot: 1 });

  const slotsAvailable = MAIN_DECK_SIZE - deck.length;
  if (slotsAvailable <= 0) return reply(`❌  *DECK FULL*\n\n🔢 ⟢ _Your main deck is full (${MAIN_DECK_SIZE}/12)_\n📍 ⟢ _Move a card back to your collection first_`);
  if (indices.length > slotsAvailable) return reply(`⚠️  *NOT ENOUGH SLOTS*\n\n🔢 ⟢ _Only ${slotsAvailable} slot(s) left — you tried to add ${indices.length}_\n\n💡 ⟢ _Reduce the number of cards and try again_`);

  // Find next available slots
  const usedSlots = new Set(deck.map(d => d.mainDeckSlot));
  const getNextSlot = () => { let s = 1; while (usedSlots.has(s)) s++; usedSlots.add(s); return s; };

  const results = [];
  for (const idx of indices) {
    const uc = owned[idx - 1];
    if (!uc) { results.push(`❌ #${idx} - not found`); continue; }
    if (uc.inAuction) { results.push(`🔨 #${idx} - in an auction, can't move`); continue; }
    const card = CARD_INDEX()[uc.cardId];
    const slot = getNextSlot();
    uc.inMainDeck = true;
    uc.mainDeckSlot = slot;
    await uc.save();
    results.push(`✅ *${card?.cardName ?? uc.cardId}* → Slot #${slot}`);
  }

  const header = indices.length === 1 ? '🎴 Card moved to main deck!' : `🎴 *${results.length}* card(s) moved to main deck!`;
  return reply(`${header}\n\n${results.join('\n')}`);
}


async function cmdT2CDeck(senderJid, reply, args = []) {
  const p = P();

  // 💡 UPDATED 2026-07-18: now supports multiple indices.
  // Format: .g t2cdeck 1 5 10 Waifus   (moves cards #1, #5, #10 to "Waifus")
  const indices = [];
  let deckNameParts = [];
  let foundNonNumeric = false;
  for (const arg of args) {
    if (!foundNonNumeric && /^\d+$/.test(arg)) {
      indices.push(parseInt(arg));
    } else {
      foundNonNumeric = true;
      deckNameParts.push(arg);
    }
  }
  const deckNameQuery = deckNameParts.join(' ').trim();
  const uniqueIndices = [...new Set(indices.filter(n => n > 0))];

  if (!uniqueIndices.length || !deckNameQuery) {
    return sendUsage(reply, `${p} t2cdeck`, `${p} t2cdeck <coll_index> [index2] [index3]... <deck_name>`, `${p} t2cdeck 1 Waifus\n${p} t2cdeck 5 10 21 Best Cards`);
  }

  // 💡 FIX 2026-10-08: exclude inAuction here as well (same desync as t2deck).
  const owned = await getNumberedCollection(senderJid);
  const decks = await CardDeck.find({ ...(await ownerOf(senderJid)) });
  if (decks.length === 0) return reply(`❌  *NO CUSTOM DECKS*\n\n💡 ⟢ _Create one first with_ _.create deck <name>_`);

  let targetDeck = decks.find(d => d.name.toLowerCase() === deckNameQuery.toLowerCase());
  if (!targetDeck) targetDeck = decks.find(d => d.name.toLowerCase().includes(deckNameQuery.toLowerCase()));
  if (!targetDeck) return reply(`❌  *DECK NOT FOUND*\n\n🃏 ⟢ *Deck:* _"${deckNameQuery}"_`);

  const results = [];
  let nextSlot = targetDeck.cards.length;
  for (const idx of uniqueIndices) {
    const uc = owned[idx - 1];
    if (!uc) { results.push(`❌ #${idx} - not found`); continue; }
    if (uc.inAuction) { results.push(`🔨 #${idx} - in an auction, can't move`); continue; }
    uc.inCustomDeck = true;
    uc.customDeckName = targetDeck.name;
    nextSlot++;
    uc.customDeckSlot = nextSlot;
    await uc.save();
    targetDeck.cards.push(uc._id);
    const card = CARD_INDEX()[uc.cardId];
    results.push(`✅ *${card?.cardName ?? uc.cardId}* → Slot #${nextSlot}`);
  }
  await targetDeck.save();
  await renumberCustomDeckSlots(targetDeck); // 💡 UPGRADE 2026-10-29: keep stored slots aligned

  const header = uniqueIndices.length === 1
    ? `✅ Card moved to custom deck *"${targetDeck.name}"*!`
    : `✅ *${results.filter(r => r.startsWith('✅')).length}* card(s) moved to custom deck *"${targetDeck.name}"*!`;
  return reply(`${header}\n\n${results.join('\n')}`);
}

async function cmdESummon(senderJid, reply) {
  const eventDeck = await CardDeck.findOne({ name: { $regex: /^(event shop|event deck)$/i } });
  if (!eventDeck) return reply(`🔒  *SHOP CLOSED*\n\n🎪 ⟢ _The event shop is currently closed_`);
  if (eventDeck.cards.length === 0) return reply(`📭  *SHOP EMPTY*\n\n🎪 ⟢ _All event cards have been claimed!_`);

  const randomIndex = Math.floor(Math.random() * eventDeck.cards.length);
  const cardIdToPull = eventDeck.cards[randomIndex];

  const uc = await UserCard.findById(cardIdToPull);
  if (!uc) {
     eventDeck.cards.splice(randomIndex, 1);
     await eventDeck.save();
     return reply(`❌  *FETCH FAILED*\n\n📍 ⟢ _Could not fetch the card — please try again_`);
  }

  uc.userId = senderJid;
  // 💡 FIX 2026-10-08: same as gifts - a freshly fetched card must sort LAST
  // in the owner's collection, not mid-list under its old claim date.
  uc.createdAt = new Date();
  uc.claimedAt = new Date();
  uc.inCustomDeck = false;
  uc.customDeckName = null;
  uc.customDeckSlot = null;
  await uc.save();

  eventDeck.cards.splice(randomIndex, 1);
  await eventDeck.save();

  const card = CARD_INDEX()[uc.cardId];
  const stat = await CardStat.findOne({ cardId: uc.cardId });
  const rarity = getRarityLabel(uc.copyNumber, stat?.maxCopies || BASE_MAX[String(card.tier)] || 200);

  const _summonTier = String(card.tier);
    const _summonLabel = String(TIER_LABEL[_summonTier] || `TIER ${_summonTier}`).replace(/\s+/g, ' ').trim();
    return reply(`🎉 *EVENT SUMMON!* 🎉\n\n🏷️⟢ _${card.cardName}_\n📺 ⟢ _${card.animeName}_\n\n🏆 _${_summonLabel}_  ⟢  🔢 _#${uc.copyNumber}_\n        \`${rarity.label}\`\n\n📦 _Added to collection_`);
}

async function cmdEShop(senderJid, reply, chatId, args = [], isMod = false) {
  const p = P();
  const sub = args[0]?.toLowerCase();

  // ── TOKEN EVENT ESHOP ────────────────────────────
  // `eshop` (no args) → show the 4x4 event card grid
  // `eshop buy <slot>` → buy a card from the grid using tokens
  if (sub === 'buy' && args[1] && !args[1].startsWith('deck')) {
    const slot = parseInt(args[1]);
    if (isNaN(slot) || slot < 1 || slot > 16) {
      return reply(`❌ Usage: \`${p} eshop buy <slot_number>\` (1-16)`);
    }
    const confirmed = /^(confirm|yes|y|ok)$/i.test(String(args[2] || ''));
    const result = await eshopBuy(senderJid, slot, confirmed);
    return reply(result.message);
  }

  // ── DECK TRADING (old eshop, now under `eshop deck`) ──
  if (sub === 'deck') {
    return cmdEShopDeckTrading(senderJid, reply, chatId, args.slice(1), isMod);
  }

  // ── FLEX VIEW (owner 2026-10-20: "eshop 1-16 should show the cards
  //    individually for ppl to see") ──
  // `eshop 3` | `eshop 2-7` | `eshop 1 - 16` | `eshop all` |
  // `eshop flex` (= 1-16) | `eshop flex 4-8`
  let flexTok = null;
  if (sub === 'flex') {
    flexTok = args[1] || '1-16';
  } else if (sub === 'all') {
    flexTok = '1-16';
  } else if (sub && (args[1] === '-' || args[1] === '–' || args[1] === '—')) {
    flexTok = `${sub}-${args[2] || ''}`; // "1 - 16" arrived as three argv tokens
  } else if (sub && parseEshopFlexToken(sub)) {
    flexTok = sub;
  }
  if (flexTok) {
    const range = parseEshopFlexToken(flexTok);
    if (!range) {
      return reply(`❌  *BAD RANGE*\n\n⌨️ ⟢ _Usage:_ \`${p} eshop <slot | range>\`\n🃏 ⟢ _e.g._ \`${p} eshop 3\` _or_ \`${p} eshop 1-16\` _(slots run 1-16)_`);
    }
    return eshopFlexView(senderJid, reply, chatId, range.start, range.end);
  }

  // ── DEFAULT: Show the token event eShop (4x4 grid image) ──
  const inst = getInst();
  const filledSlots = inst.eshopDeck.filter(e => e !== null).length;

  if (filledSlots === 0) {
    return reply(`📭  *EVENT SHOP EMPTY*\n\n🎪 ⟢ _The eShop has no cards right now_\n\n⌨️ ⟢ *Owner:* _add cards with_ _${p} t2edeck add <slot> <cardId> <price>_`);
  }

  // Generate and send the 4x4 grid image
  const imageBuffer = await generateEShopDeckImage();
  if (imageBuffer) {
    const tokenBalance = economy.getEventTokens(senderJid); // 💡 47-l2
    const eventActive = await isTokenEventActive();
    const caption = `🎁 *EVENT SHOP* 🎁\n` +
      `━━━━━━━━━━━━━━━\n` +
      `🎫 Your Tokens: *${tokenBalance}*\n` +
      `📊 Event Status: ${eventActive ? '🟢 ACTIVE' : '🔴 INACTIVE'}\n` +
      `📦 Cards Available: *${inst.eshopDeck.filter(e => e && !e.sold).length}/${filledSlots}* (sold cards are stamped)\n\n` +
      `💡 Use \`${p} eshop buy <slot_number>\` to purchase.\n⚠️ _One event card per person - each card sells once._`;
    try {
      return await getInst().sock_ref.sendMessage(chatId, { image: imageBuffer, caption });
    } catch (err) {
      console.error('[eShop] Failed to send image:', err.message);
    }
  }

  // Fallback: text list if image generation failed
  let msg = `🎁 *EVENT SHOP* 🎁\n`;
  msg += `🎫 Your Tokens: *${economy.getEventTokens(senderJid)}*\n\n`; // 💡 47-l2
  inst.eshopDeck.forEach((entry, i) => {
    if (entry) {
      msg += `*${i + 1}.* ${entry.cardName} (T${entry.tier})${entry.sold ? ' — 🛑 *SOLD*' : ''}\n   🎫 Price: ${entry.price} tokens\n   📺 ${entry.anime}\n\n`;
    }
  });
  msg += `💡 Use \`${p} eshop buy <slot_number>\` to purchase.`;
  return reply(msg);
}

// Old deck-trading eshop, renamed to `eshop deck <subcommand>`
async function cmdEShopDeckTrading(senderJid, reply, chatId, args = [], isMod = false) {
  const p = P();
  const sub = args[0]?.toLowerCase();

  if (sub === 'sell') {
    const deckName = args[1];
    const price = parseInt(args[2]);
    if (!deckName || isNaN(price) || price < 1) {
      return sendUsage(reply, `${p} eshop deck sell`, `${p} eshop deck sell <deck_name> <price>`, `${p} eshop deck sell Waifus 50000`);
    }

    const deck = await CardDeck.findOne({ ...(await ownerOf(senderJid)), name: { $regex: new RegExp(`^${escapeRegex(deckName)}$`, 'i') } });
    if (!deck) return reply(`❌  *DECK NOT FOUND*\n\n🃏 ⟢ *Deck:* _"${deckName}"_`);
    if (deck.cards.length === 0) return reply(`❌  *EMPTY DECK*\n\n🃏 ⟢ _You cannot sell an empty deck!_`);

    // 💡 AUDIT FIX 2026-11-01 (P0): one live listing per deck. Two concurrent
    // listings previously let TWO buyers pay for ONE deck (the second buyer's
    // purchase reassigned the same cards away from the first).
    const __dupListing = await CardMarket.findOne({ deckId: deck._id, status: { $in: ['active', 'pending_approval', 'pending'] } });
    if (__dupListing) return reply(`❌  *ALREADY LISTED*\n\n🃏 ⟢ _"${deck.name}" already has a shop listing (#${__dupListing._id}). Cancel it first._`);

    try {
      await CardMarket.create({
        deckId: deck._id,
        deckName: deck.name,
        sellerId: senderJid,
        type: 'sale',
        price: price,
        isDeck: true,
        status: 'pending_approval',
        approvalStatus: 'pending'
      });
      return reply(`📦  *LISTING SUBMITTED!*\n\n🃏 ⟢ *Deck:* _"${deck.name}"_\n💰 ⟢ *Price:* ${ZENI()}${price.toLocaleString()}\n⏳ ⟢ _A Card Moderator will review it soon_`);
    } catch (err) { return reply(`❌  *LISTING FAILED*\n\n📍 ⟢ _Could not submit the listing — try again_`); }
  }

  if (sub === 'approve' || sub === 'reject') {
    if (!isMod) return reply('❌ Mod only.');
    const id = args[1];
    if (!id) return reply(`❌ Usage: \`${p} eshop deck ${sub} <listing_id>\``);

    try {
      const listing = await CardMarket.findById(id);
      if (!listing || !listing.isDeck) return reply(`❌  *LISTING NOT FOUND*\n\n🔢 ⟢ *Listing:* _#${id}_`);

      if (sub === 'approve') {
        // 💡 AUDIT FIX 2026-11-01 (P0): guarded approve — the old save() could
        // resurrect an already-sold listing for a second purchase.
        const __approved = await CardMarket.findOneAndUpdate(
          { _id: id, isDeck: true, status: 'pending_approval' },
          { $set: { status: 'active', approvalStatus: 'approved' } },
          { new: true }
        );
        if (!__approved) return reply(`❌  *CANNOT APPROVE*\n\n🔢 ⟢ _Listing #${id} was already processed, sold or cancelled_`);
        return reply(`✅  *LISTING APPROVED!*\n\n🔢 ⟢ *Listing:* _#${id}_\n🛒 ⟢ _Now live in the Deck Shop!_`);
      } else {
        const __rejected = await CardMarket.findOneAndUpdate(
          { _id: id, isDeck: true, status: 'pending_approval' },
          { $set: { status: 'cancelled', approvalStatus: 'rejected' } },
          { new: true }
        );
        if (!__rejected) return reply(`❌  *CANNOT REJECT*\n\n🔢 ⟢ _Listing #${id} was already processed, sold or cancelled_`);
        return reply(`❌  *LISTING REJECTED*\n\n🔢 ⟢ *Listing:* _#${id}_`);
      }
    } catch (err) { return reply(`❌  *ACTION FAILED*\n\n📍 ⟢ _Something went wrong — try again_`); }
  }

  if (sub === 'pending') {
    if (!isMod) return reply('❌ Mod only.');
    const pending = await CardMarket.find({ status: 'pending_approval', isDeck: true });
    if (pending.length === 0) return reply(`📭  *ALL CLEAR*\n\n🛒 ⟢ _No pending deck approvals_`);

    let msg = `📋 *PENDING DECK APPROVALS*\n\n`;
    pending.forEach(l => {
      msg += `🆔 ID: \`${l._id}\`\n`;
      msg += `📂 Deck: *${l.deckName}*\n`;
      msg += `👤 Seller: @${economy.getDisplayName(l.sellerId)}\n`;
      msg += `💰 Price: ${ZENI()}${l.price.toLocaleString()}\n`;
      msg += `━━━━━━━━━━━━━━━\n`;
    });
    msg += `💡 Use \`${p} eshop deck approve/reject <id>\``;
    return reply(msg, { mentions: pending.map(l => l.sellerId) });
  }

  if (sub === 'buy') {
    const index = parseInt(args[1]);
    if (isNaN(index)) return sendUsage(reply, `${p} eshop deck buy`, `${p} eshop deck buy <number>`, `${p} eshop deck buy 1`);

    const active = await CardMarket.find({ status: 'active', isDeck: true }).sort({ listedAt: -1 });
    const listing = active[index - 1];
    if (!listing) return reply(`❌  *LISTING NOT FOUND*\n\n🔢 ⟢ *Pick:* _#${index}_`);

    if (listing.sellerId === senderJid) return reply(`❌  *NOT ALLOWED*\n\n🛒 ⟢ _You cannot buy your own deck_`);

    const balance = economy.getBalance(senderJid);
    if (balance < listing.price) return reply(`❌  *INSUFFICIENT FUNDS*\n\n💰 ⟢ *Needed:* ${ZENI()}${listing.price.toLocaleString()}\n📉 ⟢ _Your balance is too low_`);

    try {
      // 💡 AUDIT FIX 2026-11-01 (P0): atomic claim + content recheck. The old
      // find→pay→save let two buyers (same or cross-tenant) both pay for one
      // deck, and let a seller empty the deck between approval and purchase
      // (buyer paid, got an empty cards array, seller kept everything).
      const claimed = await CardMarket.findOneAndUpdate(
        { _id: listing._id, status: 'active', isDeck: true },
        { $set: { status: 'pending' } },
        { new: true }
      );
      if (!claimed) return reply(`❌  *JUST SOLD*\n\n🛒 ⟢ _Someone beat you to this deck_`);

      // Re-verify the deck still has its cards and still belongs to the seller
      const deck = await CardDeck.findById(listing.deckId);
      if (!deck || String(deck.userId) !== String(listing.sellerId) || deck.cards.length === 0) {
        await CardMarket.updateOne({ _id: claimed._id, status: 'pending' }, { $set: { status: 'cancelled', completedAt: new Date() } }).catch(() => {});
        return reply(`❌  *DECK NO LONGER AVAILABLE*\n\n🛒 ⟢ _The seller emptied or altered this deck after approval — purchase aborted, nothing charged_`);
      }

      // Transfer Funds
      economy.removeMoney(senderJid, listing.price);
      economy.addMoney(listing.sellerId, listing.price);

      // Transfer Deck & Cards
      deck.userId = senderJid;
      await deck.save();
      await UserCard.updateMany({ _id: { $in: deck.cards } }, { userId: senderJid, createdAt: new Date(), claimedAt: new Date() });

      claimed.status = 'sold';
      claimed.completedAt = new Date();
      await claimed.save();

      return reply(`🎉  *CONGRATULATIONS!*\n\n🃏 ⟢ *Deck:* _"${listing.deckName}"_\n💰 ⟢ *Paid:* ${ZENI()}${listing.price.toLocaleString()}\n\n📦 ⟢ _The deck is now yours!_`);
    } catch (err) {
      // release the claim so the listing isn't stuck invisible
      try { await CardMarket.updateOne({ _id: listing._id, status: 'pending' }, { $set: { status: 'active' } }); } catch (e) {}
      return reply(`❌  *PURCHASE FAILED*\n\n📍 ⟢ _Could not complete the purchase — try again_`);
    }
  }

  // Default: List Deck Shop
  const active = await CardMarket.find({ status: 'active', isDeck: true }).sort({ listedAt: -1 });
  if (active.length === 0) return reply(`📭  *DECK SHOP EMPTY*\n\n🛒 ⟢ _No decks for sale right now_\n\n💡 ⟢ _Sell yours with_ _.eshop deck sell <name> <price>_`);

  let msg = `🏬 *CARD DECK SHOP* 🏬\n\n`;
  active.forEach((l, i) => {
    msg += `*${i + 1}.* 📂 *${l.deckName}*\n`;
    msg += `   💰 Price: ${ZENI()}${l.price.toLocaleString()}\n`;
    msg += `   👤 Seller: @${economy.getDisplayName(l.sellerId)}\n\n`;
  });
  msg += `💡 Use \`${p} eshop deck buy <number>\` to purchase.`;
  return reply(msg, { mentions: active.map(l => l.sellerId) });
}

async function cmdT2Coll(senderJid, reply, args = []) {
  const p = P();
  if (!args.length) return sendUsage(reply, `${p} t2coll`, `${p} t2coll <deck_slot> [slot2]... | all`, `${p} t2coll 1\n${p} t2coll 1 3 5\n${p} t2coll all`);

  // 💡 P3 (2026-08-16): "all" - empty entire main deck back to collection.
  if (args[0]?.toLowerCase() === 'all') {
    const allDecked = await UserCard.find({ ...(await ownerOf(senderJid)), inMainDeck: true });
    if (!allDecked.length) return reply(`❌  *DECK ALREADY EMPTY*\n\n📭 ⟢ _Your main deck has no cards to move_`);
    let count = 0;
    for (const uc of allDecked) {
      uc.inMainDeck = false;
      uc.mainDeckSlot = null;
      await uc.save();
      count++;
    }
    return reply(`📦  *CARDS RETURNED!*\n\n🔢 ⟢ *Moved:* _${count} card(s) back to collection_\n📭 ⟢ _Your main deck is now empty_`);
  }

  // Parse all slot numbers (skip non-numbers), deduplicate
  const slots = [...new Set(args.map(a => parseInt(a)).filter(n => !isNaN(n) && n > 0))];
  if (!slots.length) return sendUsage(reply, `${p} t2coll`, `${p} t2coll <deck_slot> [slot2]... | all`, `${p} t2coll 1\n${p} t2coll 1 3 5\n${p} t2coll all`);

  const results = [];
  for (const slot of slots) {
    const uc = await UserCard.findOne({ ...(await ownerOf(senderJid)), inMainDeck: true, mainDeckSlot: slot });
    if (!uc) { results.push(`❌ Slot #${slot} - empty`); continue; }
    const card = CARD_INDEX()[uc.cardId];
    uc.inMainDeck = false;
    uc.mainDeckSlot = null;
    await uc.save();
    results.push(`✅ *${card?.cardName ?? uc.cardId}* ← Slot #${slot}`);
  }

  const header = slots.length === 1 ? '📦 Card moved to collection!' : `📦 *${results.filter(r => r.startsWith('✅')).length}* card(s) moved to collection!`;
  return reply(`${header}\n\n${results.join('\n')}`);
}

// 💡 FEATURE 7 (requested a year ago): t2ccoll - move a card FROM a custom
// deck BACK to the collection by collection number.
// Format: .g t2ccoll <coll_index> <deck_name>
//   <coll_index> = the slot number of the card within the custom deck
//   <deck_name>  = the name of the custom deck
// Example: .g t2ccoll 3 Waifus   (removes slot #3 from "Waifus" deck)
//
// This is the inverse of t2cdeck. Previously users had to use
// `cdeck <name> remove <slot>` which used deck-relative slots, not coll
// numbers. The user explicitly asked for the t2ccoll interface.
async function cmdT2CColl(senderJid, reply, args = []) {
  const p = P();

  // Parse: first arg(s) = slot numbers, last part = deck name
  const indices = [];
  let deckNameParts = [];
  let foundNonNumeric = false;
  for (const arg of args) {
    if (!foundNonNumeric && /^\d+$/.test(arg)) {
      indices.push(parseInt(arg));
    } else {
      foundNonNumeric = true;
      deckNameParts.push(arg);
    }
  }
  const deckNameQuery = deckNameParts.join(' ').trim();
  const uniqueIndices = [...new Set(indices.filter(n => n > 0))];

  if (!uniqueIndices.length || !deckNameQuery) {
    return sendUsage(reply, `${p} t2ccoll`, `${p} t2ccoll <slot> [slot2]... <deck_name>`, `${p} t2ccoll 3 Waifus\n${p} t2ccoll 1 5 10 Best Cards`);
  }

  const decks = await CardDeck.find({ ...(await ownerOf(senderJid)) });
  if (decks.length === 0) return reply(`❌  *NO CUSTOM DECKS*\n\n💡 ⟢ _Create one first with_ _.create deck <name>_`);

  let targetDeck = decks.find(d => d.name.toLowerCase() === deckNameQuery.toLowerCase());
  if (!targetDeck) targetDeck = decks.find(d => d.name.toLowerCase().includes(deckNameQuery.toLowerCase()));
  if (!targetDeck) return reply(`❌  *DECK NOT FOUND*\n\n🃏 ⟢ *Deck:* _"${deckNameQuery}"_`);

  // Sort indices descending so we splice from the end first - this keeps
  // the remaining slot numbers stable as we remove cards.
  const sortedIndices = uniqueIndices.sort((a, b) => b - a);
  const results = [];

  for (const slot of sortedIndices) {
    const ucId = targetDeck.cards[slot - 1];
    if (!ucId) { results.push(`❌ Slot #${slot} - empty`); continue; }

    const uc = await UserCard.findById(ucId);
    if (!uc) {
      // Card doc missing - just remove from deck array
      targetDeck.cards.splice(slot - 1, 1);
      results.push(`⚠️ Slot #${slot} - card doc missing, removed from deck`);
      continue;
    }

    const card = CARD_INDEX()[uc.cardId];
    uc.inCustomDeck = false;
    uc.customDeckName = null;
    uc.customDeckSlot = null;
    await uc.save();

    targetDeck.cards.splice(slot - 1, 1);
    results.push(`✅ *${card?.cardName ?? uc.cardId}* ← Slot #${slot} of "${targetDeck.name}"`);
  }

  await targetDeck.save();
  await renumberCustomDeckSlots(targetDeck); // 💡 UPGRADE 2026-10-29: keep stored slots aligned after removals

  // Re-sort results ascending for display
  results.sort((a, b) => {
    const aNum = parseInt(a.match(/#(\d+)/)?.[1] || '0');
    const bNum = parseInt(b.match(/#(\d+)/)?.[1] || '0');
    return aNum - bNum;
  });

  const header = uniqueIndices.length === 1
    ? `📦 Card moved from custom deck to collection!`
    : `📦 *${results.filter(r => r.startsWith('✅')).length}* card(s) moved from *"${targetDeck.name}"* to collection!`;
  return reply(`${header}\n\n${results.join('\n')}`);
}

// 💡 FEATURE 8: Rc - admin/mod tool to FORCIBLY delete a card from ANY
// player's collection. Used for regulation, cloning bugs, event duplication.
// Format: .g rc @user <card_name> [tier]
// The command searches the target's collection (including decks) for the
// exact card name (+ optional tier) and deletes the FIRST match.
// Permission: Owner / GlobalMod / CardMod only.
async function cmdRc(senderJid, reply, args = [], isCardMod = false, m = {}) {
  const p = P();
  if (!isCardMod) return reply('❌ Rc (regulation card removal) is for moderators and above only.'), true;

  // Parse: @mention or reply → target user, then card name (+ optional tier)
  // 💡 FIX 2026-10-08: reply/quote now works too (getTaggedJid).
  const mentioned = getTaggedJid(m);
  if (!mentioned) return reply(`❌ Usage: \`${p} rc @user <card_name> [tier]\`\n\n_Tag the player whose card you want to delete._`), true;
  // 💡 FIX 2026-10-08: resolve the mention - raw mention JIDs miss cards that
  // live under the player's other identity format.
  const targetJid = resolveMentionJid(mentioned);

  // args after the mention
  const parts = args.filter(a => !a.includes('@') && !/^\d{10,}/.test(a));
  if (parts.length === 0) return reply(`❌ Usage: \`${p} rc @user <card_name> [tier]\``), true;

  // Last part might be a tier (S, 6, 5, 4, 3, 2, 1, E)
  const validTiers = ['S', '6', '5', '4', '3', '2', '1', 'E'];
  let tierFilter = null;
  if (parts.length > 1 && validTiers.includes(parts[parts.length - 1].toUpperCase())) {
    tierFilter = parts.pop().toUpperCase();
  }
  const cardNameQuery = parts.join(' ').toLowerCase().trim();
  if (!cardNameQuery) return reply(`❌ Usage: \`${p} rc @user <card_name> [tier]\``), true;

  // Search target's entire collection (main deck + custom decks + collection + market)
  const allCards = await UserCard.find({ userId: targetJid }).sort({ createdAt: 1 });
  let targetUc = null;
  for (const uc of allCards) {
    const card = CARD_INDEX()[uc.cardId];
    if (!card) continue;
    if (card.cardName && card.cardName.toLowerCase() === cardNameQuery) {
      if (tierFilter && String(card.tier).toUpperCase() !== tierFilter) continue;
      targetUc = uc;
      break;
    }
  }
  // Fallback: substring match
  if (!targetUc) {
    for (const uc of allCards) {
      const card = CARD_INDEX()[uc.cardId];
      if (!card) continue;
      if (card.cardName && card.cardName.toLowerCase().includes(cardNameQuery)) {
        if (tierFilter && String(card.tier).toUpperCase() !== tierFilter) continue;
        targetUc = uc;
        break;
      }
    }
  }

  if (!targetUc) {
    return reply(`❌  *CARD NOT FOUND*\n\n🔎 ⟢ *Query:* _"${cardNameQuery}"_${tierFilter ? `\n🏆 ⟢ *Tier:* _${tierFilter}_` : ''}\n👤 ⟢ *Owner:* _@${economy.getDisplayName(targetJid)}_`, { mentions: [targetJid] }), true;
  }

  const card = CARD_INDEX()[targetUc.cardId];
  const location = targetUc.inMainDeck ? 'Main Deck' : (targetUc.inCustomDeck ? `Custom Deck: ${targetUc.customDeckName}` : (targetUc.forSale ? 'Market' : 'Collection'));

  // If in a custom deck, remove from the deck's cards array
  if (targetUc.inCustomDeck && targetUc.customDeckName) {
    const deck = await CardDeck.findOne({ userId: targetJid, name: targetUc.customDeckName });
    if (deck) {
      deck.cards = deck.cards.filter(id => id.toString() !== targetUc._id.toString());
      await deck.save();
    }
  }

  await UserCard.findByIdAndDelete(targetUc._id);
  await cardAudit('regulation_rc', targetUc, { actor: senderJid, chatId: m && m.key && m.key.remoteJid });

  return reply(`🗑️  *REGULATION REMOVAL*\n\n👤 ⟢ *Target:* _@${economy.getDisplayName(targetJid)}_\n🃏 ⟢ *Card:* _${card.cardName}_ (Tier ${card.tier})\n📍 ⟢ *Was in:* _${location}_\n\n⚠️ ⟢ _Card has been permanently deleted._`, { mentions: [targetJid] }), true;
}

// 💡 FEATURE 9: Erc - same as Rc but for event cards. Searches by event
// card ID prefix (E-XXXXX) or event card name.
// Format: .g erc @user <event_card_name_or_id>
async function cmdErc(senderJid, reply, args = [], isCardMod = false, m = {}) {
  const p = P();
  if (!isCardMod) return reply('❌ Erc (event regulation card removal) is for moderators and above only.'), true;

  const mentioned = getTaggedJid(m); // 💡 FIX 2026-10-08: reply/quote works too
  if (!mentioned) return reply(`❌ Usage: \`${p} erc @user <event_card_name_or_id>\``), true;
  // 💡 FIX 2026-10-08: resolve the mention (same as .rc).
  const targetJid = resolveMentionJid(mentioned);

  const parts = args.filter(a => !a.includes('@') && !/^\d{10,}/.test(a));
  if (parts.length === 0) return reply(`❌ Usage: \`${p} erc @user <event_card_name_or_id>\``), true;

  const query = parts.join(' ').toLowerCase().trim();
  const allCards = await UserCard.find({ userId: targetJid }).sort({ createdAt: 1 });
  let targetUc = null;
  for (const uc of allCards) {
    const card = CARD_INDEX()[uc.cardId];
    if (!card || !isEventCard(card)) continue;
    if (uc.cardId.toLowerCase() === query || (card.cardName && card.cardName.toLowerCase() === query) || (card.cardName && card.cardName.toLowerCase().includes(query))) {
      targetUc = uc;
      break;
    }
  }

  if (!targetUc) {
    return reply(`❌  *CARD NOT FOUND*\n\n🔎 ⟢ *Query:* _"${query}"_\n👤 ⟢ *Owner:* _@${economy.getDisplayName(targetJid)}_`, { mentions: [targetJid] }), true;
  }

  const card = CARD_INDEX()[targetUc.cardId];

  // Remove from custom deck if applicable
  if (targetUc.inCustomDeck && targetUc.customDeckName) {
    const deck = await CardDeck.findOne({ userId: targetJid, name: targetUc.customDeckName });
    if (deck) {
      deck.cards = deck.cards.filter(id => id.toString() !== targetUc._id.toString());
      await deck.save();
    }
  }

  await UserCard.findByIdAndDelete(targetUc._id);
  await cardAudit('regulation_erc', targetUc, { actor: senderJid, chatId: m && m.key && m.key.remoteJid });

  return reply(`🗑️  *EVENT REGULATION REMOVAL*\n\n👤 ⟢ *Target:* _@${economy.getDisplayName(targetJid)}_\n🃏 ⟢ *Card:* _${card.cardName}_ (${targetUc.cardId})\n\n⚠️ ⟢ _Event card has been permanently deleted._`, { mentions: [targetJid] }), true;
}

// 💡 FEATURE 10: Tcoll - TRUE collection. Shows ALL cards the user owns,
// including cards hidden in custom decks and event cards. The regular
// `.g coll` only shows cards in the loose collection (not in any deck).
// Format: .g tcoll  OR  .g tcoll --tier
async function cmdTcoll(senderJid, reply, chatId, args = []) {
  const inst = getInst();
  const p = P();
  const tierMode = args.includes('--tier');

  // Fetch ALL cards regardless of deck/market status
  const allOwned = await UserCard.find({ ...(await ownerOf(senderJid)) }).sort({ createdAt: 1, _id: 1 });
  if (!allOwned.length) return reply(`📭  *TRUE COLLECTION EMPTY*\n\n💡 ⟢ _Every card you own, across all decks_`);

  if (tierMode) {
    // Tier-grouped view
    const tiers = { 'S': [], 'E': [], '6': [], '5': [], '4': [], '3': [], '2': [], '1': [] };
    const tierEmoji = { 'S': '👑', 'E': '🎁', '6': '💎', '5': '✨', '4': '🎗', '3': '🔮', '2': '🌈', '1': '🎴' };

    allOwned.forEach((uc, i) => {
      const card = CARD_INDEX()[uc.cardId];
      if (card) {
        const t = String(card.tier);
        if (tiers[t]) {
          let loc = '📜';
          if (uc.inMainDeck) loc = '🎴';
          else if (uc.inCustomDeck) loc = '📁';
          else if (uc.forSale) loc = '🏷️';
          tiers[t].push({ name: card.cardName, index: i + 1, loc });
        }
      }
    });

    let msg = `🃏 *TRUE COLLECTION | Tier View*\n`;
    msg += `📦 Total: ${allOwned.length} cards (including decks & market)\n\n`;
    for (const t of ['S', 'E', '6', '5', '4', '3', '2', '1']) {
      if (tiers[t].length > 0) {
        const label = TIER_LABEL[t] || `TIER ${t}`;
        msg += `${tierEmoji[t]} *${label}* (${tiers[t].length})\n`;
        tiers[t].forEach((item) => {
          msg += `  ${item.loc} #${item.index} ⟢ ${item.name}\n`;
        });
        msg += `\n`;
      }
    }
    msg += `_📂 = custom deck, 🎴 = main deck, 🏷️ = market, 📜 = collection_`;
    return reply(msg);
  }

  // Flat list view
  let msg = `🃏 *TRUE COLLECTION*\n`;
  msg += `━━━━━━━━━━━━━━━\n`;
  msg += `📦 *Total:* ${allOwned.length} (including decks & market)\n\n`;

  for (let i = 0; i < allOwned.length; i++) {
    const card = CARD_INDEX()[allOwned[i].cardId];
    if (card) {
      let loc = '📜';
      if (allOwned[i].inMainDeck) loc = '🎴';
      else if (allOwned[i].inCustomDeck) loc = '📁';
      else if (allOwned[i].forSale) loc = '🏷️';
      msg += `${loc} *#${i + 1} ⟢ ${card.cardName}* (${card.tier})\n`;
    }
  }
  msg += `\n_📂 = custom deck, 🎴 = main deck, 🏷️ = market, 📜 = collection_\n`;
  msg += `_Use \`${p} tcoll --tier\` for tier-grouped view._`;

  return reply(msg);
}

// 💡 FEATURE 11: Ecoll - event collection. Shows ALL event cards the user
// owns, separated by tier. For event flexing.
// Format: .g ecoll  OR  .g ecoll --tier
async function cmdEcoll(senderJid, reply, chatId, args = []) {
  const p = P();

  // Fetch ALL cards, filter to event cards only
  const allOwned = await UserCard.find({ ...(await ownerOf(senderJid)) }).sort({ createdAt: 1, _id: 1 });
  const eventCards = [];
  allOwned.forEach((uc, i) => {
    const card = CARD_INDEX()[uc.cardId];
    if (card && isEventCard(card)) {
      eventCards.push({ uc, card, collNum: i + 1 });
    }
  });

  if (!eventCards.length) return reply(`📭  *NO EVENT CARDS*\n\n🎪 ⟢ _You don't own any event cards yet_`);

  // Group by tier
  const tiers = { 'S': [], '6': [], '5': [], '4': [], '3': [], '2': [], '1': [], 'E': [] };
  const tierEmoji = { 'S': '👑', '6': '💎', '5': '✨', '4': '🎗', '3': '🔮', '2': '🌈', '1': '🎴', 'E': '🎁' };

  eventCards.forEach(item => {
    const t = String(item.card.tier);
    if (tiers[t]) tiers[t].push(item);
  });

  let msg = `🎁 *EVENT COLLECTION*\n`;
  msg += `━━━━━━━━━━━━━━━\n`;
  msg += `📦 *Total Event Cards:* ${eventCards.length}\n\n`;

  for (const t of ['S', '6', '5', '4', '3', '2', '1', 'E']) {
    if (tiers[t].length > 0) {
      const label = TIER_LABEL[t] || `TIER ${t}`;
      msg += `${tierEmoji[t]} *${label}* (${tiers[t].length})\n`;
      tiers[t].forEach((item) => {
        let loc = '📜';
        if (item.uc.inMainDeck) loc = '🎴';
        else if (item.uc.inCustomDeck) loc = '📁';
        else if (item.uc.forSale) loc = '🏷️';
        msg += `  ${loc} *${item.card.cardName}* (#${item.collNum})\n`;
      });
      msg += `\n`;
    }
  }
  msg += `_📂 = custom deck, 🎴 = main deck, 🏷️ = market, 📜 = collection_`;

  return reply(msg);
}


async function cmdSwapCard(senderJid, reply, args = []) {
  const p = P();
  // Support ".j swap card 1 and 2" or ".j swap 1 2"
  let a, b;
  if (args[0] === 'card') {
    a = parseInt(args[1]);
    b = parseInt(args[3]);
  } else {
    a = parseInt(args[0]);
    b = parseInt(args[1]);
  }

  if (isNaN(a) || isNaN(b)) return sendUsage(reply, `${p} swap card`, `${p} swap card <a> and <b>`, `${p} swap card 1 and 2`);

  const cardA = await UserCard.findOne({ ...(await ownerOf(senderJid)), inMainDeck: true, mainDeckSlot: a });
  const cardB = await UserCard.findOne({ ...(await ownerOf(senderJid)), inMainDeck: true, mainDeckSlot: b });

  if (!cardA && !cardB) return reply(`❌  *EMPTY SLOTS*\n\n🔢 ⟢ _Both deck slots are empty — nothing to swap_`);

  if (cardA) cardA.mainDeckSlot = b;
  if (cardB) cardB.mainDeckSlot = a;

  if (cardA) await cardA.save();
  if (cardB) await cardB.save();

  return reply(`✅  *SLOTS SWAPPED!*\n\n🔢 ⟢ *Swapped:* _Slot #${a} ↔ Slot #${b}_`);
}

// 💡 2026-10-25 (multi-gift): ONE transfer routine for single + bulk gifts.
// Order matters: count the recipient's copies BEFORE the deck-array pull and
// the save, then the full 2026-10-08 state reset (the recipient must never
// inherit the sender's market/auction/deck flags), then the economy-account
// ensure. Returns recipientCopies for the already-owns hint line.
async function giftTransferCard(uc, senderJid, targetJid) {
  const recipientCopies = await UserCard.countDocuments({ userId: targetJid, cardId: uc.cardId });

  // 💡 FIX 2026-10-08: full state reset on transfer. The old code only cleared
  // inMainDeck/mainDeckSlot - if the card carried ANY other committed flag
  // (data drift), the recipient inherited the sender's market/auction/deck
  // state (ghost listings, phantom deck slots).
  // Also pull the card out of any custom-deck array it still lingers in.
  if (uc.inCustomDeck && uc.customDeckName) {
    await CardDeck.updateMany({ ...(await ownerOf(senderJid)), name: uc.customDeckName }, { $pull: { cards: uc._id } }).catch(() => {});
  }
  uc.userId = targetJid;
  // 💡 FIX 2026-10-08 (owner report): a received card kept its ORIGINAL claim
  // date, so in the recipient's .coll it filed in mid-list by the SENDER's old
  // claim order - impossible to tell what had just arrived. Refresh both
  // timestamps so received cards sort last (newest) exactly like a fresh claim.
  uc.createdAt = new Date();
  uc.claimedAt = new Date();
  uc.inMainDeck = false;
  uc.mainDeckSlot = null;
  uc.inCustomDeck = false;
  uc.customDeckName = null;
  uc.customDeckSlot = null;
  uc.forSale = false;
  uc.salePrice = null;
  uc.inAuction = false;
  await uc.save();

  // 💡 FIX 2026-10-08: make sure the recipient actually HAS an economy
  // account under the identity we just wrote - otherwise the gift sits in a
  // userId with no user doc (43 such orphans in the audit) and is invisible
  // until they happen to register under the exact same format.
  try { economy.getOrCreateUser(targetJid); } catch (e) { /* non-fatal */ }

  return recipientCopies;
}

async function cmdCG(senderJid, reply, args = [], m) {
  const p = P();
  // Usage: .cg @user <index> [-deck | -coll]
  //   .cg @user 5        -> gifts collection card #5 (instant, same numbering as .coll)
  //   .cg @user 5 -coll  -> same thing, explicit
  //   .cg @user 5 -deck  -> gifts main-deck slot #5
  // 💡 2026-10-08 (owner request): source flag accepts -deck/-coll with or
  // without the dash, any case. Default source = collection ("gift from
  // your coll instead of deck").
  const mentionedJid = getTaggedJid(m); // 💡 FIX 2026-10-08: @mention OR reply/quote
  if (!mentionedJid) return sendUsage(reply, `${p} cg`, `${p} cg @user <index(es)> [-deck | -coll]`, `${p} cg @user 190,201,28 -deck`);

  // 💡 FIX 2026-10-08: resolve the mention to the identity the economy DB
  // knows. Raw mentions created orphaned cards the recipient could never see.
  const targetJid = resolveMentionJid(mentionedJid);

  const flagArgs = args.map(a => String(a).toLowerCase());
  const wantsDeck = flagArgs.some(a => a === '-deck' || a === 'deck' || a === '-d');
  const wantsColl = flagArgs.some(a => a === '-coll' || a === 'coll' || a === '-collection');
  // 💡 2026-10-25 (multi-gift): collect comma/space separated indexes —
  // ".j cg @user 190,201,28,114,295". Flags (-deck/-coll) never count as
  // indexes; "7x" still parses as 7 exactly like the old parseInt behavior.
  const flagTokens = new Set(['-deck', 'deck', '-d', '-coll', 'coll', '-collection']);
  const indexList = [];
  for (const a of args) {
    const s = String(a).toLowerCase();
    if (flagTokens.has(s)) continue;
    const parts = s.includes(',') ? s.split(',') : [s];
    for (const part of parts) {
      const n = parseInt(part);
      if (!isNaN(n) && n > 0) indexList.push(n);
    }
  }
  const deduped = [...new Set(indexList)];
  const index = deduped[0];

  if (deduped.length === 0) return sendUsage(reply, `${p} cg`, `${p} cg @user <index(es)> [-deck | -coll]`, `${p} cg @user 190,201,28`);
  if (wantsDeck && wantsColl) return reply(`❌  *PICK ONE SOURCE*\n\n🧭 ⟢ _Use \`-deck\` or \`-coll\` — not both_`);

  if (targetJid === senderJid) return reply(`❌  *SELF GIFT*\n\n📍 ⟢ _You cannot gift a card to yourself_`);

  // 💡 2026-10-25 (owner: "make thus a command sending multiple cards
  // .j cg 190,201,28,114,295"): comma/space separated indexes gift in ONE
  // command. ONE numbered-collection snapshot resolves every index up front —
  // the numbers the sender typed are the numbers .coll prints right now,
  // because earlier gifts inside the same batch must NOT renumber later ones
  // (transfers happen per card _id). Locked/listed/in-auction cards are
  // skipped with a per-line reason instead of failing the whole batch.
  if (deduped.length > 1) {
    const CG_BULK_MAX = 10;
    if (deduped.length > CG_BULK_MAX) {
      return reply(`❌  *TOO MANY CARDS*\n\n🧭 ⟢ _Bulk gift caps at ${CG_BULK_MAX} per command — you listed ${deduped.length}_`);
    }
    let items;
    if (wantsDeck) {
      // deck slots are fixed positions - they never renumber
      const deckCards = await UserCard.find({ ...(await ownerOf(senderJid)), inMainDeck: true, mainDeckSlot: { $in: deduped } });
      const bySlot = new Map(deckCards.map(d => [d.mainDeckSlot, d]));
      items = deduped.map(i => ({ index: i, uc: bySlot.get(i) || null }));
    } else {
      // coll numbering SHIFTS as cards leave - resolve every index against
      // ONE snapshot of the exact .coll filter chain, transfer per _id
      const numbered = await getNumberedCollection(senderJid);
      items = deduped.map(i => ({ index: i, uc: numbered[i - 1] || null }));
    }
    const seen = new Set();
    const lines = [];
    let sentCount = 0;
    for (const { index: i, uc: snapUc } of items) {
      if (!snapUc) { lines.push(`▫️ *#${i}* — ❌ _no card in that ${wantsDeck ? 'deck slot' : 'coll slot'}_`); continue; }
      if (seen.has(String(snapUc._id))) continue;
      seen.add(String(snapUc._id));
      // fresh read right before the transfer - the snapshot can go stale
      const uc = await UserCard.findById(snapUc._id);
      const card = CARD_INDEX()[uc?.cardId];
      const nm = card?.cardName || uc?.cardId || `#${i}`;
      if (!uc) { lines.push(`▫️ *#${i}* — ❌ _${nm}: vanished mid-batch_`); continue; }
      if (uc.isLocked) { lines.push(`▫️ *#${i}* — 🔒 _${nm}: locked, skipped_`); continue; }
      if (uc.forSale) { lines.push(`▫️ *#${i}* — 🛒 _${nm}: listed, skipped_`); continue; }
      if (uc.inAuction) { lines.push(`▫️ *#${i}* — 🔨 _${nm}: in auction, skipped_`); continue; }
      const recipientCopies = await giftTransferCard(uc, senderJid, targetJid);
      sentCount++;
      lines.push(`▫️ *#${i}* — ✅ _${nm}_ \`${uc.cardId}\`${recipientCopies > 0 ? ` (their copy #${recipientCopies + 1})` : ''}`);
    }
    return reply(
      `🎁  *BULK GIFT — ${sentCount}/${items.length} SENT*\n\n` +
      `👤 ⟢ *From:* _@${economy.getDisplayName(senderJid)}_\n` +
      `🎯 ⟢ *To:* _@${economy.getDisplayName(targetJid)}_\n\n` +
      lines.join('\n'),
      { mentions: [senderJid, targetJid] }
    );
  }

  let uc;
  let sourceLabel;
  if (wantsDeck) {
    uc = await UserCard.findOne({ ...(await ownerOf(senderJid)), inMainDeck: true, mainDeckSlot: index });
    sourceLabel = `Main Deck (Slot #${index})`;
  } else {
    // Numbering matches `.coll` EXACTLY: non-deck, non-custom, non-sale,
    // orphans dropped - the identical filter chain the collection prints.
    // In-auction cards STAY in the numbering (they show in .coll too), so
    // indexes never shift; the inAuction guard below catches those with a
    // friendly error instead of silently skipping and shifting numbers.
    uc = (await getNumberedCollection(senderJid))[index - 1];
    sourceLabel = `Collection #${index}`;
  }

  if (!uc) return reply(`❌  *CARD NOT FOUND*\n\n🃏 ⟢ _No card #${index} in your ${wantsDeck ? 'deck' : 'collection'}_`);
  if (uc.isLocked) return reply(`🔒  *CARD LOCKED*\n\n📍 ⟢ _Unlock this card before gifting it_`);
  // 💡 FIX 2026-10-08 (gift-vs-market race): a deck card can simultaneously be
  // listed for sale (.sc) or in an auction (.auction). Gifting it anyway let
  // the later buyer/winner PAY and then yank the card away from the gift
  // recipient - cards "randomly disappearing" right after arriving. Block
  // committed cards like .sc/.auction already do.
  if (uc.forSale) return reply(`🛒  *CARD IS LISTED*\n\n📍 ⟢ _Unlist it first — or gift a different card_`);
  if (uc.inAuction) return reply(`🔨  *CARD IN AUCTION*\n\n📍 ⟢ _Wait for the auction to end before gifting_`);

  // 💡 FIX 2026-10-08 (owner report): check if the recipient already owns this
  // card BEFORE the transfer, so the confirmation can say so - gift order
  // numbers gave no clue whether the card was new to them or a duplicate.
  const recipientCopies = await giftTransferCard(uc, senderJid, targetJid);

  const card = CARD_INDEX()[uc.cardId];
  const dupLine = recipientCopies > 0 ? `\n💡 ⟢ _They already owned this card — this is copy #${recipientCopies + 1}_` : '';
  return reply(`🎁  *GIFT SENT!*\n\n👤 ⟢ *From:* _@${economy.getDisplayName(senderJid)}_\n🎯 ⟢ *To:* _@${economy.getDisplayName(targetJid)}_\n🃏 ⟢ *Card:* _${card?.cardName || uc.cardId}_\n🆔 ⟢ *ID:* \`${uc.cardId}\`\n📦 ⟢ *Source:* _${sourceLabel}_${dupLine}`, { mentions: [senderJid, targetJid] });
}

async function cmdCS(reply, args = [], perms = {}) {
  // 💡 perms = { isOwner, isCardMod }
  // Non-mods cannot search event (E-tier) cards.
  const canViewEvents = perms.isOwner || perms.isCardMod;
  const p = P();
  if (args.length === 0) return sendUsage(reply, `${p} cs`, `${p} cs <name or series> [| tier] [--page n]`, `${p} cs olivier armstrong | 5`);

  let page = 1;
  const pageIdx = args.findIndex(a => a === '--page' || a === '-p');
  if (pageIdx !== -1 && args[pageIdx+1]) {
    page = parseInt(args[pageIdx+1]) || 1;
    args.splice(pageIdx, 2);
  }

  // 💡 OWNER BRIEF 2026-10-09 §1: ".j cs olivier armstrong | 5" — the pipe IS
  // a tier separator. The old parser only knew the literal word "tier", so
  // the pipe + number were swallowed into the query and valid names failed.
  // FIX (2026-12-12): "| T3" never matched because tiers are stored as "3"
  // (T3/tier 3 were compared literally), and "derby| T2" (pipe glued to a
  // word) was never split. Split glued pipes, then normalise T3/tier 3/3/S.
  let tierFilter = null;
  const _tierNorm = (v) => { const m = String(v || '').trim().match(/^(?:t(?:ier)?\s*)?(\d|s|e)$/i); return m ? m[1].toUpperCase() : null; };
  let work = args.join(' ').replace(/\|/g, ' | ').split(/\s+/).filter(Boolean);
  const pipeIdx = work.indexOf('|');
  if (pipeIdx !== -1) {
    const rest = work.slice(pipeIdx + 1);
    const t = _tierNorm(rest.join(' ')) || _tierNorm(rest[rest.length - 1]) || (rest[0] && rest[0].toLowerCase() === 'tier' ? _tierNorm(rest[1]) : null);
    if (t) tierFilter = t;
    work = work.slice(0, pipeIdx);
  }
  const tierWordIdx = work.findIndex(a => a.toLowerCase() === 'tier');
  if (tierWordIdx !== -1 && work[tierWordIdx + 1]) {
    tierFilter = _tierNorm(work[tierWordIdx + 1]) || String(work[tierWordIdx + 1]).toUpperCase();
    work.splice(tierWordIdx, 2);
  }
  if (!tierFilter && work.length > 1) {
    const t = /^t\d$/i.test(work[work.length - 1]) ? _tierNorm(work[work.length - 1]) : null;
    if (t) { tierFilter = t; work.pop(); }
  }

  const query = work.join(' ').toLowerCase().trim();
  // 💡 OWNER BRIEF §1: token-AND matching across name AND series (the old
  // whole-string includes() had the "Olivier Mira Armstrong" failure mode).
  const tokens = _nameTokens(query);
  let matches = ALL_CARDS().filter(c =>
    _cardMatchesTokens(c, tokens, true) ||
    (query && String(c.id).toLowerCase() === query)
  );

  if (tierFilter) {
    // 💡 MOD-ONLY GATE: Non-mods cannot search for event cards.
    if (tierFilter === 'E' && !canViewEvents) {
      return reply(`❌ Event card search is for moderators and above only.`);
    }
    // For event card filter, match by ID prefix since event cards now
    // have real tiers (1-6, S) instead of tier 'E'
    if (tierFilter === 'E') {
      matches = matches.filter(c => isEventCard(c));
    } else {
      matches = matches.filter(c => String(c.tier) === tierFilter);
    }
  }

  // 💡 MOD-ONLY GATE: Filter out E-tier cards from non-mod search results
  // entirely (even when no tier filter is specified).
  if (!canViewEvents) {
    matches = matches.filter(c => !isEventCard(c));  // Hide event cards from non-mods
  }
  
  if (matches.length === 0) return reply(`🔍 No cards found matching *"${query}"*${tierFilter ? ` in Tier ${tierFilter}` : ''}`);

  // 💡 OWNER BRIEF §1: best matches first (exact-name > name-prefix > spread)
  matches.sort((a, b) =>
    _cardRelevance(a, tokens) - _cardRelevance(b, tokens) ||
    String(a.tier).localeCompare(String(b.tier), undefined, { numeric: true }) ||
    String(a.id).localeCompare(String(b.id)));

  const pageSize = 15;
  const totalFound = matches.length;
  const totalPages = Math.ceil(totalFound / pageSize);
  if (page > totalPages) page = totalPages;
  const start = (page - 1) * pageSize;
  const chunk = matches.slice(start, start + pageSize);

  let msg = `🔍 *Search Results for "${query}"*${tierFilter ? ` (Tier ${tierFilter})` : ''}\n`;
  msg += `━━━━━━━━━━━━━━━\n`;
  msg += `📦 Found ${totalFound} matches\n`;
  msg += `📖 Page: ${page} / ${totalPages}\n\n`;
  
  chunk.forEach(c => {
    msg += `▫️ *${c.cardName}* (${c.tier})\n   ➥ ID: \`${c.id}\` | Series: _${c.animeName}_\n`;
  });

  if (totalPages > 1) {
    msg += `\n💡 Use \`${p} cs ${query} ${tierFilter ? 'tier '+tierFilter : ''} --page ${page + 1 <= totalPages ? page + 1 : 1}\` for more.`;
  }

  return reply(msg);
}

async function cmdBuyCard(senderJid, reply, args = []) {
  const p = P();
  const inst = getInst();

  if (args.length > 0) {
    const index = parseInt(args[0]);
    if (!isNaN(index)) {
        const active = await CardMarket.find({ status: 'active', type: 'sale' }).sort({ listedAt: -1 });
        const listing = active[index - 1];
        if (!listing) return reply(`❌  *LISTING NOT FOUND*\n\n🔢 ⟢ *Pick:* _#${index}_`);

        if (listing.sellerId === senderJid) return reply(`❌  *NOT ALLOWED*\n\n🛒 ⟢ _You cannot buy your own card_`);

        const balance = economy.getBalance(senderJid);
        if (balance < listing.price) return reply(`❌  *INSUFFICIENT FUNDS*\n\n💰 ⟢ *Needed:* ${ZENI()}${listing.price.toLocaleString()}\n📉 ⟢ _Your balance is too low_`);

        try {
            // 💡 FIX 2026-08-31 (double-sell race): ATOMICALLY claim the listing
            // before moving any money. Previously two concurrent buyers both read
            // status:'active', both paid, seller was credited twice, and the card
            // went to whichever update landed last - one buyer paid for nothing.
            const claimed = await CardMarket.findOneAndUpdate(
              { _id: listing._id, status: 'active' },
              { $set: { status: 'pending' } },
              { new: true }
            );
            if (!claimed) {
              return reply(`❌  *SOLD OUT*\n\n🛒 ⟢ _This listing was just bought by someone else_`);
            }

            // 💡 P4 Item 6: 10% tax on card sales - buyer pays full price,
            // seller gets 90%, 10% evaporates (genuine sink).
            const taxAmount = Math.floor(listing.price * 0.10);
            const sellerGets = listing.price - taxAmount;
            const paid = economy.removeMoney(senderJid, listing.price, `Bought card ${listing.cardId}`);
            if (!paid) {
              await CardMarket.updateOne({ _id: listing._id }, { $set: { status: 'active' } });
              return reply(`❌  *PURCHASE FAILED*\n\n📍 ⟢ _Your wallet balance changed mid-transaction_`);
            }
            const credited = economy.addMoney(listing.sellerId, sellerGets, `Sold card ${listing.cardId} (after 10% tax)`);
            if (!credited) {
              // Roll back the buyer's payment
              economy.addMoney(senderJid, listing.price, `Card purchase rollback (seller credit failed)`);
              await CardMarket.updateOne({ _id: listing._id }, { $set: { status: 'active' } });
              return reply(`❌  *PURCHASE FAILED*\n\n📍 ⟢ _Seller could not be credited — try again later_`);
            }

            // Transfer card ownership
            // 💡 FIX 2026-08-31 (deck corruption): sc only lists DECK cards
            // (inMainDeck:true), so the buyer inherited the seller's deck slot -
            // decks could exceed 12 cards with slot collisions. Clear deck state
            // like finalizeAuctions does.
            // 💡 FIX 2026-10-08 (vanishing cards): also free the card from the
            // seller's custom-deck arrays and clear custom-deck/sale leftovers,
            // so the buyer never inherits ghost deck state.
            const prevCard = await UserCard.findById(listing.userCardId).select('userId inCustomDeck customDeckName').lean().catch(() => null);
            if (prevCard?.inCustomDeck && prevCard.customDeckName) {
              await CardDeck.updateMany({ userId: prevCard.userId, name: prevCard.customDeckName }, { $pull: { cards: listing.userCardId } }).catch(() => {});
            }
            const updated = await UserCard.findByIdAndUpdate(listing.userCardId, { userId: senderJid, forSale: false, salePrice: null, inAuction: false, inMainDeck: false, mainDeckSlot: null, inCustomDeck: false, customDeckName: null, customDeckSlot: null, createdAt: new Date(), claimedAt: new Date() });
            if (!updated) {
              // Roll back the transaction - neither party should lose out.
              // 💡 FIX 2026-08-31: refund the seller the 90% they actually
              // received (was: full price removed from seller).
              economy.addMoney(senderJid, listing.price, `Card purchase rollback (card not found)`);
              economy.removeMoney(listing.sellerId, sellerGets, `Card sale rollback (card not found)`);
              await CardMarket.updateOne({ _id: listing._id }, { $set: { status: 'active' } });
              return reply(`❌  *PURCHASE FAILED*\n\n📍 ⟢ _That listing just went stale — try the market listing again_`);
            }

            listing.status = 'sold';
            listing.completedAt = new Date();
            await listing.save();
            const card = CARD_INDEX()[listing.cardId];
            return reply(`✅  *PURCHASE COMPLETE!*\n\n🃏 ⟢ *Card:* _${card?.cardName || listing.cardId}_\n💰 ⟢ *Paid:* ${ZENI()}${listing.price.toLocaleString()}\n\n📦 ⟢ _Added to your collection_`);
        } catch (err) {
            console.error('[CardMarket] Purchase error:', err);
            // Best-effort un-claim so the listing isn't stuck in 'pending'
            try { await CardMarket.updateOne({ _id: listing._id, status: 'pending' }, { $set: { status: 'active' } }); } catch (_) {}
            return reply(`❌  *PURCHASE FAILED*\n\n📍 ⟢ _${err.message || 'unknown error'}_`);
        }
    }
  }

  const active = await CardMarket.find({ status: 'active', type: 'sale' }).sort({ listedAt: -1 }).limit(10);
  if (active.length === 0) return reply(`📭  *MARKET EMPTY*\n\n🛒 ⟢ _No cards currently listed for sale_`);

  let msg = `🛒 *CARD MARKET | SALE LISTINGS*\n\n`;
  active.forEach((l, i) => {
    const card = CARD_INDEX()[l.cardId];
    msg += `*${i + 1}.* ${card?.cardName || 'Unknown'} (${card?.tier || '?'})\n`;
    msg += `   💰 Price: ${ZENI()}${l.price.toLocaleString()}\n`;
    msg += `   👤 Seller: @${economy.getDisplayName(l.sellerId)}\n\n`;
  });

  msg += `💡 Use \`${p} buycard <number>\` to purchase.`;
  return reply(msg, { mentions: active.map(l => l.sellerId) });
}

async function cmdSC(senderJid, reply, args = []) {
  const p = P();
  const slot = parseInt(args[0]);
  const price = parseInt(args[1]);

  if (isNaN(slot) || isNaN(price) || price < 1) return sendUsage(reply, `${p} sc`, `${p} sc <deck_slot> <price>`, `${p} sc 1 5000`);

  const uc = await UserCard.findOne({ ...(await ownerOf(senderJid)), inMainDeck: true, mainDeckSlot: slot });
  if (!uc) return reply(`❌  *EMPTY SLOT*\n\n🔢 ⟢ _No card in deck slot #${slot}_`);
  if (uc.isLocked) return reply(`🔒  *CARD LOCKED*\n\n📍 ⟢ _Unlock it first_`);
  // 💡 FIX 2026-08-31 (double-commit): a card already listed for sale or in an
  // auction could be listed AGAIN - two buyers, one card, feeding the
  // double-sell race. Block listing a committed card.
  if (uc.forSale) return reply(`🛒  *ALREADY LISTED*\n\n📍 ⟢ _This card is up for sale — unlist it first_`);
  if (uc.inAuction) return reply(`🔨  *CARD IN AUCTION*\n\n📍 ⟢ _Wait for the auction to end_`);

  try {
    uc.forSale = true;
    uc.salePrice = price;
    await uc.save();
    await CardMarket.create({
        userCardId: uc._id,
        cardId: uc.cardId,
        sellerId: senderJid,
        type: 'sale',
        price: price,
        status: 'active'
    });
    const card = CARD_INDEX()[uc.cardId];
    return reply(`🛒  *LISTED FOR SALE!*\n\n🃏 ⟢ *Card:* _${card.cardName}_\n💰 ⟢ *Price:* ${ZENI()}${price.toLocaleString()}\n\n👁️ ⟢ _Waiting for a buyer_`);
  } catch (err) { return reply(`❌  *LISTING FAILED*\n\n📍 ⟢ _Could not list the card — try again_`); }
}

async function cmdLock(senderJid, reply, args = []) {
  const p = P();
  const input = args[0];
  if (!input) return sendUsage(reply, `${p} lock`, `${p} lock <deck_slot or card_id>`, `${p} lock 1`);

  let uc;
  const slot = parseInt(input);
  if (!isNaN(slot)) {
    uc = await UserCard.findOne({ ...(await ownerOf(senderJid)), inMainDeck: true, mainDeckSlot: slot });
  } else {
    uc = await UserCard.findOne({ ...(await ownerOf(senderJid)), cardId: input });
  }

  if (!uc) return reply(`❌  *CARD NOT FOUND*\n\n📍 ⟢ _Not found in your collection_`);

  uc.isLocked = !uc.isLocked;
  await uc.save();

  const card = CARD_INDEX()[uc.cardId];
  return reply(`${uc.isLocked ? '🔒' : '🔓'}  *CARD ${uc.isLocked ? 'LOCKED' : 'UNLOCKED'}*\n\n🃏 ⟢ *Card:* _${card.cardName}_\n${uc.isLocked ? '🛡️ ⟢ _Protected from trades, gifts & sales_' : '⚡ ⟢ _Free to trade, gift & sell_'}`);
}

async function cmdMerge(senderJid, reply, args = []) {
  const p = P();
  const query = args.join('').trim();
  if (!query) return sendUsage(reply, `${p} merge`, `${p} merge <card_id>`, `${p} merge 4-00001`);

  // 💡 FIX 2026-10-08 (vanishing cards): the filter missed inCustomDeck and
  // inAuction, so "merging duplicates" silently DELETED custom-deck copies
  // and cards committed to an auction. Both are now protected.
  const owned = await UserCard.find({ ...(await ownerOf(senderJid)), cardId: query, inMainDeck: false, inCustomDeck: false, forSale: false, inAuction: false, isLocked: false });
  const card = CARD_INDEX()[query];

  // ── ★ T4 star ladder ──
  if (starsOn() && card && String(card.tier) === STAR_TIER) {
    // The card being upgraded may sit in a deck or be locked (your best copy usually is); only the consumed copy must be a free, plain one.
    const pool = await UserCard.find({ ...(await ownerOf(senderJid)), cardId: query, forSale: false, inAuction: false });
    if (pool.length < 2) return reply(`🧬  *NOT ENOUGH COPIES*\n\n🔢 ⟢ _You need at least 2 copies of_ _${query}_ _(not listed for sale or in an auction)_`);
    const sorted = [...pool].sort((x, y) => (y.stars || 0) - (x.stars || 0) || (x.copyNumber || 0) - (y.copyNumber || 0));
    const target = sorted[0];
    const free = new Set(owned.map((c) => String(c._id)));
    const fodder = sorted.slice(1).find((c) => !(c.stars > 0) && free.has(String(c._id)));
    if (!fodder) return reply(`⭐  *NEED A PLAIN COPY*\n\n🃏 ⟢ _${card.cardName}_\n📍 ⟢ _You need a spare plain copy that isn't in a deck or locked — a star is only built by merging in a plain copy, so nothing was merged_`);
    try {
      const own = await ownerOf(senderJid);
      const gone = await UserCard.findOneAndDelete({ _id: fodder._id, ...own });
      if (!gone) return reply(`🧬  *ALREADY MERGED*\n\n🔢 ⟢ _That copy is gone — nothing was changed_`);
      await cardAudit('merge_fodder', gone, { actor: senderJid });
      const cur = target.stars || 0;
      if (cur < STAR_MAX) {
        const upd = await UserCard.findOneAndUpdate({ _id: target._id, ...own, stars: cur }, { $inc: { stars: 1 } }, { new: true });
        if (!upd) { await UserCard.create({ userId: gone.userId, cardId: gone.cardId, copyNumber: gone.copyNumber }); return reply(`🧬  *MERGE RETRY*\n\n📍 ⟢ _Your cards changed mid-merge — nothing was lost, try again_`); }
        const left = Math.max(0, pool.length - 2);
        const next = upd.stars < STAR_MAX ? `${STAR_MAX - upd.stars} more merge${STAR_MAX - upd.stars === 1 ? '' : 's'} to ${STAR_MAX}★, then 1 more → *T5*` : `*one more merge → T5!*`;
        return reply(`⭐  *MERGE SUCCESSFUL!*\n\n🃏 ⟢ *Card:* _${card.cardName}_ (T4)\n✨ ⟢ *Stars:* ${starBar(upd.stars)}  _(${upd.stars}/${STAR_MAX})_\n🔢 ⟢ *Spare copies:* _${left}_\n\n🎯 ⟢ _${next}_`);
      }
      // promotion merge: 4★ T4 + 1 plain copy -> a T5
      const promo = pickPromotionCard(card);
      if (!promo) { await UserCard.create({ userId: gone.userId, cardId: gone.cardId, copyNumber: gone.copyNumber }); return reply(`❌  *PROMOTION UNAVAILABLE*\n\n📍 ⟢ _No T5 card is available right now — nothing was merged_`); }
      const del = await UserCard.findOneAndDelete({ _id: target._id, ...own, stars: cur });
      if (!del) { await UserCard.create({ userId: gone.userId, cardId: gone.cardId, copyNumber: gone.copyNumber }); return reply(`🧬  *MERGE RETRY*\n\n📍 ⟢ _Your cards changed mid-merge — nothing was lost, try again_`); }
      await cardAudit('merge_ascension', del, { actor: senderJid });
      let n; try { n = await grantCardCopy(del.userId, promo.card); } catch (e) { await UserCard.create({ userId: del.userId, cardId: del.cardId, copyNumber: del.copyNumber, stars: cur }); await UserCard.create({ userId: gone.userId, cardId: gone.cardId, copyNumber: gone.copyNumber }); throw e; }
      const how = promo.scope === 'character' ? `the T5 of the same character` : promo.scope === 'anime' ? `a T5 from *${promo.card.animeName}* (this character has no T5)` : `a random T5 (this anime has none)`;
      return reply(`🌟  *ASCENSION!*  🌟\n\n🃏 ⟢ _${card.cardName}_ ★★★★ *T4* → *T5*\n🏷️ ⟢ *You received:* _${promo.card.cardName}_\n📺 ⟢ _${promo.card.animeName}_\n📋 ⟢ _Copy #${n}_  •  ${how}\n\n🆔 ⟢ _${promo.card.id}_`);
    } catch (err) { console.error('[CardSystem] star merge failed:', err); return reply(`❌  *MERGE FAILED*\n\n📍 ⟢ _Could not merge the cards — try again_`); }
  }

  if (owned.length < 2) return reply(`🧬  *NOT ENOUGH COPIES*\n\n🔢 ⟢ _You need at least 2 unlocked copies of_ _${query}_`);
  try {
    const toDelete = owned[0];
    // 💡 AUDIT FIX 2026-11-01: delete-then-pay guard — a concurrent merge
    // (double-tap / cross-tenant) previously deleted nothing (second
    // findByIdAndDelete no-ops) while BOTH calls paid 500 Zeni.
    const deleted = await UserCard.findOneAndDelete({ _id: toDelete._id, ...(await ownerOf(senderJid)) });
    if (!deleted) return reply(`🧬  *ALREADY MERGED*\n\n🔢 ⟢ _That copy is gone — nothing was charged_`);
    await cardAudit('merge_zeni', deleted, { actor: senderJid });
    const reward = 500;
    economy.addMoney(senderJid, reward);
    return reply(`🧬  *MERGE SUCCESSFUL!*\n\n🃏 ⟢ *Card:* _${card?.cardName || query}_\n🔢 ⟢ *Merged:* _2 copies → 1_\n\n💰 ⟢ *Reward:* ${ZENI()}${reward.toLocaleString()} Zeni`);
  } catch (err) { return reply(`❌  *MERGE FAILED*\n\n📍 ⟢ _Could not merge the cards — try again_`); }
}

async function cmdMergeAll(senderJid, reply) {
  try {
    // 💡 FIX 2026-10-08 (vanishing cards): same missing guards as .merge -
    // mass-merge used to eat custom-deck copies and auction-committed cards.
    const owned = await UserCard.find({ ...(await ownerOf(senderJid)), inMainDeck: false, inCustomDeck: false, forSale: false, inAuction: false, isLocked: false });
    const groups = {};
    let keptT4 = 0;
    owned.forEach(uc => {
      // ★ T4 copies are never mass-merged for Zeni: they are star-ladder material (use .merge <card_id>); starred copies are never touched.
      if (starsOn() && ((uc.stars || 0) > 0 || String(CARD_INDEX()[uc.cardId]?.tier) === STAR_TIER)) { keptT4++; return; }
      if (!groups[uc.cardId]) groups[uc.cardId] = [];
      groups[uc.cardId].push(uc);
    });

    let totalMerged = 0;
    let totalReward = 0;

    for (const cardId in groups) {
      const list = groups[cardId];
      if (list.length >= 2) {
        const toDeleteCount = list.length - 1;
        for (let i = 0; i < toDeleteCount; i++) {
          // 💡 AUDIT FIX 2026-11-01: pay only for copies the delete actually removed
          const __del = await UserCard.findOneAndDelete({ _id: list[i]._id });
          if (!__del) continue;
          await cardAudit('mergeall_zeni', __del, { actor: senderJid });
          totalMerged++;
          totalReward += 500;
        }
      }
    }

    const __t4Note = keptT4 ? `\n\n⭐ ⟢ _T4 copies were kept — merge them one card at a time with_ _${P()} merge <card_id>_ _to build ★ and ascend to T5_` : '';
    if (totalMerged === 0) return reply(`✨  *NOTHING TO MERGE*\n\n📭 ⟢ _No duplicates found in your collection_${__t4Note}`);

    economy.addMoney(senderJid, totalReward);
    return reply(`🧬  *MASS MERGE COMPLETE!*\n\n🔢 ⟢ *Merged:* _${totalMerged} duplicate cards_\n\n💰 ⟢ *Total Reward:* ${ZENI()}${totalReward.toLocaleString()} Zeni${__t4Note}`);
  } catch (err) { return reply(`❌  *MASS MERGE FAILED*\n\n📍 ⟢ _Something broke mid-merge — check your collection_`); }
}

async function cmdListDecks(senderJid, reply) {
  const p = P();
  const decks = await CardDeck.find({ ...(await ownerOf(senderJid)) });
  if (decks.length === 0) return reply(`📭  *NO CUSTOM DECKS*\n\n💡 ⟢ _Create one with_ _.create deck <name>_`);

  // 💡 UPGRADE 2026-10-29: totals line + next-step hints (was a bare name/count list).
  const totalCards = decks.reduce((n, d) => n + d.cards.length, 0);
  let msg = `📂 *YOUR CUSTOM DECKS*\n`;
  msg += `🃏 ⟢ *${decks.length}* deck${decks.length === 1 ? '' : 's'} · *${totalCards}* card${totalCards === 1 ? '' : 's'} stored\n\n`;
  decks.forEach((d, i) => {
    msg += `*${i + 1}.* ${d.name} — ${d.cards.length} card${d.cards.length === 1 ? '' : 's'}\n`;
  });
  msg += `\n💡 ⟢ _Open:_ \`${p} cdeck <name>\` · _Fill:_ \`${p} cdeck <name> add <coll#>\``;
  return reply(msg);
}

async function cmdCreateDeck(senderJid, reply, args = [], isMod = false, m = {}) {
  const p = P();
  let name = args.join(' ').trim();
  let targetJid = senderJid;

  // Mod can create a deck for someone else by tagging them
  const mentioned = getTaggedJid(m); // 💡 FIX 2026-10-08: reply/quote works too
  if (isMod && mentioned) {
      targetJid = resolveMentionJid(mentioned); // 💡 FIX 2026-10-08: LID-resolve
      name = args.filter(a => !a.includes('@')).join(' ').trim();
  }

  if (!name) return sendUsage(reply, `${p} create deck`, `${p} create deck <name> [@user]`, `${p} create deck Waifus`);

  try {
    await CardDeck.create({ userId: targetJid, name: name, cards: [] });
    return reply(`✅  *DECK CREATED!*\n\n🃏 ⟢ *Name:* _"${name}"_${targetJid !== senderJid ? `\n👤 ⟢ *For:* _@${economy.getDisplayName(targetJid)}_` : ''}`, { mentions: [targetJid] });
  } catch (err) {
    if (err.code === 11000) return reply(`❌  *NAME TAKEN*\n\n🃏 ⟢ *Deck:* _"${name}"_\n📍 ⟢ _Already exists for this user_`);
    return reply(`❌  *CREATE FAILED*\n\n📍 ⟢ _Could not create the deck — try again_`);
  }
}

// 💡 UPGRADE 2026-10-29: after any structural edit to a custom deck's card
// array (add/remove/t2cdeck/t2ccoll), re-stamp customDeckSlot on every
// remaining card so stored slots always equal array position + 1. Previously
// removals left gaps (slot 3 gone but 4/5 kept old numbers) and .coll card
// detail lines showed phantom slot numbers.
async function renumberCustomDeckSlots(deck) {
  try {
    for (let i = 0; i < deck.cards.length; i++) {
      const uc = await UserCard.findById(deck.cards[i]).catch(() => null);
      if (uc && uc.customDeckSlot !== i + 1) {
        uc.customDeckSlot = i + 1;
        await uc.save().catch(() => {});
      }
    }
  } catch (e) { console.error('[cardSystem] renumberCustomDeckSlots failed:', e.message); }
}

async function cmdCDeck(senderJid, reply, chatId, args = []) {
  const p = P();
  const inst = getInst();

  // 💡 UPGRADE 2026-10-29 (owner: "custom deck seems somewhat outdated — fix
  // it, update the commands, usage, sub commands and functionality, place it
  // in the menu"): cdeck now matches the main-deck experience — hybrid
  // animated grid renders (same --anim/--static flags + per-user render
  // preference as .deck/.coll), a new `add` subcommand for collection→deck
  // straight from the deck view, slot renumbering after every edit so stored
  // slot numbers never go stale, and a menu category of its own.
  let useHybridAnim;
  const animFlagIdx = args.findIndex(a => a === '--anim' || a === '-a' || a === '--animated');
  const staticFlagIdx = args.findIndex(a => a === '--static' || a === '-s');
  if (animFlagIdx !== -1) {
    useHybridAnim = true;
    args.splice(animFlagIdx, 1);
    console.log(`🃏 [cmdCDeck] --anim flag (one-shot override) → hybrid`);
  } else if (staticFlagIdx !== -1) {
    useHybridAnim = false;
    args.splice(staticFlagIdx, 1);
    console.log(`🃏 [cmdCDeck] --static flag (one-shot override) → static`);
  } else {
    const mode = await getUserRenderMode(senderJid);
    useHybridAnim = (mode === 'hybrid');
  }

  if (!args[0]) return sendUsage(
    reply,
    `${p} cdeck`,
    `${p} cdeck <name> [slot] — open a deck (or one card in it)\n• Add cards: ${p} cdeck <name> add <coll#>,<coll#>,... (e.g. add 424,18,12)\n• Remove cards: ${p} cdeck <name> remove <slot>,<slot>,...\n• Render: ${p} cdeck <name> --anim / --static\n• Manage: ${p} create deck · ${p} list decks · ${p} rename deck · ${p} delete deck`,
    `${p} cdeck Waifus\n${p} cdeck Waifus add 424,18,12\n${p} cdeck Waifus remove 2,5`
  );

  // Check for 'remove' subcommand
  // .j cdeck <name> remove <slot> [slot...] — comma or space lists, e.g. remove 1,2,3
  const removeIndex = args.findIndex(a => a.toLowerCase() === 'remove');
  if (removeIndex !== -1 && args.length > removeIndex + 1) {
    const deckName = args.slice(0, removeIndex).join(' ').trim();
    const rmSlots = [...new Set(
      args.slice(removeIndex + 1).flatMap(a => String(a).split(',')).map(s => parseInt(String(s).trim())).filter(n => n > 0)
    )];
    
    if (!deckName || !rmSlots.length) return reply(`❌ Usage: \`${p} cdeck <name> remove <slot> [slot...]\``);
    
    const deck = await CardDeck.findOne({ ...(await ownerOf(senderJid)), name: { $regex: new RegExp(`^${escapeRegex(deckName)}$`, 'i') } });
    if (!deck) return reply(`❌  *DECK NOT FOUND*\n\n🃏 ⟢ *Deck:* _"${deckName}"_`);
    
    // 💡 MULTI 2026-10-29: remove many at once — splice from the HIGHEST slot
    // down so earlier removals never shift the slots still being processed.
    const results = [];
    for (const slot of [...rmSlots].sort((a, b) => b - a)) {
      const ucId = deck.cards[slot - 1];
      if (!ucId) { results.push(`❌ Slot #${slot} — empty`); continue; }
      const uc = await UserCard.findById(ucId);
      if (uc) {
        uc.inCustomDeck = false;
        uc.customDeckName = null;
        uc.customDeckSlot = null;
        await uc.save();
      }
      deck.cards.splice(slot - 1, 1);
      results.push(`✅ Slot #${slot} — returned to collection`);
    }
    await deck.save();
    await renumberCustomDeckSlots(deck); // keep stored slots aligned after removals
    
    const okCount = results.filter(r => r.startsWith('✅')).length;
    const header = rmSlots.length === 1 ? `✅  *CARD REMOVED!*` : `✅  *${okCount} CARDS REMOVED!*`;
    return reply(`${header}\n\n🃏 ⟢ *Deck:* _"${deck.name}"_\n\n${results.join('\n')}\n\n📦 ⟢ _Cards returned to your collection_`);
  }

  // 💡 NEW SUBCOMMAND (UPGRADE 2026-10-29): .j cdeck <name> add <coll#> [coll#...]
  // Adds card(s) straight from your collection into this deck. Numbering is
  // the .coll numbering (getNumberedCollection) — see ALIGNMENT note below.
  // Parity with `remove`; the old flow forced users over to `t2cdeck` and
  // that was never advertised in the usage text.
  const addIndex = args.findIndex(a => a.toLowerCase() === 'add');
  if (addIndex !== -1 && args.length > addIndex + 1) {
    const deckName = args.slice(0, addIndex).join(' ').trim();
    // 💡 FIX 2026-10-29 (owner: ".j cdeck dragon ball add 424,18,12"): split
    // EVERY arg on commas — the old parseInt swallowed "424,18,12" as just
    // 424 and silently dropped the rest. Comma, space and mixed lists all
    // multi-add now.
    const collIdxs = [...new Set(
      args.slice(addIndex + 1).flatMap(a => String(a).split(',')).map(s => parseInt(String(s).trim())).filter(n => n > 0)
    )];
    if (!deckName || !collIdxs.length) return reply(`❌ Usage: \`${p} cdeck <name> add <coll#> [coll#...]\``);

    const deck = await CardDeck.findOne({ ...(await ownerOf(senderJid)), name: { $regex: new RegExp(`^${escapeRegex(deckName)}$`, 'i') } });
    if (!deck) return reply(`❌  *DECK NOT FOUND*\n\n🃏 ⟢ *Deck:* _"${deckName}"_`);

    // 💡 ALIGNMENT 2026-10-29: pool + numbering now EXACTLY match the .coll
    // list (getNumberedCollection — same filter, same sort, orphans hidden)
    // so the Coll #n printed under collage tiles is the same number `add`
    // consumes. Auctioned cards stay included (they show in .coll too);
    // settleAuction already pulls sold cards back out of custom decks.
    const owned = await getNumberedCollection(senderJid);
    const results = [];
    for (const idx of collIdxs) {
      const uc = owned[idx - 1];
      if (!uc) { results.push(`❌ #${idx} - not found in collection`); continue; }
      uc.inCustomDeck = true;
      uc.customDeckName = deck.name;
      uc.customDeckSlot = deck.cards.length + 1;
      await uc.save();
      deck.cards.push(uc._id);
      const card = CARD_INDEX()[uc.cardId];
      results.push(`✅ *${card?.cardName ?? uc.cardId}* → Slot #${uc.customDeckSlot}`);
    }
    await deck.save();
    await renumberCustomDeckSlots(deck); // keep stored slots aligned after edits

    const okCount = results.filter(r => r.startsWith('✅')).length;
    const header = collIdxs.length === 1 ? `✅  *CARD ADDED!*\n\n🃏 ⟢ *Deck:* _"${deck.name}"_` : `✅  *${okCount} CARDS ADDED!*\n\n🃏 ⟢ *Deck:* _"${deck.name}"_`;
    return reply(`${header}\n\n${results.join('\n')}\n\n💡 ⟢ _Open it:_ \`${p} cdeck ${deck.name}\``);
  }

  // Try to parse slot if last arg is a number
  let slot = null;
  let name = args.join(' ').trim();

  if (args.length > 1) {
    const last = parseInt(args[args.length - 1]);
    if (!isNaN(last)) {
      slot = last;
      name = args.slice(0, -1).join(' ').trim();
    }
  }

  // 💡 FIX (BUG 1: "custom decks don't summon/show anymore, even if u type
  // it properly"). The old code used `new RegExp(`^${name}$`, 'i')` which
  // breaks if the deck name contains regex special characters (parentheses,
  // brackets, asterisks, plus signs, etc.). For example, a deck named
  // "Best (Girls)" would throw a SyntaxError or fail to match. Now we:
  //   1. Escape regex special chars in the name
  //   2. Try exact (case-insensitive) match first
  //   3. Fall back to substring match if no exact match
  // This mirrors the more lenient matching in cmdT2CDeck.
  let deck = await CardDeck.findOne({ ...(await ownerOf(senderJid)), name: { $regex: new RegExp(`^${escapeRegex(name)}$`, 'i') } });
  if (!deck) {
    // Fallback: substring match
    const allDecks = await CardDeck.find({ ...(await ownerOf(senderJid)) });
    deck = allDecks.find(d => d.name.toLowerCase() === name.toLowerCase())
       || allDecks.find(d => d.name.toLowerCase().includes(name.toLowerCase()));
  }
  if (!deck) return reply(`❌  *DECK NOT FOUND*\n\n🃏 ⟢ *Deck:* _"${name}"_`);

  if (slot !== null) {
    const ucId = deck.cards[slot - 1];
    if (!ucId) return reply(`❌  *EMPTY SLOT*\n\n🃏 ⟢ *Deck:* _"${name}"_\n🔢 ⟢ *Slot:* _#${slot}_`);
    
    const uc = await UserCard.findById(ucId);
    if (uc) {
      const card = CARD_INDEX()[uc.cardId];
      const stat = await CardStat.findOne({ cardId: uc.cardId });
      const ownerName = await getUserName(uc.userId);
      const caption = buildCardDetailCaption(card, uc, stat, `Deck: ${deck.name}`, slot, ownerName);
      try {
        if (isAnimatedCard(card)) {
          const gifBuffer = await getMirrorAnimatedBuf(card);
          if (gifBuffer) {
            return await sendCardMedia(getInst().sock_ref, chatId, gifBuffer, caption);
          }
        }
        const res = await getCardMedia(card, { responseType: 'arraybuffer' });
        return await sendCardMedia(getInst().sock_ref, chatId, Buffer.from(res.data), caption);   // grid-style card canvas
      } catch (e) { return reply(caption); }
    }
  }

  if (deck.cards.length === 0) return reply(`📭  *DECK EMPTY*\n\n🃏 ⟢ *Deck:* _"${name}"_\n📍 ⟢ _No cards in this deck yet_`);

  let msg = `📂 *CUSTOM DECK | ${deck.name.toUpperCase()}*\n`;
  msg += `🃏 ⟢ *${deck.cards.length}* card${deck.cards.length === 1 ? '' : 's'}\n\n`;
  const ownedCards = [];
  for (let i = 0; i < deck.cards.length; i++) {
    const uc = await UserCard.findById(deck.cards[i]);
    if (uc) {
      const card = CARD_INDEX()[uc.cardId];
      // 💡 UPGRADE 2026-10-29: rows now use the house field emojis (matching
      // main .deck rows) with series + tier label — was bare "Name (tier)".
      const tierLabel = String(TIER_LABEL[String(card?.tier)] || `TIER ${card?.tier ?? '?'}`).replace(/\s+/g, ' ').trim();
      msg += `*${i + 1}.* 🏷️⟢ _${card?.cardName || 'Unknown'}_\n     📺 ⟢ _${card?.animeName || 'Unknown'}_ · 🏆 ⟢ _${tierLabel}_\n`;
      ownedCards.push(uc);
    }
  }
  msg += `\n💡 ⟢ _Detail:_ \`${p} cdeck ${deck.name} <slot>\` · _Insert:_ \`add <coll#>\` · _Free:_ \`remove <slot>\``;

  // 💡 UPGRADE 2026-10-29: hybrid animated grid (was static-only generateCardGrid
  // with a mode-blind cache). Same engine as .deck/.coll — MP4 when the deck
  // holds animated cards, styled PNG otherwise; per-user render preference and
  // one-shot --anim/--static flags honored; both modes cached separately.
  const topCards = getTopCards(ownedCards);
  const imageUrls = await getTopTiles(topCards);
  if (imageUrls.length > 0) {
    const currentHash = getDeckHash(topCards);
    const cacheKey = `${senderJid}_${deck.name}`;
    const cached = gifCache.decks.get(cacheKey);
    const modeKey = useHybridAnim ? 'hybrid' : 'static';

    let gifBuffer;
    let hybridContentType = null;
    if (cached && cached.hash === currentHash && cached.mode === modeKey && (Date.now() - (cached.ts || 0)) < GIF_CACHE_TTL_MS) {
      gifBuffer = cached.buffer;
      hybridContentType = cached.contentType || null;
    } else if (useHybridAnim) {
      const hybridResult = await goService.generateHybridGrid(imageUrls, `DECK: ${deck.name.toUpperCase()}`);
      if (hybridResult) {
        gifBuffer = hybridResult.buffer;
        hybridContentType = hybridResult.contentType;
        const animFlagCount = imageUrls.filter(u => u && u.animated).length;
        if (animFlagCount > 0 && hybridContentType && !hybridContentType.includes('video')) {
          console.log(`⚠️ [cmdCDeck] hybrid PNG fallback despite ${animFlagCount} animated card(s) - check go service [HybridGrid] logs`);
        }
        gifCache.decks.set(cacheKey, { hash: currentHash, buffer: gifBuffer, mode: modeKey, contentType: hybridContentType, ts: Date.now() });
      }
    } else {
      gifBuffer = await goService.generateCardGrid(imageUrls, `DECK: ${deck.name.toUpperCase()}`);
      if (gifBuffer) gifCache.decks.set(cacheKey, { hash: currentHash, buffer: gifBuffer, mode: modeKey, ts: Date.now() });
    }

    if (gifBuffer) {
      const isVideo = useHybridAnim && hybridContentType && hybridContentType.includes('video');
      if (isVideo) {
        return await inst.sock_ref.sendMessage(chatId, { video: await animatedMedia.frameMp4(gifBuffer), gifPlayback: true, caption: msg });
      }
      return await inst.sock_ref.sendMessage(chatId, { image: await cardStaticPrepare(gifBuffer, chatId), caption: msg });
    }
  }

  return reply(msg);
}

async function cmdRenameDeck(senderJid, reply, args = []) {
  const p = P();
  const raw = args.join(' ');
  const [oldName, newName] = raw.split('|').map(s => s.trim());
  if (!oldName || !newName) return sendUsage(reply, `${p} rename deck`, `${p} rename deck <old> | <new>`, `${p} rename deck Waifus | Best Waifus`);

  try {
    const deck = await CardDeck.findOne({ ...(await ownerOf(senderJid)), name: { $regex: new RegExp(`^${escapeRegex(oldName)}$`, 'i') } });
    if (!deck) return reply(`❌  *DECK NOT FOUND*\n\n🃏 ⟢ *Deck:* _"${oldName}"_`);

    deck.name = newName;
    await deck.save();
    return reply(`✅  *DECK RENAMED!*\n\n🃏 ⟢ *Was:* _"${oldName}"_\n🃏 ⟢ *Now:* _"${newName}"_`);
  } catch (err) {
    if (err.code === 11000) return reply(`❌  *NAME TAKEN*\n\n🃏 ⟢ *Deck:* _"${newName}"_\n📍 ⟢ _A deck with this name already exists_`);
    return reply(`❌  *RENAME FAILED*\n\n📍 ⟢ _Could not rename the deck — try again_`);
  }
}

async function cmdDeleteDeck(senderJid, reply, args = [], isMod = false, m = {}) {
  const p = P();
  let name = args.join(' ').trim();
  let targetJid = senderJid;

  // Mod can delete someone else's deck by tagging them
  const mentioned = getTaggedJid(m); // 💡 FIX 2026-10-08: reply/quote works too
  if (isMod && mentioned) {
      targetJid = resolveMentionJid(mentioned); // 💡 FIX 2026-10-08: LID-resolve
      name = args.filter(a => !a.includes('@')).join(' ').trim();
  }

  if (!name) return sendUsage(reply, `${p} delete deck`, `${p} delete deck <name> [@user]`, `${p} delete deck MyDeck`);

  const deck = await CardDeck.findOne({ userId: targetJid, name: { $regex: new RegExp(`^${escapeRegex(name)}$`, 'i') } });
  if (!deck) return reply(`❌  *DECK NOT FOUND*\n\n🃏 ⟢ *Deck:* _"${name}"_${targetJid !== senderJid ? `\n👤 ⟢ *Owner:* _@${economy.getDisplayName(targetJid)}_` : ''}`, { mentions: [targetJid] });

  try {
    await UserCard.updateMany({ _id: { $in: deck.cards } }, { inCustomDeck: false, customDeckName: null, customDeckSlot: null });
    await CardDeck.findByIdAndDelete(deck._id);
    return reply(`🗑️  *DECK DELETED!*\n\n🃏 ⟢ *Deck:* _"${name}"_${targetJid !== senderJid ? `\n👤 ⟢ *Owner:* _@${economy.getDisplayName(targetJid)}_` : ''}\n\n📦 ⟢ _Cards returned to collection_`, { mentions: [targetJid] });
  } catch (err) { return reply(`❌  *DELETE FAILED*\n\n📍 ⟢ _Could not delete the deck — try again_`); }
}

function parseDuration(str) {
  if (!str) return null;
  const match = str.match(/^(\d+)([mhd])$/i);
  if (!match) {
    const hours = parseInt(str);
    return isNaN(hours) ? null : hours * 60 * 60 * 1000;
  }
  const val = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  switch (unit) {
    case 'm': return val * 60 * 1000;
    case 'h': return val * 60 * 60 * 1000;
    case 'd': return val * 24 * 60 * 60 * 1000;
    default: return null;
  }
}

async function cmdAuction(senderJid, reply, args = []) {
  const p = P();
  const slot = parseInt(args[0]);
  const minBid = parseInt(args[1]);
  const durationStr = args[2];
  const ms = parseDuration(durationStr);

  if (isNaN(slot) || isNaN(minBid) || !ms || ms < 60000 || ms > 7 * 24 * 60 * 60 * 1000) {
    return sendUsage(reply, `${p} auction`, `${p} auction <deck_slot> <min_bid> <duration>`, `${p} auction 1 1000 1d\n💡 Duration units: m (min), h (hour), d (day)`);
  }

  const uc = await UserCard.findOne({ ...(await ownerOf(senderJid)), inMainDeck: true, mainDeckSlot: slot });
  if (!uc) return reply(`❌  *EMPTY SLOT*\n\n🔢 ⟢ _No card in deck slot #${slot}_`);
  if (uc.isLocked) return reply(`🔒  *CARD LOCKED*\n\n📍 ⟢ _Unlock it first_`);
  // 💡 FIX 2026-08-31 (double-commit): block auctioning a card that's already
  // listed for sale or in another auction - same class of bug as sc.
  if (uc.forSale) return reply(`🛒  *ALREADY LISTED*\n\n📍 ⟢ _Unlist it before auctioning_`);
  if (uc.inAuction) return reply(`🔨  *ALREADY IN AUCTION*\n\n📍 ⟢ _This card is on the block right now!_`);

  try {
    uc.inAuction = true;
    await uc.save();
    const endsAt = new Date(Date.now() + ms);
    await CardMarket.create({
      userCardId: uc._id,
      cardId: uc.cardId,
      sellerId: senderJid,
      type: 'auction',
      price: minBid,
      currentBid: minBid,
      status: 'active',
      auctionEndsAt: endsAt
    });
    const card = CARD_INDEX()[uc.cardId];
    return reply(`🔨  *AUCTION STARTED!*\n\n🃏 ⟢ *Card:* _${card?.cardName || uc.cardId}_\n💰 ⟢ *Min Bid:* ${ZENI()}${minBid.toLocaleString()}\n⏳ ⟢ *Ends at:* _${endsAt.toLocaleString()}_\n\n🎙️ ⟢ _Place your bids!_`);
  } catch (err) { return reply(`❌  *AUCTION FAILED*\n\n📍 ⟢ _Could not start the auction — try again_`); }
}

async function cmdBid(senderJid, reply, args = []) {
  const p = P();
  const active = await CardMarket.find({ status: 'active', type: 'auction' }).sort({ auctionEndsAt: 1 });
  if (active.length === 0) return reply(`📭  *NO ACTIVE AUCTIONS*\n\n🔨 ⟢ _Nothing on the block right now_`);

  if (args.length < 2) {
    let msg = `🔨 *LIVE CARD AUCTIONS*\n\n`;
    active.forEach((a, i) => {
      const card = CARD_INDEX()[a.cardId];
      msg += `*${i + 1}.* ${card?.cardName} (${card?.tier})\n`;
      msg += `   💰 Current: ${ZENI()}${a.currentBid.toLocaleString()}\n`;
      msg += `   👤 High Bidder: ${a.highBidderId ? '@'+a.highBidderId.split('@')[0] : 'None'}\n`;
      msg += `   ⏳ Ends: ${a.auctionEndsAt.toLocaleString()}\n\n`;
    });
    msg += `💡 Use \`${p} bid <number> <amount>\` to place a bid.`;
    return reply(msg, { mentions: active.map(a => a.highBidderId).filter(Boolean) });
  }

  const index = parseInt(args[0]);
  const amount = parseInt(args[1]);
  if (isNaN(index) || isNaN(amount)) return sendUsage(reply, `${p} bid`, `${p} bid <number> <amount>`, `${p} bid 1 5000`);

  const auction = active[index - 1];
  if (!auction) return reply(`❌  *AUCTION NOT FOUND*\n\n🔢 ⟢ *Pick:* _#${index}_`);
  if (auction.sellerId === senderJid) return reply(`❌  *NOT ALLOWED*\n\n🔨 ⟢ _You cannot bid on your own auction_`);
  if (amount <= auction.currentBid) return reply(`❌  *BID TOO LOW*\n\n💰 ⟢ *Current Bid:* ${ZENI()}${auction.currentBid.toLocaleString()}\n📈 ⟢ _Go higher to take the lead_`);
  // 💡 FIX 2026-10-31: reject bids on expired auctions. The sweeper only runs
  // every 60s - the old code happily accepted bids after the hammer and did a
  // stale full-doc save that could resurrect a settled auction (status back to
  // 'active' with auctionEndsAt in the past => settled AGAIN = double payout).
  if (auction.auctionEndsAt && auction.auctionEndsAt.getTime() <= Date.now()) {
    return reply(`⏱️  *AUCTION ENDED*\n\n🔨 ⟢ _This auction already closed - settlement in progress_`);
  }

  const balance = economy.getBalance(senderJid);
  if (balance < amount) return reply(`❌  *INSUFFICIENT FUNDS*\n\n💰 ⟢ *Needed:* ${ZENI()}${amount.toLocaleString()}\n📉 ⟢ _Your wallet can't cover that bid_`);

  try {
    // 💡 FIX 2026-10-31: targeted update instead of a stale full-doc save -
    // the update only lands if the auction is STILL active (a concurrent
    // settlement flips it to sold/expired, and this bid then fails instead of
    // resurrecting it).
    const bidDoc = await CardMarket.findOneAndUpdate(
      { _id: auction._id, status: 'active', type: 'auction', auctionEndsAt: { $gt: new Date() } },
      { $set: { currentBid: amount, highBidderId: senderJid }, $push: { bids: { bidderId: senderJid, amount, placedAt: new Date() } } },
      { new: true },
    );
    if (!bidDoc) return reply(`⏱️  *AUCTION ENDED*\n\n🔨 ⟢ _This auction already closed - settlement in progress_`);
    return reply(`✅  *BID PLACED!*\n\n🃏 ⟢ *Card:* _${CARD_INDEX()[auction.cardId]?.cardName}_\n💰 ⟢ *Your Bid:* ${ZENI()}${amount.toLocaleString()}\n\n👑 ⟢ _You are now the high bidder_`);
  } catch (err) { return reply(`❌  *BID FAILED*\n\n📍 ⟢ _Could not place the bid — try again_`); }
}

// 💡 FIX 2026-08-31: shared auction settlement - moves money AND card, with
// checked return values. Used by BOTH the automatic sweeper (finalizeAuctions)
// and the manual `.g endauction` (which previously marked auctions 'sold' and
// announced a winner WITHOUT transferring card or Zeni - a fake sale).
// Outcomes: 'ok' | 'payment_failed' (bidder can't pay) | 'seller_credit_failed'
async function settleAuction(a) {
  if (!a) return { outcome: 'error' };
  if (a.highBidderId) {
    // Transfer Zeni - 💡 P4 Item 6: 10% tax on auction sales
    // 💡 FIX 2026-08-31 (money minting): removeMoney() returns false when
    // the bidder's wallet can't cover the bid (bids place no escrow - a
    // bidder could spend their balance after winning). Previously the
    // seller was paid regardless → Zeni created from thin air. Now a
    // failed debit voids the sale (card returns to seller, no payout).
    const taxAmount = Math.floor(a.currentBid * 0.10);
    const sellerGets = a.currentBid - taxAmount;
    const bidderPaid = economy.removeMoney(a.highBidderId, a.currentBid);
    if (!bidderPaid) {
      console.warn(`[AuctionSettle] bidder ${a.highBidderId} could not pay ${a.currentBid} - voiding sale, card returns to seller ${a.sellerId}`);
      await UserCard.findByIdAndUpdate(a.userCardId, { inAuction: false });
      a.status = 'expired';
      a.completedAt = new Date();
      await a.save();
      return { outcome: 'payment_failed' };
    }
    // 💡 FIX 2026-08-31: if crediting the seller fails (unregistered /
    // market cap), refund the bidder instead of destroying the Zeni.
    const sellerCredited = economy.addMoney(a.sellerId, sellerGets, `Auction sale (after 10% tax)`);
    if (!sellerCredited) {
      economy.addMoney(a.highBidderId, a.currentBid, `Auction refund (seller credit failed)`);
      console.error(`[AuctionSettle] FAILED to credit seller ${a.sellerId} - bidder ${a.highBidderId} refunded`);
      await UserCard.findByIdAndUpdate(a.userCardId, { inAuction: false });
      a.status = 'expired';
      a.completedAt = new Date();
      await a.save();
      return { outcome: 'seller_credit_failed' };
    }

    // Transfer Card
    // 💡 FIX 2026-10-08 (vanishing cards): the old transfer left inCustomDeck
    // / forSale flags AND the card's _id inside the seller's custom-deck
    // array. Result: ghost entries in the seller's deck pointing at a card
    // they no longer own, and the buyer's card invisible inside stale deck
    // state. Free the card from the seller's decks + clear ALL committed
    // flags, exactly like buycard/gift do.
    const prevCard = await UserCard.findById(a.userCardId).select('userId inCustomDeck customDeckName').lean().catch(() => null);
    if (prevCard?.inCustomDeck && prevCard.customDeckName) {
      await CardDeck.updateMany({ userId: prevCard.userId, name: prevCard.customDeckName }, { $pull: { cards: a.userCardId } }).catch(() => {});
    }
    await UserCard.findByIdAndUpdate(a.userCardId, { userId: a.highBidderId, inAuction: false, inMainDeck: false, mainDeckSlot: null, inCustomDeck: false, customDeckName: null, customDeckSlot: null, forSale: false, salePrice: null, createdAt: new Date(), claimedAt: new Date() });
    a.status = 'sold';
  } else {
    // No bidders, return card
    await UserCard.findByIdAndUpdate(a.userCardId, { inAuction: false });
    a.status = 'expired';
  }
  a.completedAt = new Date();
  await a.save();
  return { outcome: 'ok' };
}

// Finalize auctions
async function finalizeAuctions(sock) {
  const expired = await CardMarket.find({ status: 'active', type: 'auction', auctionEndsAt: { $lte: new Date() } });
  if (!Array.isArray(expired)) return;

  for (const a of expired) {
    try {
      // 💡 FIX 2026-10-31: atomic claim before settling. The old loop settled
      // whatever it found 'active' - overlapping sweeper passes (slow Mongo,
      // backlog after downtime) both found the same doc and moved money TWICE
      // (bidder debited 2x, seller credited 2x). Claim first; only the winner
      // of the claim settles. cmdEndAuction/cmdBuyCard already use this pattern.
      const claimed = await CardMarket.findOneAndUpdate(
        { _id: a._id, status: 'active', type: 'auction' },
        { $set: { status: 'pending' } },
        { new: true },
      );
      if (!claimed) continue; // another pass (or the manual command) took it
      const outcome = await settleAuction(claimed);
      if (outcome.outcome === 'error') {
        // give the auction back so a future pass can retry the settlement
        await CardMarket.updateOne({ _id: claimed._id, status: 'pending' }, { $set: { status: 'active' } }).catch(() => {});
      }
    } catch (err) {
      console.error('Finalize auction failed:', err);
      await CardMarket.updateOne({ _id: a._id, status: 'pending' }, { $set: { status: 'active' } }).catch(() => {});
    }
  }
}

function tussleCtx(inst) {
  const cardOf = (id) => CARD_INDEX()[id];
  return {
    sock: inst.sock_ref,
    prefix: P(),
    enabled: () => spinOn(),
    groups: () => Array.from(inst.activeGroups || []).filter(Boolean),
    nameOf: (jid) => economy.getDisplayName(jid),
    matches: (jid, digs) => {
      const have = new Set();
      const add = (j) => { const d = String(j || '').split('@')[0].split(':')[0].replace(/\D/g, ''); if (d) have.add(d); };
      add(jid);
      try { const mm = require('../../../utils/lidResolver').getMapping(jid); add(mm.lid); add(mm.phone); } catch (e) { /* ignore */ }
      return digs.some((d) => have.has(d));
    },
    award: (jid, tier) => spinEvent.awardCard(jid, tier, (id) => CARD_INDEX()[id], (card) => grantCardCopy(jid, card)),
    caption: (res, nm) => spinEvent.caption({ card: res.card, copy: res.copy, legendary: res.tier === '5' }, nm, P()),
    chestClip: (card) => spinEvent.renderChest(card, CARD_INDEX()),
    announce: (o) => broadcastSpinWin(o),
  };
}

setInterval(() => {
    const inst = Array.from(instances.values())[0];
    if (inst?.sock_ref) tussle.tick(tussleCtx(inst)).catch((e) => console.error('[tussle] tick error:', e && e.message));
}, 60000);

// Start sweeper
setInterval(() => {
    const inst = Array.from(instances.values())[0]; // get first available sock for system task
    if (inst?.sock_ref) finalizeAuctions(inst.sock_ref);
}, 60000);

// ═══════════════════════════════════════════════════════════════════════════
//  SECTION 5 - ROUTER & INIT
// ═══════════════════════════════════════════════════════════════════════════

async function handleCommand({ lowerTxt, txt, senderJid, chatId, m, economy, isOwner, senderIsAdmin, isMod }) {
  const inst = getInst();
  // 💡 DIAG 2026-07-26: log why handleCommand returns false for .jk coll
  // The log showed cardSystem returning false for .jk coll when it should
  // return true. This logging will reveal which early-return fires.
  if (!inst.sock_ref) {
    console.warn(`🃏 [cardSystem] returning false: inst.sock_ref is null | botId=${botConfig.getBotId()} | inst has instances: ${instances.has(botConfig.getBotId())} | txt=${txt?.slice(0,40)}`);
    return false;
  }

  try {
    const lidResolver = require('../../../utils/lidResolver');
    senderJid = lidResolver.resolveJid(senderJid);
  } catch (e) {
    console.error("Error resolving senderJid in cardSystem:", e.message);
  }

  const reply = (text, options = {}) => inst.sock_ref.sendMessage(chatId, { text, ...options });
  const p = P();
  
  // STRICT PREFIX CHECK
  if (!lowerTxt.startsWith(p)) {
    return false;
  }

  const parts = txt.trim().split(/\s+/);
  const firstWord = parts[0].toLowerCase();
  const cmd = firstWord === p ? parts[1]?.toLowerCase() : firstWord.slice(p.length);
  const args = firstWord === p ? parts.slice(2) : parts.slice(1);

  if (!cmd) return false;

  // 💡 HIDDEN COMMAND-TOKEN MECHANIC (§3): every ELIGIBLE player command
  // ticks a per-user counter - 1 token per 15 commands, claim excluded,
  // mod/management commands excluded. Fire-and-forget: never blocks or
  // fails the command, and grants are announced with a mechanic-free
  // one-liner (§4 compliant - no rates, no probability, no hints).
  if (TOKEN_CMD_LAYER_ENABLED && !TOKEN_CMD_EXCLUDED.has(cmd)) {
    noteEligibleCommand(senderJid)
      .then((notify) => {
        if (notify && inst.sock_ref) {
          inst.sock_ref.sendMessage(chatId, { text: notify }).catch(() => {});
        }
      })
      .catch(() => {});
  }

  // 💡 DIAG: log what cmd we're about to handle
  console.log(`🃏 [cardSystem] dispatching cmd="${cmd}" | senderJid=${senderJid?.split('@')[0]} | chatId=${chatId?.split('@')[0]}`);

  // Mod check helper
  // 💡 POLISH 2026-07-17: now also checks isCardsMod() from the 3-tier mod
  // system. Cards Mods can use espawn, einfo, eshop, esummon, etc. but NOT
  // RPG admin commands. General Mods (isMod) and owner still have full access.
  // isCardsMod is imported lazily to avoid circular dependency at load time.
  let isCardsMod = false;
  try {
    const engine = require('../../../engine');
    isCardsMod = (typeof engine.isCardsMod === 'function') ? engine.isCardsMod(senderJid) : false;
  } catch (e) { /* engine not loaded yet - skip */ }
  const isCardMod = isOwner || inst.modJids.has(senderJid) || isMod || isCardsMod;

  switch (cmd) {
    case 'cardmod':
      // 💡 OWNER RULING 2026-09-22: the "immutable mod roles" policy is
      // OVERRULED. cardmod add/del restored (owner/global mod only) -
      // matching the engine's restored addmod/delmod/addrpgmod/delrpgmod/
      // addcardsmod/delcardsmod. Roster writes still saveRoles() + sync
      // the engine's cardsMods Set so both systems agree.
      // 💡 OWNER RULING 2026-10-22: mod management is OWNER-ONLY across
      // every system ("only owner can make someone any mod") - isMod no
      // longer passes this gate.
      if (!isOwner) return reply('❌ Only the bot owner can manage card moderators.'), true;
      const sub = args[0]?.toLowerCase();
      if (sub === 'add') {
        // 💡 FIX 2026-10-08: LID-resolve the mention so the roster key matches
        // the identity handleCommand checks against (resolved senderJid).
        const target = resolveMentionJid(getTaggedJid(m) || (args[1]?.includes('@') ? args[1] : null)); // 💡 FIX 2026-10-08: LID-resolve + reply/quote
        if (!target) return reply(`❌ Tag someone to add as card mod.`), true;
        inst.modJids.add(target);
        await saveRoles();
        // ALSO add to engine's cardsMods Set so the two systems stay in
        // sync. Previously cardmod add only added to the card system's
        // modJids - the engine's isCardsMod() didn't see them, causing
        // inconsistent permission checks.
        try {
          const engine = require('../../../engine');
          if (typeof engine.addCardsMod === 'function') engine.addCardsMod(target);
        } catch (e) {}
        return reply(`✅ @${economy.getDisplayName(target)} is now a Card Moderator.`, { mentions: [target] }), true;
      }
      if (sub === 'del' || sub === 'remove') {
        const target = resolveMentionJid(getTaggedJid(m) || (args[1]?.includes('@') ? args[1] : null)); // 💡 FIX 2026-10-08: LID-resolve + reply/quote
        if (!target) return reply(`❌ Tag someone to remove.`), true;
        inst.modJids.delete(target);
        await saveRoles();
        // ALSO remove from engine's cardsMods Set. Without this, the ban
        // protection (isCardsMod check) still sees them as a mod even
        // after cardmod del - causing "can't ban a mod" for someone who
        // was already removed.
        try {
          const engine = require('../../../engine');
          if (typeof engine.delCardsMod === 'function') engine.delCardsMod(target);
        } catch (e) {}
        return reply(`✅ @${economy.getDisplayName(target)} is no longer a Card Moderator.`, { mentions: [target] }), true;
      }
      if (sub === 'list') {
        if (inst.modJids.size === 0) return reply('🃏 No card moderators currently assigned.'), true;
        let modMsg = `🃏 *CARD MODERATORS* 🃏\n\n`;
        const modsArr = Array.from(inst.modJids);
        modsArr.forEach((m, i) => modMsg += `${i+1}. @${economy.getDisplayName(m)}\n`);
        return reply(modMsg, { mentions: modsArr }), true;
      }
      return reply(`🃏 *Card Moderator System*\n\n➥ \`${p} cardmod add @user\`\n➥ \`${p} cardmod del @user\`\n➥ \`${p} cardmod list\``), true;

    case 'cards':
      // 💡 FIX 2026-08-08: Only card mods, global mods, and owner can toggle.
      // NOT RPG mods, NOT WA group admins - card system is card-mod territory.
      if (!isOwner && !isMod && !isCardMod) {
        return reply('❌ Only Card Mods, Global Mods, or the Owner can toggle the card system.'), true;
      }
      if (args[0] === 'on') {
        if (inst.activeGroups.has(chatId)) return reply('⚠️ Already ON.'), true;
        inst.activeGroups.add(chatId);
        await saveActiveGroups();
        doSpawn(null, null, false, chatId);
        ensureTimerRunning();
        return reply('✅ *CARD SYSTEM ONLINE*'), true;
      }
      if (args[0] === 'off') {
        inst.activeGroups.delete(chatId);
        await saveActiveGroups();
        return reply('🔴 *CARD SYSTEM OFF*'), true;
      }
      return sendUsage(reply, `${p} cards`, `${p} cards <on/off>`, `${p} cards on`), true;

    case 'claimwatch':
    case 'monitor': {
      if (!isOwner && !isMod) return reply('❌ Only the owner and moderators can use claim watch.'), true;
      const sub = (args[0] || '').toLowerCase();
      let out;
      try {
        if (!sub || sub === 'help') out = `🕵️ *CLAIM WATCH*\n\nMonitoring is always on for every group with cards enabled.\n\n\`${p} claimwatch <phone number>\` - full report on one player (country code, no +)\n\`${p} claimwatch top\` - most suspicious players this week\n\`${p} claimwatch groups\` - spawn intervals and claim speed per group`;
        else if (sub === 'top') out = await claimMonitor.topSuspects(Number(args[1]) || 7, 10);
        else if (sub === 'groups') out = await claimMonitor.groupsReport(inst.sock_ref, Number(args[1]) || 7);
        else out = await claimMonitor.reportFor(args.join(''), inst.sock_ref, 30);
      } catch (e) { out = `❌ Claim watch failed: ${e.message}`; }
      await reply(out);
      return true;
    }

    case 'claim':
      await cmdClaim(args, senderJid, reply, chatId, m);
      return true;

    case 'anim':
      await cmdAnim(senderJid, reply, chatId, args);
      return true;

    case 'coll':
      await cmdColl(senderJid, reply, chatId, args);
      return true;

    case 'deck':
      await cmdDeck(senderJid, reply, chatId, args);
      return true;

    case 't2cdeck':      await cmdT2CDeck(senderJid, reply, args);
      return true;

    case 'eshop':
      if (shopClosed()) return reply(`🔒 *eShop closed*\n\n_The spin event is running — the eShop is closed until it ends. Use_ \`${p} spin\` _instead._`), true;
      await cmdEShop(senderJid, reply, chatId, args, isCardMod);
      return true;

    case 'esummon':
      // 💡 MOD-ONLY: Legacy event summon - only mods can use this.
      if (!isCardMod) return reply('❌ Event summon is for moderators and above only.'), true;
      await cmdESummon(senderJid, reply);
      return true;

    case 'info':
      // 💡 2026-10-08 requirements doc §10: card-maintenance lookups
      // (.j info / .j ci / .j rc) are CARD-MOD EXCLUSIVE. Regular users
      // must not have access. (.j einfo was already mod-only.)
      if (!isCardMod) return reply('❌ Card info lookup is for card moderators and above only.'), true;
      await cmdInfo(reply, chatId, args, { isOwner, isCardMod, p });
      return true;

    case 't2deck':
      await cmdT2Deck(senderJid, reply, args);
      return true;

    case 't2coll':
      await cmdT2Coll(senderJid, reply, args);
      return true;

    // 💡 FEATURE 7: t2ccoll - move card(s) FROM custom deck TO collection.
    // Inverse of t2cdeck. Requested a year ago, finally added.
    case 't2ccoll':
      await cmdT2CColl(senderJid, reply, args);
      return true;

    // 💡 FEATURE 8: Rc - mod-only regulation card removal from any player.
    case 'rc':
      await cmdRc(senderJid, reply, args, isCardMod, m);
      return true;

    // 💡 FEATURE 9: Erc - mod-only event card regulation removal.
    case 'erc':
      await cmdErc(senderJid, reply, args, isCardMod, m);
      return true;

    // 💡 FEATURE 10: Tcoll - true collection (all cards including decks/market).
    case 'tcoll':
      await cmdTcoll(senderJid, reply, chatId, args);
      return true;

    // 💡 FEATURE 11: Ecoll - event collection separated by tier.
    case 'ecoll':
      await cmdEcoll(senderJid, reply, chatId, args);
      return true;

    // ── TOKEN EVENT & ESHOP COMMANDS ──────────────────
    case 't2edeck':
      // 💡 FIX 2026-08-14: Card mods can also manage the eShop deck (add/remove/price/clear).
      // Was passing isMod (global mod only) - card mods were blocked.
      await cmdT2EDeck(senderJid, reply, args, isOwner, isMod || isCardMod, chatId);
      return true;

    case 't2ecoll':
      // 💡 MOD-ONLY: Event card collection database viewer.
      // Shows all event cards in the database - mod tool for managing events.
      if (!isCardMod) return reply('❌ Event card collection viewer is for moderators and above only.'), true;
      await cmdT2EColl(senderJid, reply, args);
      return true;

    case 'tussle': {
      if (!inst.sock_ref) return true;
      const r = await tussle.join(tussleCtx(inst), chatId, senderJid);
      await reply(r.text, r.mentions ? { mentions: r.mentions } : undefined);
      return true;
    }

    case 'chest': {
      console.log(`🎁 [chest] cmd by ${senderJid?.split('@')[0]} isCardMod=${isCardMod} args=${args.join(' ')}`);
      if (!isCardMod) return reply('❌ Card mods only.'), true;
      if (!inst.sock_ref) return true;
      const ctx = tussleCtx(inst);
      const rows = await tussle.listGroups(ctx);
      const pick = (args[0] || '').toLowerCase();
      if (!pick || pick === 'status') {
        const list = rows.length ? rows.map((r, i) => `${i + 1}. ${r.subject} _(${r.cat})_`).join('\n') : '_No groups have cards on._';
        return reply(`${await tussle.status()}\n\n📍 *Groups with cards on*\n${list}\n\n_Dud chest: ${P()} chest <number>_\n_Pick the winner: ${P()} chest <number> win <phone number> <5|6>_\n_e.g. ${P()} chest 1 win 233201234567 5_`), true;
      }
      const winIdx = args.findIndex((a, i) => i > 0 && /^win(ner)?$/i.test(a));
      let target = null;
      if (winIdx > 0) {
        const num = (args[winIdx + 1] || '').replace(/\D/g, '');
        if (num.length < 7) return reply(`Usage: ${P()} chest <number|name> win <phone number> [5|6]`), true;
        const tierArg = (args[winIdx + 2] || '5').replace(/^t/i, '');
        if (!['5', '6'].includes(tierArg)) return reply('❌ Tier must be 5 or 6.'), true;
        const digs = new Set([num]);
        try {
          const lr = require('../../../utils/lidResolver');
          const m1 = lr.getMapping(`${num}@s.whatsapp.net`); if (m1.lid) digs.add(m1.lid);
          const m2 = lr.getMapping(`${num}@lid`); if (m2.phone) digs.add(m2.phone);
          const LM = require('../../../models/LidMapping');
          const rows = await LM.find({ $or: [{ phone: num }, { lid: num }] }).lean();
          rows.forEach((r) => { digs.add(r.phone); digs.add(r.lid); });
        } catch (e) { /* ignore */ }
        target = { digits: [...digs], tier: tierArg };
      }
      const row = /^\d+$/.test(pick) ? rows[parseInt(pick, 10) - 1] : rows.find((r) => r.subject.toLowerCase().includes(pick));
      if (!row) return reply(`❌ No group matches *${pick}*. Run \`${P()} chest\` to see the list.`), true;
      const res = await tussle.spawn(ctx, row.gid, { target });
      return reply(res.ok ? `✅ ${target ? `Rigged T${target.tier} chest` : 'Dud chest'} spawned in *${row.subject}*.` : `❌ ${res.reason}`), true;
    }

    case 'spin': {
      const sub = (args[0] || '').toLowerCase();
      const mine = economy.getDisplayName(senderJid);
      const modOnly = () => reply('❌ Card mods only.');
      const cardOf = (id) => CARD_INDEX()[id];
      if (sub === 'info' || sub === 'wheel') {
        const si = await spinEvent.info(senderJid);
        const img = await spinEvent.stillImage(CARD_INDEX());
        await inst.sock_ref.sendMessage(chatId, { image: img, caption: `🎰 *THE WHEEL*\n\n🔴 Spin tokens: *${si.tokens}*\n🌈 Legendary: *${si.legendary}*\n🎟️ Spins left today: *${si.left}*${si.dead ? '\n💀 The wheel is dead' : ''}\n\n_Use a token with \`${p} spin\`_` });
        return true;
      }
      const canSpawnSpin = isOwner || inst.modJids.has(senderJid) || isCardsMod;
      if (sub === 'help' || sub === '?') {
        const base = `🎰 *SPIN WHEEL*\n━━━━━━━━━━━━━━━\n➥ \`${p} spin\` — spend a 🔴 token on the wheel\n➥ \`${p} spin info\` — see the wheel and your tokens\n➥ \`${p} tokens\` — your balances\n\n_Tokens drop rarely when you claim cards during the event, expire after 7 days, and you get 3 spins a day. 🌈 Legendary tokens guarantee a Tier 5._`;
        const mod = `\n\n🛠️ *MODS*\n➥ \`${p} spin spawn [name or id] [| tier]\` — spawn a card that guarantees a spin token\n➥ \`${p} spin stat\` — counters, winners, schedule\n➥ \`${p} spin rates\` / \`${p} spin rate <key> <value>\`\n➥ \`${p} spin cards\` · \`addcard <5|6> <id>\` · \`delcard <id>\`\n➥ \`${p} spin give @user [n] [legendary]\`\n➥ \`${p} spin warm\` — pre-render the clips\n➥ \`${p} spin reset [all]\``;
        return reply(isCardMod ? base + mod : base), true;
      }
      if (sub === 'spawn') {
        if (!canSpawnSpin) return await modOnly(), true;
        let q = args.slice(1).join(' ').trim();
        let tier = null;
        if (q.includes('|')) {
          const parts = q.split('|');
          q = parts[0].trim();
          tier = parts[1].trim() || null;
        }
        const out = await doSpawn(q || null, tier, true, chatId, { spinGuaranteed: true });
        if (!out) return reply(`❌ Could not spawn${q ? ` a card matching "${q}"` : ''}.`), true;
        return true;
      }
      if (sub === 'warm') {
        if (!isCardMod) return await modOnly(), true;
        spinEvent.prewarm(CARD_INDEX());
        return reply('🔥 Pre-rendering the spin clips in the background. Spins stay instant once it is done.'), true;
      }
      if (sub === 'stat' || sub === 'stats') return isCardMod ? (await reply(await spinEvent.stats()), true) : (await modOnly(), true);
      if (sub === 'rates') return isCardMod ? (await reply(await spinEvent.ratesText()), true) : (await modOnly(), true);
      if (sub === 'cards') {
        if (!isCardMod) return await modOnly(), true;
        // OWNER 2026-12-05: the wheel list goes out as an image card — one tile
        // per prize (art, name, id, tier border, WON banner). The text list
        // stays as the fallback when the render fails.
        try {
          const img = await spinEvent.cardsImage(cardOf, CARD_INDEX());
          const cfg = spinEvent.getCfg();
          await inst.sock_ref.sendMessage(chatId, { image: img, caption: `🎰 *WHEEL CARDS* — ${cfg.slots} slots\n👑 Gold border = Tier 6 · 🔵 Blue = Tier 5 · 🏆 WON banner = claimed` });
        } catch (imgErr) {
          console.error('[spin] cards image failed:', imgErr.message);
          await reply(await spinEvent.cardsText(cardOf));
        }
        return true;
      }
      if (sub === 'rate') {
        if (!isCardMod) return await modOnly(), true;
        if (!args[1] || args[2] === undefined) return reply(`Usage: ${p} spin rate <key> <value>\n\n${await spinEvent.ratesText()}`), true;
        return reply((await spinEvent.setRate(args[1].toLowerCase(), args[2])).text), true;
      }
      if (sub === 'addcard') {
        if (!isCardMod) return await modOnly(), true;
        if (!args[1] || !args[2]) return reply(`Usage: ${p} spin addcard <5|6> <card id>`), true;
        return reply((await spinEvent.addCard(args[1].replace(/^t/i, ''), args[2].toUpperCase(), cardOf)).text), true;
      }
      if (sub === 'delcard') {
        if (!isCardMod) return await modOnly(), true;
        if (!args[1]) return reply(`Usage: ${p} spin delcard <card id>`), true;
        return reply((await spinEvent.delCard(args[1].toUpperCase())).text), true;
      }
      if (sub === 'wins') {
        if (!isCardMod) return await modOnly(), true;
        const rows = await tussle.listGroups(tussleCtx(inst));
        const on = new Set(await spinEvent.winGroupsInfo());
        const act = (args[1] || '').toLowerCase();
        if (!act || act === 'list' || act === 'status') {
          const cfg = spinEvent.getCfg();
          const list = rows.length ? rows.map((r, i) => `${i + 1}. ${on.has(r.gid) ? '🟢' : '🔴'} ${r.subject}`).join('\n') : '_No groups have cards on._';
          return reply(`🎰 *WIN GROUPS*\n━━━━━━━━━━━━━━━\n${list}\n\n🎯 Win chance per spin: *${Math.round(cfg.winChance * 100)}%* · guaranteed by spin *${cfg.winPity}*\n🔴 Token drop chance there: *${Math.round(cfg.winDropChance * 100)}%*\n\n_${p} spin wins on|off <number|name|here>_\n_Tune: ${p} spin rate winchance|winpity|windrop|windropgc|wint6 <value>_`), true;
        }
        if (act !== 'on' && act !== 'off') return reply(`Usage: ${p} spin wins on|off <number|name|here>`), true;
        const pick2 = (args[2] || '').toLowerCase();
        if (!pick2) return reply(`Usage: ${p} spin wins on|off <number|name|here>`), true;
        const targets = pick2 === 'all' ? rows : pick2 === 'here' ? rows.filter((r) => r.gid === chatId) : [(/^\d+$/.test(pick2) ? rows[parseInt(pick2, 10) - 1] : rows.find((r) => r.subject.toLowerCase().includes(pick2)))].filter(Boolean);
        if (!targets.length) return reply(`❌ No group matches *${pick2}*. Run \`${p} spin wins\` to see the list.`), true;
        for (const r of targets) await spinEvent.setWinGroup(r.gid, act === 'on');
        return reply(`${act === 'on' ? '🟢 Wins ON' : '🔴 Wins OFF'} for: ${targets.map((r) => r.subject).join(', ')}`), true;
      }
      if (sub === 'give') {
        if (!isCardMod) return await modOnly(), true;
        const target = resolveMentionJid(getTaggedJid(m) || (args[1]?.includes('@') ? args[1] : null));
        if (!target) return reply(`Usage: ${p} spin give @user [amount] [legendary]`), true;
        const kind = args.some((a) => /^leg/i.test(a)) ? 'legendary' : 'spin';
        const amt = Math.max(1, Math.min(50, parseInt(args.find((a) => /^\d+$/.test(a)), 10) || 1));
        const pl = await spinEvent.give(target, kind, amt);
        return reply(`✅ Gave @${economy.getDisplayName(target)} ${amt} ${kind === 'legendary' ? '🌈 legendary' : '🔴 spin'} token(s).`, { mentions: [target] }), true;
      }
      if (sub === 'reset') {
        if (!isCardMod) return await modOnly(), true;
        const all = (args[1] || '').toLowerCase() === 'all';
        await spinEvent.reset(all ? 'all' : 'event');
        return reply(`♻️ Spin event state wiped${all ? ' including every player\'s tokens and pity' : ' (counters, winners, schedule; player tokens kept)'}.`), true;
      }
      if (sub) return reply(`❓ Unknown spin option *${sub}*. Try \`${p} spin help\`.`), true;
      const res = await spinEvent.spin({
        senderJid, name: mine, prefix: p, cardOf, chatId,
        grant: (card) => grantCardCopy(senderJid, card),
      });
      if (!res.out && !res.card && res.text) return reply(res.text), true;
      // OWNER 2026-12-05: the wheel animation goes FIRST and the result text
      // is a separate message that drops only AFTER the clip is out. The clip
      // used to ride as the caption of a single video message, so whenever the
      // render was refused the spin showed as text-only with no wheel at all.
      const cap = spinEvent.caption(res, mine, p);
      let mp4 = null;
      try {
        mp4 = await spinEvent.render(res, CARD_INDEX());
      } catch (renderErr) {
        console.error('[spin] clip failed:', renderErr.message);
      }
      if (mp4) {
        try {
          await inst.sock_ref.sendMessage(chatId, { video: mp4, gifPlayback: true, mimetype: 'video/mp4' });
        } catch (sendErr) {
          console.error('[spin] clip send failed:', sendErr.message);
        }
      }
      await reply(cap, { mentions: [senderJid] });
      // 2026-12-06: fire-and-forget cross-GC announcement for event-card wins —
      // wheel clip + caption, silent all-tag (see broadcastSpinWin above).
      if (res.card) {
        broadcastSpinWin({ chatId, senderJid, cap, mp4, card: res.card, winnerName: mine, legendary: res.legendary })
          .catch((e) => console.error('[spin] win broadcast error:', e && e.message));
      }
      return true;
    }

    case 'tokens':
      const tokenBal = economy.getEventTokens(senderJid); // 💡 47-l2
      const eventActive = await isTokenEventActive();
      return reply(
        `🎫 *EVENT TOKENS* 🎫\n` +
        `━━━━━━━━━━━━━━━\n` +
        `Your Balance: *${tokenBal} tokens*\n` +
        `Event Status: ${eventActive ? '🟢 ACTIVE' : '🔴 INACTIVE'}\n` +
        await (async () => { try { const si = await spinEvent.info(senderJid); return `🔴 Spin tokens: *${si.tokens}*${si.legendary ? `  🌈 Legendary: *${si.legendary}*` : ''}\n\n`; } catch (e) { return '\n'; } })() +
        `💡 While an event is ACTIVE, every card claim pays tokens!\n` +
        `Spend them with \`${p} eshop\` to buy event cards.`
      ), true;

    case 'event':
      // 💡 FIX 2026-08-14: Card mods can also control token events.
      if (!isOwner && !isMod && !isCardMod) return reply('❌ Only Card Mods, Global Mods, or the Owner can control the token event.'), true;
      const eventSub = args[0]?.toLowerCase();
      if (eventSub === 'start') {
        const wanted = (args[1] || '').toLowerCase();
        if (!EVENT_MODES[wanted]) {
          return reply(`🎫 *Which event?*\n\n➥ \`${p} event start shop\` — ${EVENT_MODES.shop}\n➥ \`${p} event start spin\` — ${EVENT_MODES.spin}\n➥ \`${p} event start both\` — ${EVENT_MODES.both}`), true;
        }
        const result = await startTokenEvent(senderJid, wanted);
        return reply(result.message), true;
      }
      if (eventSub === 'mode') {
        const result = await setTokenEventMode((args[1] || '').toLowerCase());
        return reply(result.message), true;
      }
      if (eventSub === 'stop') {
        const result = await stopTokenEvent(senderJid);
        return reply(result.message), true;
      }
      if (eventSub === 'status') {
        const active = await isTokenEventActive();
        return reply(`📊 *Token Event Status*\n\nStatus: ${active ? '🟢 ACTIVE' : '🔴 INACTIVE'}\nType: ${EVENT_MODES[eventMode()]}\n\nUse \`${p} event start <shop|spin|both>\`, \`${p} event mode <shop|spin|both>\` or \`${p} event stop\`.`), true;
      }
      // 💡 OWNER 2026-10-28 v3: per-GC payout mode — guaranteed tier-keyed
      // amounts; low (default, v5) = 3/5/7/11/17, high = old v1 rates 5..30.
      if (eventSub === 'rate') {
        const rateSub = args[1]?.toLowerCase();
        if (rateSub === 'low' || rateSub === 'high') {
          const isGroupChat = chatId.endsWith('@g.us') || chatId.endsWith('@lid');
          if (!isGroupChat) return reply('❌ *Groups only*\n\n`event rate` pins a payout mode per group — run it inside the GC you want to change.'), true;
          const _res = await setTokenRateMode(chatId, rateSub);
          return reply(_res.message), true;
        }
        const _cur = getTokenRateMode(chatId);
        const _other = _cur === 'low' ? 'high' : 'low';
        return reply(`🎫 *Token Drop Rate (this group)*\n\nCurrent mode: *${_cur.toUpperCase()}*\n\n➥ \`${p} event rate low\` — guaranteed T1→3 T2→5 T3→7 T4→11 T5→17\n➥ \`${p} event rate high\` — guaranteed T1→5 T2→10 T3→15 T4→20 T5→25 T6→30\n\n_Switch with_ \`${p} event rate ${_other}\`_. Saves across restarts._`), true;
      }
      return reply(`🎫 *Token Event Control*\n\n➥ \`${p} event start <shop|spin|both>\` - Start the token event\n➥ \`${p} event mode <shop|spin|both>\` - Change the type while running\n➥ \`${p} event stop\` - Stop the token event\n➥ \`${p} event status\` - Check current status\n➥ \`${p} event rate low|high\` - Set this group's payout mode`), true;

    case 'setprice':
      // .j setprice edeck <slot> <price>
      // 💡 FIX 2026-08-14: Card mods can also set eShop prices.
      if (!isOwner && !isMod && !isCardMod) return reply('❌ Only Card Mods, Global Mods, or the Owner can set eShop prices.'), true;
      if (args[0]?.toLowerCase() === 'edeck') {
        const slot = parseInt(args[1]);
        const price = parseInt(args[2]);
        if (isNaN(slot) || isNaN(price) || price < 1) {
          return reply(`❌ Usage: \`${p} setprice edeck <slot 1-16> <price>\``), true;
        }
        const result = await eshopSetPrice(slot, price);
        return reply(result.message), true;
      }
      return reply(`❌ Usage: \`${p} setprice edeck <slot 1-16> <price>\``), true;

    case 'swap':
      await cmdSwapCard(senderJid, reply, args);
      return true;

    case 'cg':
      await cmdCG(senderJid, reply, args, m);
      return true;

    case 'cs':
      // 💡 2026-10-24 owner: cs is the info alternative — same card-mod wall.
      // §10 walled .j info / .j ci / .j rc, but .j cs still handed regular
      // users name/tier/ID/series lookups (the exact data the wall guards).
      // Gate identical to info's — owner/global mods/card mods pass untouched.
      if (!isCardMod) return reply('❌ Card search is for card moderators and above only.'), true;
      await cmdCS(reply, args, { isOwner, isCardMod });
      return true;

    // 💡 OWNER BRIEF 2026-10-09 §1: global series search (name + maker,
    // grouped by tier, paginated)
    case 'series':
      await cmdSeries(reply, args, { isOwner, isCardMod });
      return true;

    // 💡 OWNER BRIEF 2026-10-31 ("a command that shows lists every series
    // you have and the number of cards you have of them, and you should be
    // able to look up a series and see the individual cards you have of in
    // they series/anime — 2 new commands"): the PERSONAL counterparts to the
    // global `.j series` search. myseries = census of your own collection;
    // scoll = your individual cards inside one series. Counts cover ALL
    // owned copies (decks + market listings included, flagged per row).
    case 'myseries':
      await cmdMySeries(senderJid, reply, args);
      return true;

    case 'scoll':
      await cmdSeriesColl(senderJid, reply, args);
      return true;

    case 'buycard':
      await cmdBuyCard(senderJid, reply, args);
      return true;

    case 'sc':
      await cmdSC(senderJid, reply, args);
      return true;

    case 'auction':
      await cmdAuction(senderJid, reply, args);
      return true;

    // 💡 P4 Item Market (2026-08-17) → UNIFIED PLAYER MARKET (2026-10-11):
    // all legacy aliases now route into core/rpg/playerMarket.js (items +
    // runes + summons in one collection, one 10% tax rule). Old listings
    // were migrated by ensureMigrated().
    case 'listitem':
    case 'li':
      await playerMarket.cmdSell(senderJid, reply, ['item', ...args]);
      return true;

    case 'unlistitem':
    case 'uli':
      await playerMarket.cmdCancel(senderJid, reply, args);
      return true;

    case 'buyitem':
    case 'bi':
      await playerMarket.cmdBuy(senderJid, reply, args);
      return true;

    case 'itemmarket':
    case 'im':
      await playerMarket.cmdBrowse(senderJid, reply, args);
      return true;

    // 💡 UNIFIED PLAYER MARKET front door (2026-10-11)
    case 'market': {
      const mSub = String(args[0] || '').toLowerCase();
      const mRest = args.slice(1);
      if (mSub === 'sell') await playerMarket.cmdSell(senderJid, reply, mRest);
      else if (mSub === 'buy') await playerMarket.cmdBuy(senderJid, reply, mRest);
      else if (mSub === 'cancel' || mSub === 'unlist') await playerMarket.cmdCancel(senderJid, reply, mRest);
      else if (mSub === 'my' || mSub === 'mine') await playerMarket.cmdMy(senderJid, reply);
      else await playerMarket.cmdBrowse(senderJid, reply, args); // bare/`items`/`runes`/`summons`/page
      return true;
    }


    case 'bid':
      await cmdBid(senderJid, reply, args);
      return true;

    case 'lock':
      await cmdLock(senderJid, reply, args);
      return true;

    case 'merge':
      await cmdMerge(senderJid, reply, args);
      return true;

    case 'mergeall':
      await cmdMergeAll(senderJid, reply);
      return true;

    case 'list':
      if (args[0] === 'decks') {
        await cmdListDecks(senderJid, reply);
        return true;
      }
      return sendUsage(reply, `${p} list decks`, `${p} list decks`, `${p} list decks`), true;

    case 'create':
      if (args[0] === 'deck') {
        await cmdCreateDeck(senderJid, reply, args.slice(1), isCardMod, m);
        return true;
      }
      return sendUsage(reply, `${p} create deck`, `${p} create deck <name>`, `${p} create deck Waifus`), true;

    case 'rename':
      if (args[0] === 'deck') {
        await cmdRenameDeck(senderJid, reply, args.slice(1));
        return true;
      }
      return sendUsage(reply, `${p} rename deck`, `${p} rename deck <old> | <new>`, `${p} rename deck MyDeck | BestDeck`), true;

    case 'delete':
      if (args[0] === 'deck') {
        await cmdDeleteDeck(senderJid, reply, args.slice(1), isCardMod, m);
        return true;
      }
      return false;

    case 'cdeck':
      await cmdCDeck(senderJid, reply, chatId, args);
      return true;

    case 'cltr':
      await cmdCltr(reply, chatId, args);
      return true;

    case 'escc':
      await cmdEScc(reply, args);
      return true;

    case 'fc':
      await cmdFc(senderJid, reply, args);
      return true;

    case 'scc':
      await cmdScc(senderJid, reply, chatId, args);
      return true;

    case 'maker':
      await cmdMaker(senderJid, reply, chatId, args);
      return true;

    // 2026-10-24 (Mellow): global maker stats + whole-pool multi-facet search
    case 'mcount':
      await cmdMCount(reply, args);
      return true;

    case 'gs':
      await cmdGs(reply, args);
      return true;

    case 'burn':
      await cmdBurn(senderJid, reply, chatId, args);
      return true;

    case 'accept':
      return await cmdAccept(senderJid, reply, chatId);

    case 'decline':
      return await cmdDecline(senderJid, reply, chatId);

    case 'spawn': {
      // 💡 OWNER RULING 2026-10-22 ("Remove global mods ability to use .j
      // spawn, it's for only the owner me and cardmods"): forcing spawns is
      // a card-moderator tool. isMod (global mods) no longer passes this
      // gate — owner + cardmod roster + Cards-Mod tier only.
      const canSpawn = isOwner || inst.modJids.has(senderJid) || isCardsMod;
      if (!canSpawn) return reply('❌ Spawn is restricted to the owner and card moderators.'), true;
      let spawnQuery = args.join(' ').trim();
      let forceTier = null;
      if (spawnQuery.includes('|')) {
        const parts = spawnQuery.split('|');
        spawnQuery = parts[0].trim();
        forceTier = parts[1].trim();
      }
      if (!spawnQuery) return sendUsage(reply, `${p} spawn`, `${p} spawn <name or id> | <tier>`, `${p} spawn Roy mustang | 5`), true;

      const spawnRes = await doSpawn(spawnQuery, forceTier, true, chatId);
      if (!spawnRes) return reply(`❌ Card not found matching "${spawnQuery}"${forceTier ? ` in Tier ${forceTier}` : ''}.`), true;
      return true;
    }

    // 💡 .g espawn <name> - force-spawn an event (E-tier) card.
    // Shortcut for `.g spawn <name> | E`. Card-mod only.
    case 'espawn': {
      // 💡 OWNER RULING 2026-10-22: same policy as .j spawn — the whole
      // force-spawn family is owner + card moderators; global mods (isMod)
      // lose it too.
      const canEspawn = isOwner || inst.modJids.has(senderJid) || isCardsMod;
      if (!canEspawn) return reply('❌ Event spawn is restricted to the owner and card moderators.'), true;
      const espawnQuery = args.join(' ').trim();
      if (!espawnQuery) {
        // No args → list all available event cards, grouped by event
        const eventCards = getInst().EVENT_CARDS || [];
        if (eventCards.length === 0) {
          return reply(`📭 No event cards exist in the database.\n\nEvent cards have tier "E" in cards_data.json.`), true;
        }
        let listMsg = `🎁 *EVENT CARDS - ${eventCards.length} available*\n\n`;
        listMsg += `Usage: \`${p} espawn <name or id>\`\n\n`;
        // Group by event name for readability
        const byEvent = {};
        eventCards.forEach(c => {
          const ev = c.eventName || c.animeName || 'Unknown Event';
          if (!byEvent[ev]) byEvent[ev] = [];
          byEvent[ev].push(c);
        });
        for (const [ev, cards] of Object.entries(byEvent)) {
          listMsg += `📺 *${ev}* (${cards.length} cards)\n`;
          cards.slice(0, 20).forEach(c => {  // Show first 20 per event
            listMsg += `  ▫️ ${c.cardName} (T${c.tier}) - \`${c.id}\`\n   _${c.animeName}_\n`;
          });
          if (cards.length > 20) {
            listMsg += `  ... and ${cards.length - 20} more\n`;
          }
          listMsg += `\n`;
        }
        return reply(listMsg), true;
      }
      const espawnRes = await doSpawn(espawnQuery, 'E', true, chatId);
      if (!espawnRes) {
        const eventCards = getInst().EVENT_CARDS || [];
        return reply(`❌ Event card not found matching "${espawnQuery}".\n\n${eventCards.length} event cards available. Use \`${p} espawn\` (no args) to list them all.`), true;
      }
      return true;
    }

    // 💡 .g reloadcards - reload cards_data.json without restarting the bot.
    // Mod-only. Use after updating cards_data.json (e.g. after merging new
    // event cards) so the bot picks up the changes immediately.
    case 'reloadcards':
      if (!isCardMod) return reply('❌ Only moderators and above can reload the card database.'), true;
      try {
        const before = inst.ALL_CARDS.length;
        loadCardsDB();
        const after = getInst().ALL_CARDS.length;
        const eventCount = (getInst().EVENT_CARDS || []).length;
        return reply(
          `✅ *Card database reloaded!*\n\n` +
          `📦 Before: ${before} cards\n` +
          `📦 After: ${after} cards\n` +
          `🎁 Event cards: ${eventCount}\n\n` +
          `The new cards are now available for spawn/info/claim.`
        ), true;
      } catch (err) {
        return reply(`❌ Failed to reload: ${err.message}`), true;
      }

    // 💡 .g einfo <name or id> - look up an event card's details.
    // Mod-only shortcut for `.g info <name> event` or `.g info <E-XXXXX>`.
    // Without args, lists all event cards (same as .g espawn with no args).
    case 'einfo':
      if (!isCardMod) return reply('❌ Event card lookup is for moderators and above only.'), true;
      const einfoQuery = args.join(' ').trim();
      if (!einfoQuery) {
        // No args → category summary. FIX (2026-10-19): this used to list
        // every event card line by line - at 3296 cards that is a ~160k
        // char message and WhatsApp rejects texts over 65k, so the owner
        // got NOTHING. Categories + counts fit in one screen; drill in
        // with `einfo <category>`.
        const eventCards = getInst().EVENT_CARDS || [];
        if (eventCards.length === 0) {
          return reply(`📭 No event cards exist in the database.`), true;
        }
        const byEvent = {};
        eventCards.forEach(c => {
          const ev = c.eventName || c.animeName || 'Unknown Event';
          if (!byEvent[ev]) byEvent[ev] = [];
          byEvent[ev].push(c);
        });
        let listMsg = `🎁 *EVENT CARDS - ${eventCards.length} in ${Object.keys(byEvent).length} categories*\n\n`;
        listMsg += `▫️ \`${p} einfo <category>\` \u2014 browse one (e.g. \`${p} einfo halloween\`)\n`;
        listMsg += `▫️ \`${p} einfo <anime>\` \u2014 all events for a series\n`;
        listMsg += `▫️ \`${p} einfo <category> | <anime>\` \u2014 combine both\n\n`;
        for (const [ev, cards] of Object.entries(byEvent)) {
          listMsg += `📺 *${ev}* \u2014 ${cards.length} cards\n`;
        }
        listMsg += `\n_ℹ️ Category or anime search shows the first 40 hits - narrow with \`| <anime>\`._`;
        return reply(listMsg), true;
      }

      // 💡 FIX: If the query is an E-XXXXX ID, look it up directly in
      // CARD_INDEX instead of delegating to cmdInfo with the "event"
      // keyword (which does a NAME search, not an ID lookup).
      const directCard = CARD_INDEX()[einfoQuery];
      if (directCard) {
        // Found by exact ID - show card details directly
        const stat = await CardStat.findOne({ cardId: directCard.id });
        const caption = buildCardDetailCaption(directCard, null, stat, 'Event Database');
        try {
          if (isAnimatedCard(directCard)) {
            const gifBuffer = await goService.convertCardImage(directCard.imageUrl);
            if (gifBuffer) {
              return await getInst().sock_ref.sendMessage(chatId, { video: await animatedMedia.frameMp4(gifBuffer), gifPlayback: true, caption });
            }
          }
          const res = await getCardMedia(directCard, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } });
          return await sendCardMedia(getInst().sock_ref, chatId, Buffer.from(res.data), caption);   // grid-style card canvas
        } catch (e) {
          return reply(caption);
        }
      }

      // Not an exact ID - delegate to cmdInfo with event mode for name search
      await cmdInfo(reply, chatId, [einfoQuery, 'event'], { isOwner, isCardMod: true, p });
      return true;

    // 💡 NEW: .g spawnset <minutes> - set per-bot spawn interval (owner-only)
    // .g spawnset reset - restore default 12min (5 cards/hour)
    // .g spawninfo - show current interval + calculated rates
    case 'spawnset': {
      // 💡 QA: changed from owner-only to mod+ (owner OR global mod OR card mod)
      if (!isCardMod) return reply('❌ Only moderators and above can change the spawn interval.'), true;
      const sub = args[0]?.toLowerCase();

      // .g spawnset tier <tier> <weight|chance> <value>
      // .g spawnset tier reset
      // .g spawnset tier show
      if (sub === 'tier') {
        const tierSub = args[1]?.toUpperCase();
        if (!tierSub) {
          return reply(
            `🔧 *Tier Spawn Configuration*\n\n` +
            `Usage:\n` +
            `• \`${p} spawnset tier <T1-T6|S|E> weight <0-100>\` - set weighted pool weight (0 = disabled)\n` +
            `• \`${p} spawnset tier <T5|T6|S|E> chance <0.0-1.0>\` - set per-spawn chance (0 = disabled)\n` +
            `• \`${p} spawnset tier reset\` - reset to defaults\n` +
            `• \`${p} spawnset tier show\` - view current config\n\n` +
            `Examples:\n` +
            `• \`${p} spawnset tier S chance 0.05\` - 5% chance per spawn for S-tier\n` +
            `• \`${p} spawnset tier 5 weight 5\` - T5 in weighted pool with weight 5\n` +
            `• \`${p} spawnset tier S chance 0\` - disable S-tier spawns\n\n` +
            `_T1-T4 use weights only. T5/T6/S/E can use both weight and chance._`
          ), true;
        }
        if (tierSub === 'RESET') {
          const res = await resetTierConfig();
          return reply(res.message), true;
        }
        if (tierSub === 'SHOW') {
          return reply(`📊 *Tier Spawn Config - ${botConfig.getBotId()}*\n\n${formatTierConfig(getInst())}`), true;
        }
        const type = args[2]?.toLowerCase();
        const value = args[3];
        if (!type || value === undefined) {
          return reply(`❌ Usage: \`${p} spawnset tier ${tierSub} <weight|chance> <value>\``), true;
        }
        const res = await setTierConfig(tierSub, type, value);
        return reply(res.message), true;
      }

      if (sub === 'reset' || sub === 'default') {
        // 💡 2026-10-21: default is now 12 min = 5 cards/hour.
        const res = await setSpawnInterval(12, senderJid, isOwner || isMod || isCardMod);
        return reply(res.message), true;
      }
      if (!sub) {
        return reply(
          `🔧 *Spawn Interval Configuration*\n\n` +
          `Usage:\n` +
          `• \`${p} spawnset <minutes>\` - set fixed interval (1 to 1440 min)\n` +
          `• \`${p} spawnset <min>-<max>\` - random interval within range (e.g. \`15-30\`)\n` +
          `• \`${p} spawnset reset\` - restore default (12 min = 5 cards/hour)\n` +
          `• \`${p} spawnset tier <...>\` - tier spawn weights/chances (unchanged)\n` +
          `• \`${p} spawninfo\` - view current settings\n\n` +
          `Examples:\n` +
          `• \`${p} spawnset 12\` → fixed 12 min (default, 5 spawns/hour)\n` +
          `• \`${p} spawnset 15-30\` → random 15-30 min (avg ~3 spawns/hour)\n` +
          `• \`${p} spawnset 10-45\` → random 10-45 min (more varied)\n` +
          `• \`${p} spawnset 60\` → fixed 1 spawn/hour\n\n` +
          `_Random ranges make spawns feel less predictable to players.\n` +
          `_Interval is shared across all bot instances and persists across restarts._`
        ), true;
      }
      // Pass the raw sub string so setSpawnInterval can parse "15-30" as a range
      // 💡 FIX 2026-08-31: same permission mismatch as 'reset' above.
      const res = await setSpawnInterval(sub, senderJid, isOwner || isMod || isCardMod);
      return reply(res.message), true;
    }

    case 'spawninfo': {
      // 💡 2026-10-08 §13: spawn configuration reveals internal rates -
      // gate it to mods so players can't see spawn/token math (§3 hiding).
      if (!isCardMod) return reply('❌ Only moderators and above can view spawn configuration.'), true;
      const info = getSpawnIntervalInfo();
      const inst = getInst();
      // 💡 PHASE 7 FIX 2026-08-30: spawninfo + spawnset help
      const intervalLabel = info.isRandom
        ? `Random ${info.minMinutes}-${info.maxMinutes} minutes`
        : `Fixed ${info.minutes} minutes`;
      return reply(
        `📊 *Spawn Configuration - ${botConfig.getBotId()}*\n\n` +
        `⏱️ Interval: *${intervalLabel}*\n` +
        `📈 Rate (avg): *${info.spawnsPerHour} spawns/hour*\n` +
        `🎫 Tokens: *every card pays while an event is ACTIVE*\n\n` +
        `🏠 Active groups: *${info.activeGroups}*\n` +
        `⚙️ Timer: ${info.timerRunning ? '✅ Running' : '⏸️ Idle (no active groups)'}\n\n` +
        `📋 *Tier Spawn Config:*\n${formatTierConfig(inst)}\n\n` +
        `_Use \`${p} spawnset <minutes>\` (fixed) or \`${p} spawnset <min>-<max>\` (random range) for interval._`
      ), true;
    }

    // 💡 P3 (2026-08-16): Trc - admin remove tokens from a player.
    case 'trc':
      if (!isCardMod) return reply('❌ Only moderators and above can remove tokens.'), true;
      await cmdTrc(senderJid, reply, args, m);
      return true;

    // 💡 2026-10-30 (Mellow): tok - one command to CHANGE a player's tokens:
    // add / remove / set, plus a bare-mention balance check. Card-mod gated
    // (same tier as trc/tokenreset). Works on unregistered holders (47-l2).
    case 'tok':
    case 'token':
      if (!isCardMod) return reply('❌ Only moderators and above can adjust tokens.'), true;
      await cmdTok(senderJid, reply, args, m);
      return true;

    // 💡 P3 (2026-08-16): Ci - admin lookup, count of players holding a card.
    case 'ci':
      if (!isCardMod) return reply('❌ Only moderators and above can use card lookup.'), true;
      await cmdCi(senderJid, reply, args);
      return true;

    // 💡 P3 (2026-08-16): EndAuction - owner manually closes an auction early.
    // 💡 P4 Item 13 (2026-08-16): Restricted to owner-designated auction GC.
    // Set the GC via: .g setauctiongc <gc_id>
    case 'endauction':
      if (!isOwner) return reply('❌ Only the owner can end auctions early.'), true;
      {
        // Check if this is the designated auction GC
        const auctionGcDoc = await System.findOne({ key: 'auction_gc_id' }).lean();
        const auctionGcId = auctionGcDoc?.value;
        if (auctionGcId && chatId !== auctionGcId) {
          return reply(`❌ Auctions can only be ended in the designated auction group chat.\n💡 Use \`${p} setauctiongc\` to set or check the designated GC.`), true;
        }
      }
      await cmdEndAuction(senderJid, reply, chatId, args);
      return true;

    // 💡 P4 Item 13: Set the designated auction GC (owner-only)
    case 'setauctiongc':
      if (!isOwner) return reply('❌ Only the owner can set the auction GC.'), true;
      {
        const gcId = args[0]?.trim();
        if (!gcId) {
          const doc = await System.findOne({ key: 'auction_gc_id' }).lean();
          return reply(`📢 *Auction GC Setting*\n\nCurrent: ${doc?.value || 'Not set'}\n\n💡 Use \`${p} setauctiongc <gc_id>\` to set.\n💡 Use \`${p} setauctiongc here\` to set this GC.`), true;
        }
        const targetGc = gcId === 'here' ? chatId : gcId;
        await System.findOneAndUpdate(
          { key: 'auction_gc_id' },
          { value: targetGc },
          { upsert: true }
        );
        return reply(`✅ Auction GC set to: ${targetGc}`), true;
      }

    // 💡 P3 (2026-08-16): CardLB - card leaderboard (overall + per-tier).
    case 'cardlb':
    case 'clb':
      await cmdCardLB(senderJid, reply, args);
      return true;

    // 🏅 how many card leaderboards am I 1st / 2nd / 3rd on?
    case 'lbranks':
    case 'lbrank':
    case 'cardranks':
    case 'myranks':
      await cmdLBRanks(senderJid, reply, args, m);
      return true;

    // ── 2026-10-08 REQUIREMENTS DOC: token reset / super RC / token LB ──
    // §1 + §11: global event-token wipe. Card-mod exclusive, two-step.
    case 'tokenreset':
      if (!isCardMod) return reply('❌ Only card moderators and above can reset event tokens.'), true;
      await cmdTokenReset(senderJid, reply, args);
      return true;

    // §12: Super RC - wipe a user's entire collection. Card-mod exclusive,
    // two-step (preview → confirm). Task 15c: auto-backups before every wipe.
    case 'src':
      if (!isCardMod) return reply('❌ Only card moderators and above can run a Super RC.'), true;
      await cmdSuperRc(senderJid, reply, args, m);
      return true;

    // 💡 TASK 15C: undo a Super RC — restore the latest backup for a user.
    // Card-mod exclusive (same tier as the wipe it reverses).
    case 'unsrc':
    case 'restorecards':
      if (!isCardMod) return reply('❌ Only card moderators and above can restore card backups.'), true;
      await cmdRestoreCards(senderJid, reply, args, m);
      return true;

    // 💡 HIDDEN SETS (2026-10-25, Mellow): per-group visibility toggle for
    // hidden card sets (e.g. the video game set). Card-mod exclusive.
    case 'hiddenset':
      if (!isCardMod) return reply('❌ Only card moderators and above can toggle hidden card sets.'), true;
      await cmdHiddenSet(senderJid, reply, args, m);
      return true;

    // 💡 UPDATEBOT (2026-11-11, Mellow): owner-only self-update for the box
    // this process runs on — fetch latest branch, syntax-gate changed JS,
    // pm2 restart itself, boot announce reports back in the requesting chat.
    case 'updatebot':
      if (!isOwner) return reply('❌ Only the bot owner can run bot updates.'), true;
      await updatebot.cmdUpdateBot(senderJid, reply, m);
      return true;

    // §5: event-token leaderboard. Public. (hide/unhide/hidden/sync =
    // card-mod only management of the inner-circle filter, 2026-10-26.)
    case 'tokenlb':
    case 'tlb':
      if (args.length && ['hide', 'unhide', 'hidden', 'list', 'status', 'sync'].includes(String(args[0]).toLowerCase())) {
        if (!isCardMod) return reply('❌ Only card moderators and above can manage the token leaderboard filter.'), true;
        await cmdTokenLbManage(senderJid, reply, args, m);
        return true;
      }
      await cmdTokenLB(senderJid, reply, args);
      return true;

    // ── 2026-10-23 OWNER REQUEST: mod-level account→account card mover ──
    // Owner 2026-10-23: "There used to be a command that moves all of
    // someone's cards from one account to another ... where the card mod,
    // global mod or owner tags the 2 accounts with a mod command."
    // No such command existed in repo history (pickaxe-swept) — built fresh
    // on the cmdSuperRc two-step pattern. isCardMod (line ~4511) == owner ||
    // global mod || card-system modJids || Cards-Mod tier — exactly the
    // requested gate. Scope: CARDS ONLY (money/tokens/auctions stay).
    case 'movecards':
    case 'mc':
      if (!isCardMod) return reply('❌ Only card moderators, global mods, or the owner can move cards between accounts.'), true;
      await cmdMoveCards(senderJid, reply, args, m, chatId);
      return true;
  }

  return false;
}

// 💡 PERF PATCH 2026-07-27:
// bindSocket() is the SYNCHRONOUS part of init(). It MUST be called before
// any await in the connection.open handler - otherwise incoming messages
// can hit handleCommand() before sock_ref is set, causing cardSystem to
// bail with "inst.sock_ref is null" for every card command during the
// post-connect DB-load window (which can take seconds on a cold start).
//
// init() is still async (awaits DB loads). Callers should call
// bindSocket(sock) FIRST (sync), then fire init(sock, ...) for the DB loads.
function bindSocket(sock) {
  const inst = getInst();
  inst.sock_ref = sock;
}

async function init(sock, admins = [], mods = [], owner = null) {
  const inst = getInst();
  inst.sock_ref  = sock;
  try { require('./xmasRadio').start(); } catch (e) { console.error('[xmasRadio] start failed:', e && e.message); }
  inst.ownerJid  = owner;

  // 💡 SECURITY FIX: Removed hardcoded backdoor JID that was permanently
  // granting card mod access to '251453323092189' on every bot restart.
  // This was a debug leftover that couldn't be removed via normal commands
  // - delcardsmod/cardmod del removed it from the in-memory Set, but init()
  // re-added it on the next restart. Anyone with this JID had permanent
  // unrevokable card mod access.

  admins.forEach(a => inst.adminJids.add(a));
  mods.forEach(m => inst.modJids.add(m));
  loadCardsDB();  // synchronous - reads local JSON file
  // 💡 FIX: await all async loads so the card system is fully ready
  // before any commands are processed. Previously these were fire-and-
  // forget, causing a race condition where commands ran before tier
  // config / eShop deck / token event state was loaded.
  // 💡 FIX 2026-08-31 (load order): loadSpawnInterval() must complete
  // BEFORE loadActiveGroups() - loadActiveGroups calls ensureTimerRunning
  // as soon as its query resolves, and when it won the Promise.all race the
  // per-group timer chains were built with the DEFAULT 20min interval
  // instead of the persisted configured range.
  await loadSpawnInterval();
  await Promise.all([
    loadActiveGroups(),
    loadRoles(),
    loadTokenEventState(),
    loadTokenRateCounters(),
    loadTokenRateModes(),
    loadEShopDeck(),
    loadTierConfig(),
    loadHiddenSetConfig(),
  ]);
  // 💡 RESTART-SAFE SPAWNS (2026-10-08): restore unclaimed spawns after a
  // restart so mid-window cards survive deploys.
  await loadActiveSpawns();
  console.log(`[CardSystem][${botConfig.getBotId()}] Initialized.`);
  // 2026-12-06: backlog event-win catch-up (see spinWinBootCatchup) — fires
  // once ~20s after boot if a win is queued, then drains itself. No queue, no-op.
  setTimeout(() => spinWinBootCatchup().catch((e) => console.error('[spin] catch-up boot error:', e && e.message)), 20000);
}

// 💡 RESTART-SAFE SPAWNS (2026-10-08): rebuild in-memory activeSpawns from
// MongoDB after a restart. Previously activeSpawns lived only in RAM, so
// every deploy/restart silently erased every unclaimed card in every group.
// Expired docs are cleaned up quietly here (the "slipped away" notice only
// fires live, from the sweeper) - no boot-time spam.
async function loadActiveSpawns() {
  const inst = getInst();
  try {
    const now = new Date();
    await CardSpawn.deleteMany({ expiresAt: { $lte: now } });
    const docs = await CardSpawn.find({ botId: botConfig.getBotId(), expiresAt: { $gt: now } }).lean();
    let restored = 0;
    for (const doc of docs) {
      if (inst.activeSpawns.has(doc.key)) continue;
      const card = CARD_INDEX()[doc.cardId];
      if (!card) { CardSpawn.deleteOne({ key: doc.key }).catch(() => {}); continue; }
      inst.activeSpawns.set(doc.key, {
        card,
        copyNumber: doc.copyNumber || 1,
        stat: null, // resolved lazily at claim time
        price: doc.price || 0,
        groupJid: doc.groupJid,
        spawnedAt: doc.spawnedAt ? new Date(doc.spawnedAt).getTime() : Date.now(),
        expiresAt: doc.expiresAt ? new Date(doc.expiresAt).getTime() : 0,
        hasToken: !!doc.hasToken,
        spinGuaranteed: !!doc.spinGuaranteed,
      });
      restored++;
    }
    if (restored > 0) console.log(`[CardSystem][${botConfig.getBotId()}] Restored ${restored} unclaimed spawn(s) from DB after restart.`);
  } catch (e) {
    console.error('[CardSystem] loadActiveSpawns failed (spawns stay in-memory only):', e.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
//  SECTION 6 - ESHOP DECK MANAGEMENT COMMANDS (t2edeck, t2ecoll)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * cmdT2EDeck - Owner-only command to manage the eShop deck.
 * Usage:
 *   t2edeck                    → Show current deck (4x4 image)
 *   t2edeck add <slot> <cardId> <price>  → Add a card to a slot
 *   t2edeck remove <slot>      → Remove a card from a slot
 *   t2edeck price <slot> <price> → Set price for a slot
 *   t2edeck clear              → Clear all slots
 */
async function cmdT2EDeck(senderJid, reply, args, isOwner, isMod, chatId) {
  const p = P();

  if (!isOwner && !isMod) {
    return reply('❌ Only the bot owner or a global mod can manage the eShop deck.');
  }

  const sub = args[0]?.toLowerCase();

  if (sub === 'add') {
    const slot = parseInt(args[1]);
    const cardId = args[2];
    const price = parseInt(args[3]);
    if (isNaN(slot) || !cardId || isNaN(price) || price < 1) {
      return reply(`❌ Usage: \`${p} t2edeck add <slot 1-16> <cardId> <price>\`\nExample: \`${p} t2edeck add 1 roy_mustang_1 50\``);
    }
    const result = await eshopAddCard(slot, cardId, price);
    return reply(result.message);
  }

  // 💡 2026-10-29: mark a slot SOLD / back on sale by hand (e.g. a card bought before the sold-once rule existed)
  if (sub === 'sold' || sub === 'unsold') {
    const slot = parseInt(args[1]);
    const inst = getInst(), entry = inst.eshopDeck[slot - 1];
    if (isNaN(slot) || !entry) return reply(`❌ Usage: \`${p} t2edeck ${sub} <slot 1-16>\` (slot must hold a card)`);
    if (sub === 'sold') { entry.sold = true; entry.soldAt = Date.now(); } else { delete entry.sold; delete entry.soldTo; delete entry.soldAt; }
    await saveEShopDeck();
    return reply(`✅ Slot ${slot} (*${entry.cardName}*) is now ${sub === 'sold' ? '🛑 SOLD' : '🟢 on sale'}.`);
  }

  if (sub === 'remove') {
    const slot = parseInt(args[1]);
    if (isNaN(slot)) {
      return reply(`❌ Usage: \`${p} t2edeck remove <slot 1-16>\``);
    }
    const result = await eshopRemoveCard(slot);
    return reply(result.message);
  }

  if (sub === 'price') {
    const slot = parseInt(args[1]);
    const price = parseInt(args[2]);
    if (isNaN(slot) || isNaN(price) || price < 1) {
      return reply(`❌ Usage: \`${p} t2edeck price <slot 1-16> <price>\`\n💡 Or use \`${p} setprice edeck <slot> <price>\``);
    }
    const result = await eshopSetPrice(slot, price);
    return reply(result.message);
  }

  if (sub === 'clear') {
    const inst = getInst();
    inst.eshopDeck = new Array(16).fill(null);
    await saveEShopDeck();
    return reply('✅ eShop deck cleared. All slots are now empty.');
  }

  // Default: show the current deck (4x4 image)
  const inst = getInst();
  const filledSlots = inst.eshopDeck.filter(e => e !== null).length;
  if (filledSlots === 0) {
    return reply(`📭 *ESHOP DECK - EMPTY*\n\nNo cards in the deck. Add cards with:\n\`${p} t2edeck add <slot 1-16> <cardId> <price>\``);
  }

  // Generate and show the image
  const imageBuffer = await generateEShopDeckImage();
  if (imageBuffer) {
    let caption = `🎨 *ESHOP DECK EDITOR* 🎨\n`;
    caption += `━━━━━━━━━━━━━━━\n`;
    caption += `📦 Filled: ${filledSlots}/16 slots\n\n`;
    caption += `Commands:\n`;
    caption += `➥ \`${p} t2edeck add <slot> <cardId> <price>\`\n`;
    caption += `➥ \`${p} t2edeck remove <slot>\`\n`;
    caption += `➥ \`${p} t2edeck price <slot> <price>\`\n`;
    caption += `➥ \`${p} t2edeck sold|unsold <slot>\`\n`;
    caption += `➥ \`${p} t2edeck clear\``;
    try {
      // 💡 FIX 2026-08-31: `reply` is a plain function - reply._chatId /
      // reply.chatId were always undefined, so sendMessage(undefined)
      // threw and the 4x4 deck editor image was unreachable dead code.
      // Use the chatId passed in from handleCommand.
      return await getInst().sock_ref.sendMessage(chatId, { image: imageBuffer, caption });
    } catch (err) {
      // Fall through to text list
      console.error('[T2EDeck] image send failed:', err.message);
    }
  }

  // Fallback: text list
  let msg = `🎨 *ESHOP DECK* (${filledSlots}/16 filled)\n\n`;
  inst.eshopDeck.forEach((entry, i) => {
    if (entry) {
      msg += `*${i + 1}.* ${entry.cardName} (T${entry.tier}) - 🎫 ${entry.price}\n`;
    } else {
      msg += `*${i + 1}.* _[empty]_\n`;
    }
  });
  msg += `\n💡 \`${p} t2edeck add <slot> <cardId> <price>\` to add`;
  return reply(msg);
}

/**
 * cmdT2EColl - Show the owner's event card collection (all E-tier cards).
 * Anyone can use this - it shows which event cards exist in the database.
 */
async function cmdT2EColl(senderJid, reply, args) {
  const p = P();
  const inst = getInst();
  const eventCards = inst.EVENT_CARDS || [];

  if (eventCards.length === 0) {
    return reply(`📭 No event cards exist in the database yet.\n\nEvent cards are added to cards_data.json by the owner and have tier "E".`);
  }

  // Group by anime
  const byAnime = {};
  eventCards.forEach(c => {
    const anime = c.animeName || 'Unknown';
    if (!byAnime[anime]) byAnime[anime] = [];
    byAnime[anime].push(c);
  });

  let msg = `🎁 ${christmas.head('EVENT CARD COLLECTION', '🎄', '🎁')}\n`;
  msg += `📦 Total: ${eventCards.length} event cards across ${Object.keys(byAnime).length} anime\n\n`;

  Object.entries(byAnime).forEach(([anime, cards]) => {
    msg += `📺 *${anime}* (${cards.length} cards)\n`;
    cards.forEach(c => {
      msg += `  ▫️ ${c.cardName} - \`${c.id}\`\n`;
    });
    msg += `\n`;
  });

  msg += `💡 Use \`${p} info <name> event | <anime>\` to search.`;
  return reply(msg);
}

// 💡 P3 (2026-08-16): Trc - admin remove tokens from a player.
// Usage: .g trc @player <amount>
async function cmdTrc(senderJid, reply, args, m) {
  const p = P();
  const mentioned = getTaggedJid(m); // 💡 FIX 2026-10-08: @mention OR reply/quote
  if (!mentioned) {
    return reply(`❌ Usage: \`${p} trc @player <amount>\`\n💡 Mention the player and specify the token amount to remove.`);
  }
  const targetJid = resolveMentionJid(mentioned); // 💡 FIX 2026-10-08: LID-resolve
  const amount = parseInt(args.find(a => /^\d+$/.test(a)));
  if (isNaN(amount) || amount < 1) {
    return reply(`❌ Invalid amount. Usage: \`${p} trc @player <amount>\``);
  }
  const currentBal = economy.getEventTokens(targetJid); // 💡 47-l2: mod tools work on unregistered holders too
  const toRemove = Math.min(amount, currentBal);
  if (toRemove <= 0) return reply(`❌ That player has 0 tokens.`);
  economy.removeEventTokens(targetJid, toRemove);
  const displayName = economy.getDisplayName(targetJid) || targetJid.split('@')[0];
  return reply(`🎫 *TOKEN REMOVAL*\n\n👤 Player: ${displayName}\n💸 Removed: *${toRemove} tokens*\n💰 Remaining: *${currentBal - toRemove} tokens*`);
}
// 💡 2026-10-30 (Mellow): tok - the add+remove+set counterpart to trc.
// Usage:
//   .j tok @user              -> balance check
//   .j tok @user add 5        -> +5   (aliases: give, grant, "+5", bare "5")
//   .j tok @user remove 3     -> -3, clamped at 0 (aliases: rem, take, sub, "-3")
//   .j tok @user set 10       -> exact balance (aliases: "=", "set +5"/"set -3" diffs too)
// Card-mod gated like trc. Same mention-or-reply targeting, LID-resolved.
async function cmdTok(senderJid, reply, args, m) {
  const p = P();
  const mentioned = getTaggedJid(m); // @mention OR reply/quote - same as trc
  if (!mentioned) {
    return reply(
      `❌ Usage: \`${p} tok @user <add|remove|set> <amount>\`\n` +
      `💡 Examples: \`${p} tok @user add 5\` · \`${p} tok @user remove 2\` · \`${p} tok @user set 10\` · \`${p} tok @user\` (balance check)`
    );
  }
  const targetJid = resolveMentionJid(mentioned);
  const cur = economy.getEventTokens(targetJid);
  const displayName = economy.getDisplayName(targetJid) || targetJid.split('@')[0];

  // Parse action + amount. Accepted shapes:
  //   "add 5" / "5" / "+5" / "give 5"   -> add
  //   "remove 3" / "-3" / "take 3"      -> remove
  //   "set 10" / "=10" / "set +2"       -> set exact balance
  //   no action                         -> balance readout
  let action = null; // 'add' | 'remove' | 'set'
  let amount = null;
  let bareNumber = null;
  for (const a of args) {
    let mm2;
    if ((mm2 = a.match(/^([+=-])(\d+)$/))) {
      if (action === null) action = mm2[1] === '+' ? 'add' : mm2[1] === '-' ? 'remove' : 'set';
      amount = parseInt(mm2[2], 10);
      break;
    }
    if ((mm2 = a.match(/^(add|give|grant|rem|remove|take|sub|set|=)$/i))) {
      const w = mm2[1].toLowerCase();
      action = (w === 'add' || w === 'give' || w === 'grant') ? 'add'
        : (w === 'set' || w === '=') ? 'set' : 'remove';
      continue; // amount arrives in a later arg
    }
    if (/^\d+$/.test(a) && bareNumber === null) bareNumber = parseInt(a, 10);
  }
  if (action === null && bareNumber !== null) action = 'add'; // ".j tok @u 5" = grant 5
  if (amount === null && bareNumber !== null) amount = bareNumber;

  // No actionable pair -> balance readout
  if (action === null || amount === null) {
    return reply(
      `🎫 *TOKEN CHECK*\n\n👤 Player: ${displayName}\n💰 Tokens: *${cur}*\n\n` +
      `💡 \`${p} tok @user add|remove|set <amount>\` to change them.`
    );
  }

  let ok = false;
  let delta = 0;
  if (action === 'add') {
    if (amount < 1) return reply(`❌ Amount must be a whole number ≥ 1 for add.`);
    ok = economy.addEventTokens(targetJid, amount);
    delta = amount;
  } else if (action === 'remove') {
    if (amount < 1) return reply(`❌ Amount must be a whole number ≥ 1 for remove.`);
    const toRemove = Math.min(amount, cur); // graceful clamp, same UX as trc
    if (toRemove <= 0) return reply(`❌ ${displayName} has *0 tokens* — nothing to remove.`);
    ok = economy.removeEventTokens(targetJid, toRemove);
    delta = -toRemove;
  } else { // set (0 allowed; positive/negative diff applied atomically here)
    const diff = amount - cur;
    if (diff > 0) ok = economy.addEventTokens(targetJid, diff);
    else if (diff < 0) ok = economy.removeEventTokens(targetJid, -diff);
    else ok = true;
    delta = diff;
  }
  if (!ok) return reply(`❌ Failed to update tokens for ${displayName}.`);
  const newBal = economy.getEventTokens(targetJid);
  const verb = action === 'add' ? '➕ Added' : action === 'remove' ? '➖ Removed' : '🎯 Set';
  const deltaTxt = delta === 0 ? '±0' : (delta > 0 ? `+${delta}` : `${delta}`);
  return reply(
    `🎫 *TOKEN ADJUSTMENT*\n\n` +
    `👤 Player: ${displayName}\n` +
    `${verb}: *${deltaTxt} tokens*\n` +
    `💰 Balance: *${cur} → ${newBal}*`
  );
}

// 💡 P3 (2026-08-16): Ci - admin card lookup, count of players holding a card.
// Usage: .g Ci "Edward Elric" | 5
async function cmdCi(senderJid, reply, args) {
  const p = P();
  const fullQuery = args.join(' ').trim();
  if (!fullQuery || !fullQuery.includes('|')) {
    return reply(`❌ Usage: \`${p} Ci "<card name>" | <tier>\`\n💡 Example: \`${p} Ci "Edward Elric" | 5\``);
  }
  const [namePart, tierPart] = fullQuery.split('|').map(s => s.trim());
  // 💡 OWNER BRIEF 2026-10-09 §1: strip quote characters from the name part —
  // `.j ci "Olivier Armstrong" | 5` used to search the LITERAL `"olivier
  // armstrong"` (quotes included) and always miss.
  const nameClean = String(namePart || '').replace(/["'`\u2018\u2019\u201C\u201D]/g, ' ').trim();
  const tier = String(tierPart || '').trim().toUpperCase() === 'S'
      ? 'S'
      : parseInt(tierPart, 10);
  const tierOk = tier === 'S' || (!isNaN(tier) && tier >= 1 && tier <= 7);
  if (!tierOk) {
    return reply(`❌ Invalid tier. Use a number 1-7 or S.`);
  }
  if (!nameClean) {
    return reply(`❌ No card name given. Usage: \`${p} Ci "<card name>" | <tier>\``);
  }
  // Token-AND matching (owner brief §1) — same resilience as info/cs, plus
  // the 2026-08-31 string-tier compare (see note below).
  const tokens = _nameTokens(nameClean);
  const cardIndex = CARD_INDEX();
  const matchingCards = Object.values(cardIndex).filter(c =>
    _cardMatchesTokens(c, tokens, true) && String(c.tier) === String(tier)
  ).sort((a, b) =>
    _cardRelevance(a, tokens) - _cardRelevance(b, tokens) ||
    String(a.id).localeCompare(String(b.id)));
  if (!matchingCards.length) {
    return reply(`❌ No card found matching "${nameClean}" in Tier ${tier}.`);
  }
  const card = matchingCards[0];
  // Count how many players hold this card
  const holders = await UserCard.find({ cardId: card.id }).distinct('userId');
  const totalCopies = await UserCard.countDocuments({ cardId: card.id });
  return reply(
    `🔍 ${christmas.head('CARD LOOKUP')}\n\n` +
    `🎴 Card: *${card.cardName}* (T${tier})\n` +
    `🆔 ID: \`${card.id}\`\n` +
    `👥 Players holding: *${holders.length}*\n` +
    `📦 Total copies: *${totalCopies}*\n\n` +
    `💡 Use \`${p} info ${card.id}\` for full card details.`
  );
}

// 💡 OWNER BRIEF 2026-10-09 §1: `.j series` — search the GLOBAL card database
// for every card in a series (NOT user-owned), grouped by tier, each entry
// showing the card name + maker (creator) instead of collection numbers.
// Paginated: `.j series <name> [--page n]`.
async function cmdSeries(reply, args = [], perms = {}) {
  const canViewEvents = perms.isOwner || perms.isCardMod;
  const p = P();
  let page = 1;
  const pageIdx = args.findIndex(a => a === '--page' || a === '-p');
  if (pageIdx !== -1 && args[pageIdx + 1]) {
    page = parseInt(args[pageIdx + 1]) || 1;
    args.splice(pageIdx, 2);
  }
  const rawName = args.join(' ').trim();
  const tokens = _nameTokens(rawName);
  if (!tokens.length) {
    return sendUsage(reply, `${p} series`, `${p} series <series name> [--page n]`, `${p} series fullmetal alchemist`);
  }
  let cards = ALL_CARDS().filter(c =>
    tokens.every(t => String(c.animeName || '').toLowerCase().includes(t))
  );
  // 💡 consistent with cs: event (E-tier) cards hidden from non-mods
  if (!canViewEvents) cards = cards.filter(c => !isEventCard(c));
  if (!cards.length) {
    return reply(`🔍 *NO SERIES FOUND*\n\n📚 ⟢ No cards whose series matches _"${rawName}"_\n\n💡 ⟢ Try a partial name, e.g. \`${p} series fullmetal\``);
  }
  // most frequent series name is the display title
  const counts = {};
  cards.forEach(c => { const a = c.animeName || 'Unknown'; counts[a] = (counts[a] || 0) + 1; });
  const seriesName = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const tierOrder = { '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, 'S': 7, 'E': 8 };
  cards.sort((a, b) =>
    (tierOrder[String(a.tier)] || 9) - (tierOrder[String(b.tier)] || 9) ||
    String(a.cardName).localeCompare(String(b.cardName)) ||
    String(a.id).localeCompare(String(b.id)));
  const byTier = {};
  cards.forEach(c => { byTier[c.tier] = (byTier[c.tier] || 0) + 1; });
  const tierLine = Object.keys(byTier)
    .sort((a, b) => (tierOrder[a] || 9) - (tierOrder[b] || 9))
    .map(t => `T${t}×${byTier[t]}`).join(' · ');
  const pageSize = 15;
  const totalPages = Math.max(1, Math.ceil(cards.length / pageSize));
  if (page > totalPages) page = totalPages;
  const start = (page - 1) * pageSize;
  const chunk = cards.slice(start, start + pageSize);
  let msg = `📚 *${seriesName}*\n`;
  msg += `📦 ${cards.length} cards · ${tierLine}\n`;
  msg += `📖 Page: ${page} / ${totalPages}\n\n`;
  chunk.forEach(c => {
    msg += `▫️ *${c.cardName}* (T${c.tier})\n   ➥ Maker: _${c.creator || 'Unknown'}_ | ID: \`${c.id}\`\n`;
  });
  if (totalPages > 1) {
    msg += `\n💡 Use \`${p} series ${rawName} --page ${page < totalPages ? page + 1 : 1}\` for more.`;
  }
  return reply(msg);
}

// 💡 P3 (2026-08-16): EndAuction - owner manually closes an auction early.
// Usage: .g endauction (closes the oldest active auction)
//        .g endauction <cardId> (closes auction for a specific card)
// 💡 FIX 2026-08-31: previously this marked the auction 'sold' + announced a
// winner but NEVER transferred the card or the Zeni (the suggested `.g
// transfer` is a money-only command). Now it runs the SAME settlement path
// as the automatic sweeper (settleAuction): bidder pays, seller gets 90%,
// card transfers to the winner.
// ═══ 💡 OWNER BRIEF 2026-10-31: per-series views of the player's OWN
// collection — 2 new commands. `.j series` stays the GLOBAL catalog search
// (2026-10-09 brief), these are the personal counterparts:
//   `.j myseries`            every series you own + card counts (+ kinds + best tier)
//   `.j myseries <name>`     drill-down (delegates to scoll)
//   `.j scoll <name>`        your individual cards of one series (copies, tier,
//                            Coll # / deck # per row — numbers the player can
//                            actually use; IDs only as fallback)
// Counts cover ALL owned UserCards — deck + market listings included.

const _MY_TIER_ORDER = { '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, 'S': 7, 'E': 8 };

async function _myOwnedCards(senderJid) {
  const owned = await UserCard.find({ ...(await ownerOf(senderJid)) })
    .sort({ createdAt: 1, _id: 1 }).lean();
  // orphans (cardId no longer in the catalog) are invisible in every other
  // collection view — drop them here too so counts stay usable
  return owned.filter(o => CARD_INDEX()[o.cardId]);
}

function _stripPageFlag(args) {
  const pageIdx = args.findIndex(a => a === '--page' || a === '-p');
  if (pageIdx !== -1 && args[pageIdx + 1]) {
    const page = parseInt(args[pageIdx + 1]) || 1;
    args.splice(pageIdx, 2);
    return page;
  }
  return 1;
}

async function cmdMySeries(senderJid, reply, args = []) {
  const p = P();
  const page = _stripPageFlag(args);
  const rawName = args.join(' ').trim();
  if (rawName) return cmdSeriesColl(senderJid, reply, args);
  const owned = await _myOwnedCards(senderJid);
  if (!owned.length) {
    return reply(`📦 *YOUR SERIES*\n\n📚 ⟢ You don't own any cards yet.\n\n💡 ⟢ Claim spawns first — try \`${p} cards\`.`);
  }
  const bySeries = {};
  for (const o of owned) {
    const def = CARD_INDEX()[o.cardId];
    const s = String(def.animeName || 'Unknown');
    if (!bySeries[s]) bySeries[s] = { count: 0, kinds: new Set(), best: '', bestRank: 0 };
    const e = bySeries[s];
    e.count++;
    e.kinds.add(o.cardId);
    const rank = _MY_TIER_ORDER[String(def.tier)] || 0;
    if (rank > e.bestRank) { e.bestRank = rank; e.best = String(def.tier); }
  }
  const rows = Object.entries(bySeries).sort((a, b) =>
    b[1].count - a[1].count || a[0].localeCompare(b[0]));
  const pageSize = 15;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const cur = Math.min(page, totalPages);
  const start = (cur - 1) * pageSize;
  let msg = `📚 *YOUR SERIES* — ${rows.length} series · ${owned.length} cards\n`;
  msg += `📖 Page: ${cur} / ${totalPages}\n\n`;
  rows.slice(start, start + pageSize).forEach(([name, e]) => {
    msg += `▫️ *${name}* — ${e.count} cards · ${e.kinds.size} kinds · best ${TIER_STARS[e.best] || ('T' + e.best)}\n`;
  });
  if (totalPages > 1) {
    msg += `\n💡 Use \`${p} myseries --page ${cur < totalPages ? cur + 1 : 1}\` for more.`;
  }
  msg += `\n💡 \`${p} myseries <series name>\` or \`${p} scoll <series name>\` shows the cards YOU own of it.`;
  return reply(msg);
}

async function cmdSeriesColl(senderJid, reply, args = []) {
  const p = P();
  const page = _stripPageFlag(args);
  const rawName = args.join(' ').trim();
  if (!rawName) return cmdMySeries(senderJid, reply, []);
  const tokens = _nameTokens(rawName);
  if (!tokens.length) {
    return reply(`🔍 *SERIES COLLECTION*\n\n💡 ⟢ Usage: \`${p} scoll <series name>\`\n➥ e.g. \`${p} scoll one piece\``);
  }
  const owned = await _myOwnedCards(senderJid);
  if (!owned.length) {
    return reply(`📦 *SERIES COLLECTION*\n\n📚 ⟢ You don't own any cards yet.\n\n💡 ⟢ Claim spawns first — try \`${p} cards\`.`);
  }
  const hits = owned.filter(o => {
    const def = CARD_INDEX()[o.cardId];
    return tokens.every(t => String(def.animeName || '').toLowerCase().includes(t));
  });
  if (!hits.length) {
    const names = new Set();
    owned.forEach(o => {
      const a = String(CARD_INDEX()[o.cardId].animeName || '');
      if (a && tokens.some(t => a.toLowerCase().includes(t))) names.add(a);
    });
    let msg = `🔍 *NO MATCH IN YOUR COLLECTION*\n\n📚 ⟢ You own no cards of a series matching _"${rawName}"_\n`;
    if (names.size) msg += `\n💡 ⟢ Closest series you DO own: ${[...names].slice(0, 3).map(n => `*${n}*`).join(' · ')}\n`;
    msg += `\n➤ \`${p} myseries\` lists every series you have.`;
    return reply(msg);
  }
  const counts = {};
  hits.forEach(o => { const a = CARD_INDEX()[o.cardId].animeName || 'Unknown'; counts[a] = (counts[a] || 0) + 1; });
  const seriesName = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  // 💡 OWNER FEEDBACK 2026-10-31 (".j scoll dragon ball, instead of the ids
  // just name the coll number or deck number"): rows carry the numbers the
  // player can actually USE — Coll #N feeds `.j coll <#>` (the SAME canonical
  // numbering), Main #slot feeds the main deck, custom decks print <name>
  // #slot. IDs stay only as a fallback for copies with no number.
  const collNum = new Map();
  (await getNumberedCollection(senderJid)).forEach((uc, i) => collNum.set(String(uc._id), i + 1));
  const byCard = new Map();
  for (const o of hits) {
    if (!byCard.has(o.cardId)) byCard.set(o.cardId, { def: CARD_INDEX()[o.cardId], copies: 0, deck: 0, market: 0, collNums: [], mainSlots: [], custom: [], listed: 0 });
    const e = byCard.get(o.cardId);
    e.copies++;
    if (o.inMainDeck) { e.deck++; e.mainSlots.push(o.mainDeckSlot); }
    else if (o.inCustomDeck) { e.deck++; e.custom.push({ name: String(o.customDeckName || 'deck'), slot: o.customDeckSlot }); }
    else if (o.forSale) { e.market++; e.listed++; }
    else {
      const n = collNum.get(String(o._id));
      if (n) e.collNums.push(n); else e.listed++; // unnumbered coll copy: rare race — keep the row actionable
    }
  }
  const cards = [...byCard.values()];
  cards.sort((a, b) =>
    (_MY_TIER_ORDER[String(a.def.tier)] || 9) - (_MY_TIER_ORDER[String(b.def.tier)] || 9) ||
    String(a.def.cardName).localeCompare(String(b.def.cardName)) ||
    String(a.def.id).localeCompare(String(b.def.id)));
  const byTier = {};
  cards.forEach(c => { byTier[c.def.tier] = (byTier[c.def.tier] || 0) + 1; });
  const tierLine = Object.keys(byTier)
    .sort((a, b) => (_MY_TIER_ORDER[a] || 9) - (_MY_TIER_ORDER[b] || 9))
    .map(t => `T${t}×${byTier[t]}`).join(' · ');
  const totalDeck = cards.reduce((n, c) => n + c.deck, 0);
  const totalMarket = cards.reduce((n, c) => n + c.market, 0);
  const pageSize = 15;
  const totalPages = Math.max(1, Math.ceil(cards.length / pageSize));
  const cur = Math.min(page, totalPages);
  const start = (cur - 1) * pageSize;
  let msg = `🗃️ *${seriesName}* — YOUR CARDS\n`;
  msg += `📦 ${hits.length} copies · ${cards.length} kinds · ${tierLine}\n`;
  msg += `📍 ${hits.length - totalDeck - totalMarket} in coll`;
  if (totalDeck) msg += ` · ${totalDeck} in decks 🎴`;
  if (totalMarket) msg += ` · ${totalMarket} listed 💰`;
  msg += `\n📖 Page: ${cur} / ${totalPages}\n\n`;
  const fmtNums = (arr, cap) => arr.slice(0, cap).map(n => `#${n}`).join(', ') + (arr.length > cap ? ` +${arr.length - cap}` : '');
  cards.slice(start, start + pageSize).forEach(c => {
    const allColl = c.deck + c.market === 0;
    const mixed = c.deck > 0 && c.market > 0;
    const locTag = allColl ? '' : (mixed ? ' 🧩' : (c.market ? ' 💰' : ' 🎴'));
    const loc = [];
    if (c.collNums.length) loc.push('Coll ' + fmtNums(c.collNums.sort((a, b) => a - b), 4));
    if (c.mainSlots.length) loc.push('Main ' + fmtNums(c.mainSlots.sort((a, b) => a - b), 12));
    if (c.custom.length) loc.push('CD ' + c.custom.slice(0, 2).map(x => `${x.name.slice(0, 12)} #${x.slot}`).join(', ') + (c.custom.length > 2 ? ` +${c.custom.length - 2}` : ''));
    if (c.listed) loc.push(`${c.listed} listed 💰`);
    msg += `▫️ *${c.def.cardName}* ${TIER_STARS[String(c.def.tier)] || ''}${locTag} ×${c.copies}\n   ➥ ${loc.length ? loc.join(' · ') : `ID: \`${c.def.id}\``}\n`;
  });
  if (totalPages > 1) {
    msg += `\n💡 Use \`${p} scoll ${rawName} --page ${cur < totalPages ? cur + 1 : 1}\` for more.`;
  }
  msg += `\n💡 \`${p} coll <#>\` opens a card · \`${p} deck\` views the main deck · \`${p} myseries\` back to the list.`;
  return reply(msg);
}

async function cmdEndAuction(senderJid, reply, chatId, args = []) {
  const p = P();
  // Auctions are stored in CardMarket with type: 'auction', status: 'active'
  // (NOT a separate CardAuction model - that was a bug in the original impl)
  const query = { type: 'auction', status: 'active' };
  const cardIdArg = args[0];
  if (cardIdArg) query.cardId = cardIdArg;

  const auction = await CardMarket.findOne(query).sort({ auctionEndsAt: 1 });
  if (!auction) return reply('❌ No active auction found.');

  // Find highest bid
  const sortedBids = [...(auction.bids || [])].sort((a, b) => b.amount - a.amount);
  const winner = sortedBids[0];
  if (winner) {
    auction.highBidderId = winner.bidderId;
    auction.currentBid = winner.amount;
  }

  // Atomically claim the auction so the sweeper can't double-settle it,
  // then run the shared settlement (money + card transfer).
  const claimed = await CardMarket.findOneAndUpdate(
    { _id: auction._id, status: 'active' },
    { $set: { status: 'pending' } },
    { new: true }
  );
  if (!claimed) return reply('❌ This auction was already closed.');

  let result;
  try {
    result = await settleAuction(auction);
  } catch (err) {
    console.error('[EndAuction] settlement error:', err);
    try { await CardMarket.updateOne({ _id: auction._id, status: 'pending' }, { $set: { status: 'active' } }); } catch (_) {}
    return reply('❌ Failed to end auction - it remains active.');
  }

  const card = CARD_INDEX()[auction.cardId];
  const cardName = card?.cardName || auction.cardId || 'Unknown card';

  if (winner) {
    const winnerName = economy.getDisplayName(winner.bidderId) || winner.bidderId.split('@')[0];
    if (result.outcome === 'payment_failed') {
      return reply(
        `🔨 *AUCTION VOIDED*\n\n` +
        `🎴 Card: *${cardName}*\n` +
        `🏆 Winner: ${winnerName} could not pay ${ZENI()}${winner.amount.toLocaleString()}.\n\n` +
        `The card has been returned to the seller.`
      );
    }
    if (result.outcome === 'seller_credit_failed') {
      return reply(
        `🔨 *AUCTION VOIDED*\n\n` +
        `🎴 Card: *${cardName}*\n\n` +
        `The seller could not be credited - the winner was refunded and the card returned to the seller.`
      );
    }
    return reply(
      `🔨 *AUCTION ENDED - SOLD!*\n\n` +
      `🎴 Card: *${cardName}*\n` +
      `🏆 Winner: ${winnerName}\n` +
      `💰 Final bid: *${winner.amount.toLocaleString()} Zeni*\n\n` +
      `✅ Card transferred to the winner.\n✅ Seller paid *${ZENI()}${Math.floor(winner.amount * 0.9).toLocaleString()}* (after 10% tax).`
    );
  }
  return reply(`🔨 *AUCTION ENDED*\n\nNo bids were placed. The auction for *${cardName}* has been closed and the card returned to the seller.`);
}


// 🏅 .j lbranks [@user] - on how many card leaderboards is someone 1st / 2nd / 3rd? (owner 2026-10-31)
// Boards = overall + tiers 1-7 (the same ones `cardlb` shows). Rank = 1 + people with strictly MORE cards (ties share a place).
async function cmdLBRanks(senderJid, reply, args, m) {
  const p = P();
  const ctx = m?.message?.extendedTextMessage?.contextInfo || {};
  const target = (ctx.mentionedJid && ctx.mentionedJid[0]) || ctx.participant || senderJid;
  const variants = new Set(await cardOwnerVariants(target));
  variants.add(target);
  const pairs = await UserCard.aggregate([{ $group: { _id: { userId: '$userId', cardId: '$cardId' }, copies: { $sum: 1 } } }]);
  const idx = CARD_INDEX();
  const boards = { overall: new Map() };
  for (let t = 1; t <= 7; t++) boards[t] = new Map();
  for (const pair of pairs) {
    const card = idx[pair._id.cardId]; if (!card) continue;
    const u = pair._id.userId, n = pair.copies;
    boards.overall.set(u, (boards.overall.get(u) || 0) + n);
    const tb = boards[String(card.tier)]; if (tb) tb.set(u, (tb.get(u) || 0) + n);
  }
  const place = { 1: [], 2: [], 3: [] }, other = [];
  for (const [key, map] of Object.entries(boards)) {
    let mine = 0; for (const v of variants) mine += map.get(v) || 0;
    if (!mine) continue;
    let ahead = 0; for (const [u, n] of map) { if (!variants.has(u) && n > mine) ahead++; }
    const rank = ahead + 1;
    const label = key === 'overall' ? 'Overall' : `Tier ${key}`;
    if (rank <= 3) place[rank].push(`${label} (${mine})`); else other.push({ label, rank, mine });
  }
  const name = economy.getDisplayName(target) || String(target).split('@')[0];
  let msg = `🏅 *Card Leaderboard Standing - ${name}*\n\n`;
  const total = place[1].length + place[2].length + place[3].length;
  msg += `🥇 *1st place:* ${place[1].length ? place[1].length + ' - ' + place[1].join(', ') : '0'}\n`;
  msg += `🥈 *2nd place:* ${place[2].length ? place[2].length + ' - ' + place[2].join(', ') : '0'}\n`;
  msg += `🥉 *3rd place:* ${place[3].length ? place[3].length + ' - ' + place[3].join(', ') : '0'}\n`;
  if (other.length) msg += `\n📊 *Elsewhere:* ${other.sort((a, b) => a.rank - b.rank).slice(0, 6).map((o) => `${o.label} #${o.rank}`).join(' | ')}`;
  if (!total && !other.length) msg += `\n_No cards yet - nothing to rank._`;
  msg += `\n\n💡 \`${p} cardlb [tier 1-7]\` shows who is on top of each board.`;
  return reply(msg);
}

// 💡 P3 (2026-08-16): CardLB - card leaderboard (overall + per-tier).
// Usage: .g cardlb          (overall top 10)
//        .g cardlb 5        (tier 5 top 10)
//        .g cardlb --t3     (tier 3 top 10)
async function cmdCardLB(senderJid, reply, args) {
  const p = P();
  let tier = null;
  if (args.length > 0) {
    const arg = args[0].replace('--t', '').replace('t', '');
    const parsed = parseInt(arg);
    if (!isNaN(parsed) && parsed >= 1 && parsed <= 7) tier = parsed;
  }

  // Aggregate: count cards per player, optionally filtered by tier
  // 💡 FIX 2026-08-31: the old pipeline used $lookup from a 'cards' Mongo
  // collection that DOESN'T EXIST (card data lives in cards_data.json) -
  // $unwind dropped every doc and cardlb always returned empty. Now we
  // aggregate per-(user,card) copy counts in Mongo and join tier data from
  // the in-memory CARD_INDEX in JS.
  const pairs = await UserCard.aggregate([
    { $group: { _id: { userId: '$userId', cardId: '$cardId' }, copies: { $sum: 1 } } }
  ]);
  const idx = CARD_INDEX();
  const totals = new Map(); // userId -> count
  for (const pair of pairs) {
    const card = idx[pair._id.cardId];
    if (!card) continue;
    if (tier && String(card.tier) !== String(tier)) continue;
    totals.set(pair._id.userId, (totals.get(pair._id.userId) || 0) + pair.copies);
  }
  const results = [...totals.entries()]
    .map(([_id, count]) => ({ _id, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
  if (!results.length) return reply('📭 No cards found for this leaderboard.');

  const title = tier ? `Tier ${tier} Card Leaderboard` : 'Overall Card Leaderboard';
  let msg = `🏆 *${title}* 🏆\n\n`;
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const name = economy.getDisplayName(r._id) || r._id.split('@')[0];
    const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
    msg += `${medal} ${name} - *${r.count} cards*\n`;
  }
  msg += `\n💡 Use \`${p} cardlb <tier 1-7>\` for per-tier leaderboards.`;
  return reply(msg);
}

// ═══════════════════════════════════════════════════════════════════════════
//  SECTION 8 - MOD MAINTENANCE COMMANDS (2026-10-08 requirements doc
//  §1/§11 global token reset, §12 super RC, §5 token leaderboard)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * cmdTokenReset - §1/§11: wipe ALL event tokens from ALL users at once.
 * Card-mod exclusive. Two-step (preview → confirm) to prevent accidents:
 *   .j tokenreset          → preview how many holders / tokens will be wiped
 *   .j tokenreset confirm  → execute the global wipe
 */
async function cmdTokenReset(senderJid, reply, args = []) {
  const p = P();
  const confirm = args[0]?.toLowerCase() === 'confirm';
  if (!confirm) {
    const holders = await User.countDocuments({ eventTokens: { $gt: 0 } });
    const agg = await User.aggregate([
      { $match: { eventTokens: { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: '$eventTokens' } } },
    ]);
    const total = agg[0]?.total || 0;
    return reply(
      `⚠️  *GLOBAL TOKEN RESET*\n\n` +
      `🆔 ⟢ *Scope:* _All players, all event tokens_\n` +
      `👥 ⟢ *Holders:* _${holders}_\n` +
      `🎫 ⟢ *In circulation:* _${total}_\n\n` +
      `⚠️ ⟢ _This cannot be undone._\n` +
      `➡️ ⟢ _Run \`${p} tokenreset confirm\` to execute._`
    );
  }
  // 💡 economy keeps users cached in memory with scheduled saves - a bare
  // User.updateMany would be resurrected by the next pending save. Use the
  // economy-level reset that clears BOTH the cache and the DB layer.
  const memoryHolders = await economy.resetAllTokens();
  // Reset the hidden per-user command counters too so progression restarts clean.
  // 💡 47-l2: persist fns now MERGE per-key (cross-bot safety) and no-op on an
  // empty map — so an explicit doc wipe is required to actually clear them.
  getInst().tokenCmdCounters.clear();
  getInst().tokenSpawnCounters.clear();
  await System.updateOne({ key: TOKEN_CMD_COUNTER_KEY }, { $set: { value: {} } });
  await System.updateOne({ key: TOKEN_SPAWN_COUNTER_KEY }, { $set: { value: {} } });
  console.log(`[CardSystem][${botConfig.getBotId()}] GLOBAL TOKEN RESET by ${senderJid}: ${memoryHolders} memory holders wiped`);
  return reply(
    `🧹  *GLOBAL TOKEN RESET DONE*\n\n` +
    `👥 ⟢ *Users wiped:* _${memoryHolders}_\n` +
    `🎫 ⟢ _All event tokens set to 0_\n` +
    `🔄 ⟢ _Token progression counters reset_`
  );
}

/**
 * cmdSuperRc - §12: "Super RC" - wipe a user's ENTIRE card collection.
 * Card-mod exclusive. Two-step (preview → confirm) to prevent accidents:
 *   .j src @user          → preview what will be deleted
 *   .j src @user confirm  → execute the wipe
 * Cleans up: UserCards, custom decks, active market listings/auctions.
 *
 * 💡 TASK 15C (owner 2026-10-21: "removes all of someone's cards and make a
 * back up of his so that you can place it back"): BEFORE deleting, the full
 * collection (across ALL owner identity forms — Task 15 ownerOf merge) is
 * snapshotted into the cardBackups collection with original _ids/userIds
 * preserved. Restore any wipe with `.j unsrc @user`. The chat reply stays
 * dramatic on purpose (owner's prank tooling); the backup id goes to the
 * console log so the operator always has the recovery handle.
 */
async function cmdSuperRc(senderJid, reply, args = [], m = {}) {
  const p = P();
  const mentioned = resolveMentionJid(getTaggedJid(m)); // 💡 FIX 2026-10-08: @mention OR reply/quote + LID-resolve (destructive cmd must hit the DB identity)
  if (!mentioned) {
    return reply(`❌  *SUPER RC*\n\n⌨️ ⟢ *Usage:* _\`${p} src @user\` to preview_\n🧭 ⟢ _\`${p} src @user confirm\` to wipe their ENTIRE collection_`);
  }
  const confirm = args.map(a => a.toLowerCase()).includes('confirm');

  // 💡 TASK 15: wipe across ALL identity forms so a split collection can't
  // survive on a second jid form (phone vs @lid).
  const ownerFilter = await ownerOf(mentioned);
  const variants = await cardOwnerVariants(mentioned);
  const totalCards = await UserCard.countDocuments(ownerFilter);
  const deckCount = await CardDeck.countDocuments(ownerFilter);
  const activeListings = await CardMarket.countDocuments({ sellerId: { $in: variants }, status: 'active' });

  if (totalCards === 0 && deckCount === 0 && activeListings === 0) {
    return reply(`📭  *NOTHING TO WIPE*\n\n👤 ⟢ _@${economy.getDisplayName(mentioned)} has no cards, decks, or market listings_`, { mentions: [mentioned] });
  }

  if (!confirm) {
    return reply(
      `⚠️  *SUPER RC - COLLECTION WIPE*\n\n` +
      `👤 ⟢ *Target:* _@${economy.getDisplayName(mentioned)}_\n` +
      `🃏 ⟢ *Cards to delete:* _${totalCards}_\n` +
      `📚 ⟢ *Decks to delete:* _${deckCount}_\n` +
      `🏪 ⟢ *Listings to cancel:* _${activeListings}_\n\n` +
      `⚠️ ⟢ _Permanent. This cannot be undone._\n` +
      `➡️ ⟢ _Run \`${p} src @user confirm\` to execute._`,
      { mentions: [mentioned] }
    );
  }

  // 💡 TASK 15C: snapshot EVERYTHING before touching a single row — original
  // _ids and per-row userIds preserved, so the restore is byte-identical.
  const backupRows = totalCards > 0 ? await UserCard.find(ownerFilter).lean() : [];
  let backupId = null;
  try {
    const backupDoc = await CardBackup.create({
      targetJid: mentioned,
      variants,
      cardCount: backupRows.length,
      deckCount,
      rows: backupRows,
      wipedBy: senderJid,
    });
    backupId = String(backupDoc._id);
  } catch (e) {
    // A failed backup must NEVER let a wipe proceed blind — abort loudly.
    console.log(`[CardSystem][${botConfig.getBotId()}] SUPER RC ABORT for ${mentioned}: backup failed: ${e.message}`);
    return reply(`❌  *SUPER RC ABORTED*\n\n🛡️ ⟢ _Backup snapshot failed — refusing to wipe without a recovery path._`);
  }

  // Cancel the user's active market listings/auctions first so nothing
  // sells a card that is about to be deleted.
  await CardMarket.updateMany(
    { sellerId: { $in: variants }, status: 'active' },
    { $set: { status: 'cancelled', completedAt: new Date() } }
  );
  // Delete all decks, then all cards (across every identity form).
  await CardDeck.deleteMany(ownerFilter);
  const deleted = await UserCard.deleteMany(ownerFilter);
  await cardAudit('super_rc_wipe', null, { actor: senderJid, chatId: m && m.key && m.key.remoteJid, note: `wiped ${deleted.deletedCount} cards from ${mentioned} (variants: ${variants.join(', ')}) | BACKUP ${backupId} (${backupRows.length} rows)` });

  console.log(`[CardSystem][${botConfig.getBotId()}] SUPER RC by ${senderJid}: wiped ${deleted.deletedCount} cards from ${mentioned} (variants: ${variants.join(', ')}) | BACKUP ${backupId} (${backupRows.length} rows) — restore with .j unsrc`);
  return reply(
    `🧹  *SUPER RC EXECUTED*\n\n` +
    `👤 ⟢ *Target:* _@${economy.getDisplayName(mentioned)}_\n` +
    `🗑️ ⟢ *Cards deleted:* _${deleted.deletedCount}_\n` +
    `📚 ⟢ *Decks deleted:* _${deckCount}_\n` +
    `🏪 ⟢ *Listings cancelled:* _${activeListings}_\n\n` +
    `📦 ⟢ _The user's collection has been completely wiped._`,
    { mentions: [mentioned] }
  );
}

/**
 * cmdRestoreCards - 💡 TASK 15C: undo a Super RC wipe. Card-mod exclusive.
 *   .j unsrc @user  → re-inserts the most recent unrestored backup for that
 * player (matched across ALL identity forms). Rows go back with their
 * original _ids/userIds; anything that already exists (duplicate _id, e.g. a
 * card re-gained since the wipe) is skipped without breaking the batch.
 */
async function cmdRestoreCards(senderJid, reply, args = [], m = {}) {
  const p = P();
  const mentioned = resolveMentionJid(getTaggedJid(m));
  if (!mentioned) {
    return reply(`♻️  *RESTORE CARDS*\n\n⌨️ ⟢ *Usage:* _\`${p} unsrc @user\` — puts back their last wiped collection_`);
  }

  const variants = await cardOwnerVariants(mentioned);
  const backup = await CardBackup.findOne({ variants: { $in: variants }, restoredAt: null }).sort({ createdAt: -1 });
  if (!backup) {
    return reply(`📭  *NO BACKUP FOUND*\n\n👤 ⟢ _@${economy.getDisplayName(mentioned)} has no unrestored wipe backups._`, { mentions: [mentioned] });
  }

  let inserted = 0;
  let skipped = 0;
  if (backup.rows && backup.rows.length) {
    try {
      const res = await UserCard.insertMany(backup.rows, { ordered: false });
      inserted = (res && res.length) || 0;
    } catch (e) {
      // ordered:false — partial success lands in e.insertedDocs, dupes in e.writeErrors
      inserted = (e && e.insertedDocs && e.insertedDocs.length) || 0;
      skipped = (e && e.writeErrors && e.writeErrors.length) || 0;
    }
  }
  skipped = (backup.rows ? backup.rows.length : 0) - inserted;

  backup.restoredAt = new Date();
  backup.restoredBy = senderJid;
  await backup.save();

  console.log(`[CardSystem][${botConfig.getBotId()}] RESTORE by ${senderJid}: backup ${backup._id} → re-inserted ${inserted} cards for ${mentioned} (skipped ${skipped} already-present)`);
  return reply(
    `♻️  *COLLECTION RESTORED*\n\n` +
    `👤 ⟢ *Target:* _@${economy.getDisplayName(mentioned)}_\n` +
    `🃏 ⟢ *Cards put back:* _${inserted}_\n` +
    `🔁 ⟢ *Already present (skipped):* _${Math.max(skipped, 0)}_\n` +
    `🕐 ⟢ *Wiped on:* _${backup.createdAt ? backup.createdAt.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : 'unknown'}_`,
    { mentions: [mentioned] }
  );
}

// 💡 HIDDEN SETS (2026-10-25, Mellow): per-group toggle for hidden card sets.
//   .j hiddenset                  -> status for this chat (public view)
//   .j hiddenset list             -> same, all sets + counts
//   .j hiddenset <set> on|off     -> toggle for THIS group (card-mod only,
//                                    enforced at the dispatch switch)
// Toggle state is per group chat, persisted in System key card_hidden_sets.
// OFF (default): the set never spawns, never appears in search/series/ID
// lookups, nothing card-related. ON: the set joins this chat's normal pool.
// Cards still marked artPending stay invisible even when ON (no broken renders).
async function cmdHiddenSet(senderJid, reply, args = [], m = {}) {
  const p = P();
  const inst = getInst();
  const chatId = (m && m.key && m.key.remoteJid) || senderJid;
  const idx = inst.HIDDEN_SET_INDEX || {};
  const setNames = Object.keys(idx);

  if (!args.length || String(args[0]).toLowerCase() === 'list') {
    const enabled = inst.hiddenSetChats.get(chatId) || new Set();
    let msg = `🫥 *HIDDEN CARD SETS*\n\n`;
    if (!setNames.length) {
      msg += `📭 _No hidden sets are loaded in the catalog yet._\n`;
    }
    for (const s of setNames) {
      const on = enabled.has(s);
      msg += `${on ? '✅' : '⛔'} *${s}* — ${idx[s].length} card${idx[s].length === 1 ? '' : 's'} — _${on ? 'ON in this chat' : 'off in this chat'}_\n`;
    }
    msg += `\n⌨️ ⟢ _Usage:_ \`${p} hiddenset <set> on|off\`\n🧭 ⟢ _Off means no spawns and nothing in search or any card command. On means the set joins this chat's normal pool._\n🏷️ ⟢ _Per chat: turning it on here never affects other groups._`;
    return reply(msg);
  }

  const setName = String(args[0]).toLowerCase();
  const action = String(args[1] || '').toLowerCase();
  if (!setNames.includes(setName)) {
    return reply(`❌ *UNKNOWN SET*\n\n🫥 ⟢ _"${args[0]}" is not a hidden set._\n💡 ⟢ _Known sets:_ ${setNames.map(s => `*${s}*`).join(', ') || '(none loaded)'}`);
  }
  if (action !== 'on' && action !== 'off') {
    return reply(`⌨️ *USAGE*\n\n\`${p} hiddenset <set> on|off\`\n💡 _Example:_ \`${p} hiddenset ${setNames[0]} on\``);
  }

  const sets = inst.hiddenSetChats.get(chatId) || new Set();
  if (action === 'on') {
    sets.add(setName);
    inst.hiddenSetChats.set(chatId, sets);
  } else {
    sets.delete(setName);
    if (!sets.size) inst.hiddenSetChats.delete(chatId);
  }
  try {
    await saveHiddenSetConfig();
  } catch (e) {
    return reply(`⚠️ _Toggled in memory but failed to persist: ${e.message}_`);
  }
  const count = (idx[setName] || []).length;
  console.log(`[CardSystem][${botConfig.getBotId()}] HIDDENSET ${action} '${setName}' by ${senderJid} in ${chatId}`);
  return reply(
    `${action === 'on' ? '✅' : '⛔'} *HIDDEN SET ${action.toUpperCase()}*\n\n` +
    `🫥 ⟢ *Set:* _${setName}_ (${count} card${count === 1 ? '' : 's'})\n` +
    `💬 ⟢ *This chat:* _${action === 'on' ? 'the set can now spawn and show up here' : 'the set is fully hidden here again'}_`
  );
}

// ═══════════════════════════════════════════════════════════════════════
//  2026-10-26 OWNER REQUEST (Mellow): the people in the private mods/
//  close-friends GC must not sit on the public token leaderboard. Hiding
//  works by GROUP MEMBERSHIP, not by hand-listing accounts:
//    .j tokenlb hide gc <name|jid>    card-mod hides a whole group
//    .j tokenlb unhide gc <name|jid>  unhides it
//    .j tokenlb hide @user            explicit single-account hide
//    .j tokenlb unhide @user
//    .j tokenlb hidden                filter status (mod view)
//    .j tokenlb sync                  force-refresh hidden-group rosters
//  Every participant of a hidden group is filtered out of .j tokenlb.
//  Identities: group rosters arrive in whatever JID flavor WhatsApp hands
//  over (usually @lid now) while User records may be @s.whatsapp.net or
//  @lid — candidate matching therefore always runs through
//  cardOwnerVariants() (LidMapping) so both flavors collide correctly.
//  Live rosters are snapshotted into the System KV so the filter keeps
//  working after a restart or during a WhatsApp outage (stale roster beats
//  no roster). Failures degrade to an UNFILTERED board, never a broken one.
// ═══════════════════════════════════════════════════════════════════════
const TOKEN_LB_HIDDEN_KEY    = 'card_token_lb_hidden';
const TOKEN_LB_ROSTER_TTL_MS = 10 * 60 * 1000; // live roster re-fetch cadence
const TOKEN_LB_SNAPSHOT_CAP  = 400;            // members persisted per group
let _tokenLbCfgCache  = null;                  // { cfg, ts }
let _tokenLbRosterAt  = new Map();             // gid -> last live-fetch ts

async function tokenLbCfg(force = false) {
  if (!force && _tokenLbCfgCache && Date.now() - _tokenLbCfgCache.ts < 60_000) {
    return _tokenLbCfgCache.cfg;
  }
  const fresh = { groups: [], users: [], snapshots: {} };
  try {
    // findOne await gives the doc directly; no .lean() needed for a read.
    const doc = await System.findOne({ key: TOKEN_LB_HIDDEN_KEY });
    if (doc && doc.value && typeof doc.value === 'object') {
      fresh.groups = Array.isArray(doc.value.groups) ? doc.value.groups.slice() : [];
      fresh.users  = Array.isArray(doc.value.users)  ? doc.value.users.slice()  : [];
      fresh.snapshots = (doc.value.snapshots && typeof doc.value.snapshots === 'object') ? doc.value.snapshots : {};
    }
  } catch (e) {
    // DB hiccup: keep serving the last known config (and its snapshots).
    if (_tokenLbCfgCache) return _tokenLbCfgCache.cfg;
  }
  _tokenLbCfgCache = { cfg: fresh, ts: Date.now() };
  return fresh;
}

async function tokenLbSaveCfg(cfg) {
  _tokenLbCfgCache = { cfg, ts: Date.now() };
  await System.findOneAndUpdate(
    { key: TOKEN_LB_HIDDEN_KEY },
    { value: cfg },
    { upsert: true, returnDocument: 'after' }
  );
}

// Accent/case folding for forgiving group-name matching (é->e, É->e).
function tokenLbFoldName(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
// Levenshtein distance for small strings (group subjects only).
function tokenLbEditDistance(a, b) {
  if (a === b) return 0;
  if (!a.length || !b.length) return a.length || b.length;
  let prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// Resolve a "name or JID" query against the bot's live group list.
// Returns { ok:true, group:{id,subject} } | { ok:false, reason } |
//         { ok:false, matches:[{id,subject}] } for ambiguous names.
async function tokenLbFindGroup(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return { ok: false, reason: 'empty' };
  const inst = getInst();
  const sock = inst && inst.sock_ref;
  let all = null;
  try {
    if (sock && typeof sock.groupFetchAllParticipating === 'function') {
      all = await sock.groupFetchAllParticipating();
    }
  } catch (e) { /* treated as unreachable below */ }
  if (!all) return { ok: false, reason: 'no-sock' };
  const list = Object.values(all).filter(Boolean);
  if (q.endsWith('@g.us')) {
    const direct = list.find((g) => String(g.id || '') === q);
    return direct ? { ok: true, group: { id: String(direct.id), subject: direct.subject || '' } }
                  : { ok: false, reason: 'not-found' };
  }
  const fold = (s) => tokenLbFoldName(s);
  const pick = (arr) => (arr.length > 1)
    ? { ok: false, matches: arr.slice(0, 8).map((g) => ({ id: String(g.id), subject: String(g.subject || '') })) }
    : { ok: true, group: { id: String(arr[0].id), subject: String(arr[0].subject || '') } };
  const exact = list.filter((g) => fold(g.subject) === fold(q));
  if (exact.length) return pick(exact);
  const fuzzy = list.filter((g) => fold(g.subject).includes(fold(q)));
  if (fuzzy.length) return pick(fuzzy);
  // Zero direct hits: forgiving close-match (typos like escape/espace, é/e).
  // Unique near-match auto-resolves; several -> ambiguity list, never guess.
  const fq = fold(q);
  if (fq) {
    const tol = Math.max(2, Math.floor(fq.length * 0.2));
    const close = list.filter((g) => {
      const subj = fold(g.subject);
      if (!subj) return false;
      const dFull = tokenLbEditDistance(fq, subj);
      const dPre = tokenLbEditDistance(fq, subj.slice(0, fq.length));
      return Math.min(dFull, dPre) <= tol;
    });
    if (close.length === 1) {
      console.log(`[CardSystem][${botConfig.getBotId()}] tokenlb close-match: "${query}" -> "${close[0].subject}"`);
      return { ok: true, group: { id: String(close[0].id), subject: String(close[0].subject || '') } };
    }
    if (close.length > 1) return { ok: false, matches: close.slice(0, 8).map((g) => ({ id: String(g.id), subject: String(g.subject || '') })) };
  }
  return { ok: false, reason: 'not-found' };
}

// Live roster for one group, with snapshot fallback. Mutates cfg.snapshots
// in place on success; caller persists when something changed.
async function tokenLbGroupMembers(gid, cfg) {
  const inst = getInst();
  const sock = inst && inst.sock_ref;
  const canFetch = sock && typeof sock.groupMetadata === 'function';
  const fresh = canFetch && (Date.now() - (_tokenLbRosterAt.get(gid) || 0) > TOKEN_LB_ROSTER_TTL_MS);
  if (fresh) {
    try {
      const meta = await sock.groupMetadata(gid);
      const members = ((meta && meta.participants) || [])
        .map((x) => String((x && (x.id || x.jid)) || '').toLowerCase())
        .filter(Boolean);
      cfg.snapshots[gid] = {
        name: (meta && meta.subject) || (cfg.snapshots[gid] && cfg.snapshots[gid].name) || gid,
        members: members.slice(0, TOKEN_LB_SNAPSHOT_CAP),
        fetchedAt: new Date().toISOString(),
      };
      _tokenLbRosterAt.set(gid, Date.now());
      return { members, changed: true };
    } catch (e) {
      console.log(`[CardSystem][${botConfig.getBotId()}] tokenlb roster fetch failed for ${gid}: ${e.message} — using snapshot`);
    }
  }
  const snap = cfg.snapshots[gid];
  return { members: (snap && snap.members) || [], changed: false };
}

// The full hidden-identity set: every member of every hidden group plus any
// explicitly hidden accounts. Never throws — on total failure the set is
// just empty and the board renders unfiltered (availability > filtering).
async function tokenLbHiddenSet() {
  const cfg = await tokenLbCfg();
  const hidden = new Set((cfg.users || []).map((u) => String(u).toLowerCase()));
  let dirty = false;
  for (const gid of cfg.groups || []) {
    try {
      const { members, changed } = await tokenLbGroupMembers(gid, cfg);
      dirty = dirty || changed;
      for (const mem of members) hidden.add(String(mem).toLowerCase());
    } catch (e) { /* never let one bad group break the board */ }
  }
  if (dirty) {
    try { await tokenLbSaveCfg(cfg); } catch (e) { /* snapshot persist is best-effort */ }
  }
  return { hidden, cfg };
}

/**
 * cmdTokenLB - §5: event-token leaderboard. Top 10 players by current
 * event-token balance. Public command (monitoring is for everyone).
 * 2026-10-26 (Mellow): inner-circle groups (mods / close friends GC) are
 * filtered from the board — see the tokenLb* block above.
 */
async function cmdTokenLB(senderJid, reply, args = []) {
  const p = P();
  let top;
  try {
    top = await User.find({ eventTokens: { $gt: 0 } })
      .sort({ eventTokens: -1 })
      .limit(40)
      .select('userId eventTokens')
      .lean();
  } catch (e) {
    return reply(`⚠️  *TOKEN LEADERBOARD*\n\n🛠️ ⟢ _Could not load token balances right now (${e.message}). Try again shortly._`);
  }
  if (!top.length) {
    return reply(`📭  *TOKEN LEADERBOARD*\n\n🪙 ⟢ _No one holds any Event Tokens yet - claim cards during the event!_`);
  }
  const { hidden } = await tokenLbHiddenSet();
  const rows = [];
  for (const u of top) {
    if (rows.length >= 10) break;
    let variants = [String(u.userId)];
    try { variants = await cardOwnerVariants(u.userId); } catch (e) { /* single identity */ }
    if (variants.some((v) => hidden.has(String(v).toLowerCase()))) continue; // 🤫 silently skipped
    rows.push(u);
  }
  if (!rows.length) {
    // 🤫 zero-footprint (Mellow 2026-10-26): same text as the natural empty
    // board — no hint that anyone is filtered out.
    return reply(`📭  *TOKEN LEADERBOARD*\n\n🪙 ⟢ _No one holds any Event Tokens yet - claim cards during the event!_`);
  }
  let msg = `🎫  *EVENT TOKEN LEADERBOARD*\n\n`;
  for (let i = 0; i < rows.length; i++) {
    const u = rows[i];
    const name = economy.getDisplayName(u.userId) || String(u.userId).split('@')[0];
    const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
    msg += `${medal} ⟢ _${name}_ — *${u.eventTokens} token${u.eventTokens === 1 ? '' : 's'}*\n`;
  }
  // 🤫 zero-footprint: no footnote, no counts — the board renders exactly
  // as it would if the filter didn't exist.
  msg += `\n💡 ⟢ _Check your own balance:_ \`${p} tokens\``;
  return reply(msg);
}

/**
 * cmdTokenLbManage - inner-circle filter management (card-mod+; the dispatch
 * switch enforces the tier, same as hiddenset).
 *   .j tokenlb hidden             → status view
 *   .j tokenlb hide gc <name|jid> → hide every member of a group
 *   .j tokenlb unhide gc <name|jid>
 *   .j tokenlb hide @user         → hide one account (mention/reply/raw JID)
 *   .j tokenlb unhide @user
 *   .j tokenlb sync               → force-refresh every hidden group's roster
 */
async function cmdTokenLbManage(senderJid, reply, args = [], m = {}) {
  const p = P();
  const action = String(args[0] || '').toLowerCase();
  const cfg = await tokenLbCfg(true);

  if (action === 'hidden' || action === 'list' || action === 'status') {
    let msg = `🫣 *TOKEN LB — INNER CIRCLE FILTER*\n\n`;
    if (!cfg.groups.length && !cfg.users.length) {
      msg += `📭 _Nothing is hidden yet._\n`;
    }
    for (const gid of cfg.groups) {
      let name = (cfg.snapshots[gid] && cfg.snapshots[gid].name) || gid;
      let count = ((cfg.snapshots[gid] && cfg.snapshots[gid].members) || []).length;
      let synced = (cfg.snapshots[gid] && cfg.snapshots[gid].fetchedAt) || 'never';
      try {
        const inst = getInst();
        if (inst.sock_ref && typeof inst.sock_ref.groupMetadata === 'function') {
          const meta = await inst.sock_ref.groupMetadata(gid);
          if (meta && meta.subject) name = meta.subject;
          if (meta && meta.participants) count = meta.participants.length;
        }
      } catch (e) { /* snapshot view */ }
      msg += `👥 ⟢ _${name}_ — ${count} member${count === 1 ? '' : 's'} — _synced ${String(synced).slice(0, 16).replace('T', ' ')}_\n`;
    }
    for (const u of cfg.users) {
      msg += `👤 ⟢ _${economy.getDisplayName(u) || u}_\n`;
    }
    msg += `\n⌨️ ⟢ _Usage:_ \`${p} tokenlb hide gc <name|jid>\` · \`${p} tokenlb hide @user\` · \`${p} tokenlb sync\`\n🔒 ⟢ _Members of hidden groups never appear on the token leaderboard._`;
    return reply(msg);
  }

  if (action === 'sync') {
    if (!cfg.groups.length) return reply(`🫣 _No hidden groups to sync — add one with \`${p} tokenlb hide gc <name>\`._`);
    _tokenLbRosterAt.clear();
    let msg = `🔄 *ROSTER SYNC*\n\n`;
    for (const gid of cfg.groups) {
      const { members } = await tokenLbGroupMembers(gid, cfg);
      const name = (cfg.snapshots[gid] && cfg.snapshots[gid].name) || gid;
      msg += `👥 ⟢ _${name}_ — ${members.length} member${members.length === 1 ? '' : 's'}\n`;
    }
    try { await tokenLbSaveCfg(cfg); } catch (e) { /* best-effort */ }
    return reply(msg);
  }

  if (action !== 'hide' && action !== 'unhide') {
    return reply(`⌨️ *USAGE*\n\n\`${p} tokenlb hide gc <name|jid>\` — hide a whole group\n\`${p} tokenlb hide @user\` — hide one account\n\`${p} tokenlb hidden\` — current filter\n\`${p} tokenlb sync\` — refresh rosters`);
  }

  const target = args[1] ? String(args[1]).toLowerCase() : '';
  if (target === 'gc' || target === 'group' || target === 'g') {
    const query = args.slice(2).join(' ').trim();
    if (!query) return reply(`⌨️ _Usage:_ \`${p} tokenlb ${action} gc <name|jid>\``);
    const res = await tokenLbFindGroup(query);
    if (res.ok === false && res.reason === 'no-sock') {
      return reply(`⏳ _The WhatsApp connection isn't ready yet — try again in a minute._`);
    }
    if (res.ok === false && res.matches) {
      let msg = `❓ *AMBIGUOUS NAME*\n\nSeveral groups match _"${query}"_ — be more specific:\n`;
      for (const g of res.matches) msg += `• ${g.subject} — \`${g.id}\`\n`;
      return reply(msg);
    }
    if (res.ok === false) {
      return reply(`❌ _No group named "${query}" found in my chats._\n💡 _I must be a member of the group to hide it. You can also paste the raw JID._`);
    }
    const gid = res.group.id;
    if (action === 'hide') {
      if (cfg.groups.includes(gid)) return reply(`🫣 _"${res.group.subject}" is already hidden from the token leaderboard._`);
      cfg.groups.push(gid);
      _tokenLbRosterAt.delete(gid); // force first live fetch on next render
      try { await tokenLbSaveCfg(cfg); } catch (e) {
        return reply(`⚠️ _Could not persist the filter: ${e.message}_`);
      }
      const { members } = await tokenLbGroupMembers(gid, cfg);
      try { await tokenLbSaveCfg(cfg); } catch (e) { /* best-effort snapshot */ }
      console.log(`[CardSystem][${botConfig.getBotId()}] TOKENLB HIDE GROUP '${res.group.subject}' (${gid}, ${members.length} members) by ${senderJid}`);
      return reply(
        `🫣 *INNER CIRCLE HIDDEN*\n\n` +
        `👥 ⟢ *Group:* _${res.group.subject}_\n` +
        `🧮 ⟢ *Members now filtered:* _${members.length}_\n` +
        `🎫 ⟢ _They no longer appear on the token leaderboard._`
      );
    }
    const hit = cfg.groups.find((g) => String(g) === gid) || cfg.groups.find((g) => String(g).toLowerCase() === gid);
    if (!hit) return reply(`🫣 _"${res.group.subject}" wasn't hidden._`);
    cfg.groups = cfg.groups.filter((g) => g !== hit);
    delete cfg.snapshots[hit];
    _tokenLbRosterAt.delete(hit);
    await tokenLbSaveCfg(cfg);
    console.log(`[CardSystem][${botConfig.getBotId()}] TOKENLB UNHIDE GROUP '${res.group.subject}' (${hit}) by ${senderJid}`);
    return reply(`✅ *VISIBLE AGAIN*\n\n👥 ⟢ *Group:* _${res.group.subject}_\n🎫 ⟢ _Its members can appear on the token leaderboard again._`);
  }

  // explicit user hide/unhide: @mention, reply/quote, or raw JID
  let targetJid = null;
  try {
    const tagged = getTaggedJids(m);
    if (tagged && tagged.length) targetJid = tagged[0];
  } catch (e) { /* fall through to raw arg */ }
  if (!targetJid && args[1] && String(args[1]).includes('@')) targetJid = args[1];
  if (!targetJid) {
    return reply(`⌨️ _Usage:_ \`${p} tokenlb ${action} @user\` (or reply to one of their messages)\n👥 ⟢ _To hide a whole group instead:_ \`${p} tokenlb ${action} gc <name|jid>\``);
  }
  targetJid = resolveMentionJid(targetJid);
  const key = String(targetJid).toLowerCase();
  if (action === 'hide') {
    if (cfg.users.some((u) => String(u).toLowerCase() === key)) {
      return reply(`🫣 _${economy.getDisplayName(targetJid) || targetJid} is already hidden from the token leaderboard._`);
    }
    cfg.users.push(targetJid);
    await tokenLbSaveCfg(cfg);
    console.log(`[CardSystem][${botConfig.getBotId()}] TOKENLB HIDE USER ${targetJid} by ${senderJid}`);
    return reply(
      `🫣 *ACCOUNT HIDDEN*\n\n` +
      `👤 ⟢ *${economy.getDisplayName(targetJid) || targetJid}*\n` +
      `🎫 ⟢ _They no longer appear on the token leaderboard._`
    );
  }
  const before = cfg.users.length;
  cfg.users = cfg.users.filter((u) => String(u).toLowerCase() !== key);
  if (cfg.users.length === before) {
    return reply(`🫣 _${economy.getDisplayName(targetJid) || targetJid} wasn't hidden._`);
  }
  await tokenLbSaveCfg(cfg);
  console.log(`[CardSystem][${botConfig.getBotId()}] TOKENLB UNHIDE USER ${targetJid} by ${senderJid}`);
  return reply(`✅ *VISIBLE AGAIN*\n\n👤 ⟢ *${economy.getDisplayName(targetJid) || targetJid}*\n🎫 ⟢ _They can appear on the token leaderboard again._`);
}

// ═══════════════════════════════════════════════════════════════════════
//  2026-10-23 OWNER REQUEST: .j movecards — mod-level account→account
//  card mover. Owner: "There used to be a command that moves all of
//  someone's cards from one account to another ... where the card mod,
//  global mod or owner tags the 2 accounts with a mod command."
//  No such command ever existed (repo history pickaxe-swept) — built on the
//  cmdSuperRc two-step pattern (preview → confirm within 60s, per chat,
//  single-fire). Scope: CARDS ONLY — wallet/bank/event-tokens and any active
//  auction stay on the source account (a full account merge remains a
//  manual DB operation).
// ═══════════════════════════════════════════════════════════════════════

// Armed previews per chat: chatId -> { src, dst, armedAt }
const moveCardsArmed = new Map();
const MOVECARDS_CONFIRM_WINDOW_MS = 60_000;

// All-tagged-accounts extraction for two-target commands. getTaggedJid()
// above returns only the FIRST mention — movecards needs BOTH tags, in tag
// order. Order rule: 1st tag = SOURCE (loses its cards), 2nd = DESTINATION.
// Accepts: multiple @mentions, one mention + reply/quote participant, or
// raw JIDs as text args (the same fallback `cardmod add` accepts).
function getTaggedJids(m) {
  const msg = m?.message || {};
  const ctx = msg.extendedTextMessage?.contextInfo
    || msg.imageMessage?.contextInfo
    || msg.videoMessage?.contextInfo
    || msg.documentMessage?.contextInfo
    || msg.stickerMessage?.contextInfo
    || null;
  const raw = [];
  for (const j of (ctx?.mentionedJid || [])) if (j) raw.push(j);
  if (ctx?.participant) raw.push(ctx.participant);
  // Never let the bot itself be a move endpoint.
  const botIds = [];
  try {
    const botUser = getInst()?.sock_ref?.user || {};
    const norm = (j) => String(j || '').split('@')[0].split(':')[0];
    for (const b of [botUser.id, botUser.lid]) if (b) botIds.push(norm(b));
  } catch (e) { /* bot identity unavailable */ }
  const out = [];
  for (const j of raw) {
    const r = resolveMentionJid(j); // 💡 same LID-resolve the 2026-10-08 vanishing-cards fix mandates
    if (!r) continue;
    if (botIds.includes(String(r).split('@')[0].split(':')[0])) continue;
    if (!out.includes(r)) out.push(r);
  }
  return out;
}

// 💡 2026-11-10 DIRECTION FIX — owner live case 2026-11-10 19:29Z:
// ".j movecards @oldAccount @newAccount" reached the bot with
// contextInfo.mentionedJid = [new, old] (reversed vs. the typed text) —
// WhatsApp does NOT guarantee the mention array matches textual tag order
// (compose-order varies by client / LID migration / edits). The old code
// trusted the array blindly → cards moved the WRONG way (new→old).
// Fix: when EVERY tagged account can be anchored to its own @token in the
// message body (first word / full form of a known display name, or raw
// digits), the TEXT order wins. Returns null when the order cannot be
// PROVEN (any tag unanchorable — e.g. the sender's contact book shows a
// name we've never seen — or both tags map to the same token): the caller
// then keeps WhatsApp's array order and leans on preview + `flip`.
function textualMentionOrder(m, candidates) {
  try {
    if (!Array.isArray(candidates) || candidates.length !== 2 || candidates[0] === candidates[1]) return null;
    const msg = m?.message || {};
    const body = msg.conversation || msg.extendedTextMessage?.text
      || msg.imageMessage?.caption || msg.videoMessage?.caption
      || msg.documentMessage?.caption || '';
    if (typeof body !== 'string' || !body.includes('@')) return null;
    const tokens = (body.match(/@([^\s@]+)/g) || []).map((t) => t.slice(1));
    if (tokens.length < 2) return null;
    const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
    const anchor = (jid) => {
      const digits = norm(String(jid).split('@')[0].split(':')[0]);
      const names = [];
      try { const n = economy.getDisplayName(jid); if (n) names.push(n); } catch (e) { /* no name */ }
      for (let ti = 0; ti < tokens.length; ti++) {
        const tok = norm(tokens[ti]);
        if (!tok) continue;
        if (tok === digits) return ti; // client rendered the mention as @<number>
        for (const nm of names) {
          if (tok === norm(nm) || tok === norm(String(nm).split(/\s+/)[0])) return ti;
        }
      }
      return -1;
    };
    const p0 = anchor(candidates[0]);
    const p1 = anchor(candidates[1]);
    if (p0 < 0 || p1 < 0 || p0 === p1) return null;
    return p0 < p1 ? [candidates[0], candidates[1]] : [candidates[1], candidates[0]];
  } catch (e) { return null; }
}

/**
 * cmdMoveCards - move ALL cards from one account to another.
 *   .j movecards @oldAccount @newAccount  → preview (arms the chat)
 *   .j movecards flip                     → swap an armed direction (zero-risk)
 *   .j movecards confirm                  → execute (60s window, single-fire)
 * What moves: every UserCard copy that is NOT in an active auction.
 * What's cleaned (2026-10-08 vanishing-cards transfer rules): copies are
 * pulled out of the source's custom decks, per-user deck state + sale flags
 * are reset, and the source's active market listings are cancelled (a
 * listing paid post-move would yank the card from the new owner).
 * Copy numbers are GLOBAL (allocated from cardStats.totalSpawned at claim),
 * so cross-account moves can never collide or renumber.
 */
async function cmdMoveCards(senderJid, reply, args = [], m = {}, chatId = '') {
  const p = P();
  const sub = (args[0] || '').toLowerCase();

  // ── FIRE PATH ──
  if (sub === 'confirm') {
    const pending = chatId ? moveCardsArmed.get(chatId) : null;
    if (!pending) {
      return reply(`❌  *NOTHING ARMED*\n\n⌨️ ⟢ _Use \`${p} movecards @oldAccount @newAccount\` first — it shows a preview._`);
    }
    if (Date.now() - pending.armedAt > MOVECARDS_CONFIRM_WINDOW_MS) {
      moveCardsArmed.delete(chatId);
      return reply(`⌛  *PREVIEW EXPIRED*\n\n⌨️ ⟢ _More than 60 seconds passed. Run \`${p} movecards @oldAccount @newAccount\` again._`);
    }
    moveCardsArmed.delete(chatId); // single-fire: the same confirm can never run twice
    const { src, dst } = pending;

    // Re-verify at fire time — the source may have traded/merged since preview.
    const movableNow = await UserCard.countDocuments({ userId: src, inAuction: { $ne: true } });
    if (movableNow === 0) {
      return reply(`📭  *NOTHING TO MOVE*\n\n👤 ⟢ _@${economy.getDisplayName(src)} no longer has any movable cards._`, { mentions: [src] });
    }

    // Recipient economy account must exist (same as the gift path), so the
    // incoming copies have a live owner doc with a save baseline.
    try { economy.getOrCreateUser(dst); } catch (e) { /* non-fatal */ }

    // Cards to move: everything not locked in an active auction.
    const moving = await UserCard.find({ userId: src, inAuction: { $ne: true } }).select('_id').lean();
    const moveIds = moving.map(d => d._id);

    // Clean transfer (same rules as buycard/gift/auction-win paths):
    // pull the copies from the source's custom decks, reset per-user deck
    // membership + sale flags. isLocked rides along (it protects the CARD,
    // not the account). Copy numbers are untouched — they are global.
    let pulledDecks = 0;
    if (moveIds.length) {
      const deckRes = await CardDeck.updateMany({ userId: src }, { $pull: { cards: { $in: moveIds } } });
      pulledDecks = deckRes.modifiedCount || 0;
      await UserCard.updateMany(
        { _id: { $in: moveIds } },
        { $set: {
            userId: dst,
            forSale: false, salePrice: null,
            inMainDeck: false, mainDeckSlot: null,
            inCustomDeck: false, customDeckName: null, customDeckSlot: null,
        } }
      );
    }

    // Cancel the source's active market listings so nothing sells a card
    // that just changed owners.
    const cancelled = await CardMarket.updateMany(
      { sellerId: src, status: 'active' },
      { $set: { status: 'cancelled', completedAt: new Date() } }
    );
    const leftInAuction = await UserCard.countDocuments({ userId: src, inAuction: true });

    console.log(`[CardSystem][${botConfig.getBotId()}] MOVECARDS by ${senderJid}: ${moveIds.length} cards ${src} -> ${dst} | listings cancelled ${cancelled.modifiedCount || 0} | decks cleaned ${pulledDecks} | auctions left ${leftInAuction}`);
    return reply(
      `✅  *CARDS MOVED!*\n\n` +
      `📤 ⟢ *From:* _@${economy.getDisplayName(src)}_\n` +
      `📥 ⟢ *To:* _@${economy.getDisplayName(dst)}_\n` +
      `🃏 ⟢ *Moved:* _${moveIds.length} card${moveIds.length === 1 ? '' : 's'}_\n` +
      `🏪 ⟢ *Listings cancelled:* _${cancelled.modifiedCount || 0}_\n` +
      `📚 ⟢ *Decks cleaned:* _${pulledDecks}_\n` +
      (leftInAuction > 0 ? `🔨 ⟢ *Left in active auction:* _${leftInAuction} — stays on the old account until it settles_\n` : '') +
      `💰 ⟢ _Wallet, bank and event tokens were NOT touched — cards only._`,
      { mentions: [src, dst] }
    );
  }

  // ── FLIP PATH (2026-11-10 direction fix) — swap an armed preview before
  // it fires. Zero-risk correction when the parsed direction reads wrong:
  // no cards move until `confirm`, and flip re-arms with a fresh 60s window.
  if (sub === 'flip') {
    const pending = chatId ? moveCardsArmed.get(chatId) : null;
    if (!pending) {
      return reply(`❌  *NOTHING ARMED*\n\n⌨️ ⟢ _Use \`${p} movecards @oldAccount @newAccount\` first — it shows a preview._`);
    }
    if (Date.now() - pending.armedAt > MOVECARDS_CONFIRM_WINDOW_MS) {
      moveCardsArmed.delete(chatId);
      return reply(`⌛  *PREVIEW EXPIRED*\n\n⌨️ ⟢ _More than 60 seconds passed. Run \`${p} movecards @oldAccount @newAccount\` again._`);
    }
    const fsrc = pending.dst, fdst = pending.src;
    moveCardsArmed.set(chatId, { src: fsrc, dst: fdst, armedAt: Date.now() });
    return reply(
      `🔁  *DIRECTION FLIPPED*\n\n` +
      `📤 ⟢ *From:* _@${economy.getDisplayName(fsrc)}_\n` +
      `📥 ⟢ *To:* _@${economy.getDisplayName(fdst)}_\n` +
      `➡️ ⟢ _Reply \`${p} movecards confirm\` within 60 seconds to execute — or flip again._`,
      { mentions: [fsrc, fdst] }
    );
  }

  // ── ARM PATH (preview) ──
  // Tagged accounts in order: @mentions, then reply/quote participant, then
  // raw JID text args. First candidate = source, second = destination.
  const candidates = getTaggedJids(m);
  for (const a of args) {
    if (typeof a === 'string' && a.includes('@') && /\d{5,}/.test(a)) {
      const r = resolveMentionJid(a);
      if (r && !candidates.includes(r)) candidates.push(r);
    }
  }
  if (candidates.length < 2) {
    return reply(
      `🃏  *MOVE CARDS BETWEEN ACCOUNTS*\n\n` +
      `⌨️ ⟢ *Usage:* _\`${p} movecards @oldAccount @newAccount\`_\n` +
      `🧭 ⟢ _First tag = the account LOSING its cards, second tag = the account receiving them._\n` +
      `🔁 ⟢ _Wrong direction in the preview?_ \`${p} movecards flip\` _swaps it before you confirm._\n` +
      `➡️ ⟢ _Then \`${p} movecards confirm\` within 60 seconds to execute._`
    );
  }
  // 💡 2026-11-10 direction fix: proven TEXT order beats WhatsApp's mention
  // array order (they diverged live — cards once moved the wrong way).
  let ordered = null;
  try { ordered = textualMentionOrder(m, candidates); } catch (e) { ordered = null; }
  const orderNote = (ordered && ordered[0] !== candidates[0])
    ? `🔁 ⟢ _Tag order taken from the message text — WhatsApp delivered the tags reversed._\n`
    : '';
  const [src, dst] = ordered || candidates;
  if (src === dst) {
    return reply(`❌  *SAME ACCOUNT*\n\n🚫 ⟢ _Both tags resolved to the same account — nothing to move._`);
  }

  const totalCards   = await UserCard.countDocuments({ userId: src });
  const auctionCards = await UserCard.countDocuments({ userId: src, inAuction: true });
  const listings     = await CardMarket.countDocuments({ sellerId: src, status: 'active' });
  const dstCards     = await UserCard.countDocuments({ userId: dst });

  if (totalCards === 0) {
    return reply(
      `📭  *NOTHING TO MOVE*\n\n👤 ⟢ _@${economy.getDisplayName(src)} has no cards — nothing to move._`,
      { mentions: [src] }
    );
  }

  if (chatId) moveCardsArmed.set(chatId, { src, dst, armedAt: Date.now() });

  return reply(
    `⚠️  *MOVE CARDS — PREVIEW*\n\n` +
    orderNote +
    `📤 ⟢ *From:* _@${economy.getDisplayName(src)}_ — *${totalCards}* card${totalCards === 1 ? '' : 's'}\n` +
    `📥 ⟢ *To:* _@${economy.getDisplayName(dst)}_ — currently *${dstCards}* card${dstCards === 1 ? '' : 's'}\n` +
    `🏪 ⟢ *Market listings to cancel:* _${listings}_\n` +
    (auctionCards > 0 ? `🔨 ⟢ *In active auction:* _${auctionCards} — stays on the old account_\n` : '') +
    (totalCards < dstCards ? `⚠️ ⟢ _Heads-up: the SOURCE has FEWER cards than the destination (*${totalCards}* vs *${dstCards}*). If the direction looks wrong, reply \`${p} movecards flip\`._\n` : '') +
    `\n⚠️ ⟢ _Cards only — wallet, bank, tokens and auctions stay on the source account._\n` +
    `➡️ ⟢ _Reply \`${p} movecards confirm\` within 60 seconds to execute._`,
    { mentions: [src, dst] }
  );
}

module.exports = {
  getCardMedia, // 2026-12-23 mirror-first accessor (spinWheel/winCelebration read disk before the network)
  // 💡 MASTER GC GATE (2026-12-06): exclude groups blacklisted via
  // `<prefix> bot off` so auto-senders built on this list (xmas radio
  // etc.) stay silent there.
  getActiveGroupIds: () => Array.from((getInst().activeGroups) || []).filter((g) => {
    if (!g) return false;
    try { return require('../../../utils/gcGate').isGcEnabled(g); } catch (_) { return true; }
  }),
  getBoundSock: () => getInst().sock_ref,
  init, handleCommand, doSpawn, CardStat, UserCard, CardMarket, CardDeck, instances,
  bindSocket,
  buildFcResultsMessage,
  // 💡 2026-10-23 movecards export (QA harness + future admin tooling)
  cmdMoveCards, moveCardsArmed,
  // 💡 2026-11-10 direction fix export (QA harness)
  textualMentionOrder,
  // 💡 Token event & eShop exports
  isTokenEventActive, startTokenEvent, stopTokenEvent,
  eshopAddCard, eshopRemoveCard, eshopSetPrice, eshopBuy,
  generateEShopDeckImage, searchEventCards,
  parseEshopFlexToken, eshopFlexView, // eShop flex view (QA hooks, 2026-10-20)
  cmdEShop, getInst, sendCardMedia, // QA hooks: routing + mock-sock injection + magic-sniff coverage (2026-10-20)
  loadTokenEventState, loadEShopDeck,
  // 💡 Spawn interval configuration exports
  setSpawnInterval, getSpawnIntervalInfo, loadSpawnInterval, restartSpawnTimer,
  // 💡 Tier spawn configuration exports
  setTierConfig, loadTierConfig, resetTierConfig, formatTierConfig,
  // 💡 mentoring promote (2026-10-08): hot-reload the DB after an atomic
  // file swap — same function `.g reloadcards` uses, now callable from code.
  loadCardsDB,
  // 💡 HIDDEN SETS (2026-10-25): QA hooks for the per-group gate
  cardBlockedForGroup, visibleCardsFor, loadHiddenSetConfig, cmdHiddenSet,
  // 💡 Token LB inner-circle filter (2026-10-26, Mellow): QA hooks
  cmdTokenLB, cmdTokenLbManage, tokenLbHiddenSet,
  // 💡 Per-GC token payout mode (2026-10-28 v3, Mellow): QA hooks
  getTokenRateMode, setTokenRateMode, loadTokenRateModes, tokenPayFor,
};

// 💡 OWNER BRIEF 2026-10-09 §1 diagnostics: env-guarded hook so QA harnesses
// can drive the card search internals without the full bot runtime.
if (process.env.CARD_DIAG === '1') {
  module.exports.__diag = { cmdMerge, cmdMergeAll, pickPromotionCard, cmdInfo, cmdCS, cmdCi, cmdSeries, cmdMySeries, cmdSeriesColl, loadCardsDB, getNumberedCollection, _nameTokens, _cardMatchesTokens, _cardRelevance };
}

// 💡 47-l2: env-guarded QA surface for the token-rate counter machinery
// (restart-survival + cross-bot merge semantics). No behavior change in prod.
if (process.env.CARD_DIAG === '1') {
  module.exports.__tokenQA = {
    safeCounterKey,
    loadTokenRateCounters, persistTokenSpawnCounters, persistTokenCmdCounters,
    noteEligibleCommand,
    counters: () => ({
      spawn: [...getInst().tokenSpawnCounters.entries()],
      cmd: [...getInst().tokenCmdCounters.entries()],
    }),
    clearCounters: () => { getInst().tokenSpawnCounters.clear(); getInst().tokenCmdCounters.clear(); },
    setEventActive: (v) => { getInst().tokenEventActive = !!v; },
  };
}

