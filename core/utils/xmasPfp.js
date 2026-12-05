'use strict';
// ============================================
// 🎅 XMAS PFP — swaps the bot's own WhatsApp profile picture to a festive
// version while christmas_theme is ON, restores the original when it flips
// OFF. Owner request 2026-12-05: "add the christmas theme to ... the pfps
// of the bots .. for the Xmas on command".
//
// SAFETY:
//  - ALL pixel work goes through the crash-isolated sharp child worker
//    (op 'pfp-xmas'). NOTHING sharp/jimp runs in this process beyond what
//    baileys itself does (its sharp path is disabled on this box — jimp only).
//  - Uploads are state-guarded (systems key) + rate-limited, so restarts and
//    the 90s poller can never spam WhatsApp picture updates.
//  - The ORIGINAL picture is downloaded once and backed up on disk
//    (instances/<bot>/pfp_original.png) — `.xmas off` restores exactly that.
//
// API:
//   sync(sock, botId, {enabled})   -> applies/restores per flag; {changed,state}
//   startPolling(getSock, botId)   -> idempotent 90s aligner (flag is shared
//                                     across boxes via christmas.refresh)
// ============================================

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const System = require('../models/System');
const christmas = require('./christmas');
const sharpChild = require('./sharpChild');

const UPLOAD_GAP_MS = 10 * 60 * 1000; // never two picture uploads within 10min
const POLL_MS = 90 * 1000;
const S_WHATSAPP_NET = 's.whatsapp.net';
const lastUploadAt = new Map();
const pollersStarted = new Set();

const stateKey = (botId) => `xmas_pfp_state_${String(botId || 'bot')}`;
const backupPath = (botId) => path.join(__dirname, '..', '..', 'instances', String(botId || 'bot'), 'pfp_original.png');

async function getState(botId) {
  try {
    const d = await System.findOne({ key: stateKey(botId) }).lean();
    return d && d.value ? String(d.value) : 'original';
  } catch (e) {
    return 'original';
  }
}

async function setState(botId, v) {
  try {
    await System.updateOne({ key: stateKey(botId) }, { $set: { value: String(v) } }, { upsert: true });
  } catch (e) {
    console.error('[xmasPfp] state write failed:', e && e.message ? e.message : e);
  }
}

async function fetchCurrentPfp(sock, selfJid) {
  try {
    const url = await sock.profilePictureUrl(selfJid, 'image');
    if (!url) return null;
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 20000, maxContentLength: 15 * 1024 * 1024 });
    const buf = Buffer.from(res.data);
    return buf.length > 500 ? buf : null;
  } catch (e) {
    return null;
  }
}

// Download the CURRENT picture once and keep it as the restore point.
async function ensureBackup(sock, botId, selfJid) {
  const p = backupPath(botId);
  try {
    if (fs.existsSync(p)) {
      const b = fs.readFileSync(p);
      if (b.length > 500) return b;
    }
  } catch (e) { /* fall through to re-download */ }
  const cur = await fetchCurrentPfp(sock, selfJid);
  if (!cur) return null;
  try {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, cur);
  } catch (e) {
    console.error('[xmasPfp] backup write failed:', e && e.message ? e.message : e);
  }
  return cur;
}

async function buildThemed(buf) {
  const res = await sharpChild.runJob('pfp-xmas', buf, {}, 20000);
  if (!res || !res.buf || !res.buf.length) throw new Error('pfp-xmas: empty worker output');
  return res.buf;
}

// Square the ORIGINAL picture for the restore payload (clean 640x640 jpeg,
// no festive layer).
async function buildPlain(buf) {
  const res = await sharpChild.runJob('pfp-xmas', buf, { plain: true }, 20000);
  if (!res || !res.buf || !res.buf.length) throw new Error('pfp-xmas(plain): empty worker output');
  return res.buf;
}

// Raw profile-picture IQ — baileys' own updateProfilePicture helper throws
// 'No image processing library available' on this box (its sharp branch is
// banned and the jimp fallback can never engage because the lib selector
// still returns sharp first). We send the EXACT same wire node that baileys'
// chats.js sends, with our own pre-sized 640x640 jpeg buffer.
async function setPicture(sock, buf) {
  await sock.query({
    tag: 'iq',
    attrs: { to: S_WHATSAPP_NET, type: 'set', xmlns: 'w:profile:picture' },
    content: [{ tag: 'picture', attrs: { type: 'image' }, content: buf }],
  });
}

function canUploadNow(botId) {
  const t = lastUploadAt.get(botId) || 0;
  return Date.now() - t > UPLOAD_GAP_MS;
}

// Main aligner: makes the picture match the flag exactly (themed <-> original).
async function sync(sock, botId, opts = {}) {
  let enabled;
  if (opts.enabled !== undefined) enabled = !!opts.enabled;
  else enabled = await christmas.isEnabled();

  const state = await getState(botId);
  const want = enabled ? 'themed' : 'original';
  if (state === want) return { changed: false, state };
  if (!canUploadNow(botId)) return { changed: false, state, rateLimited: true };

  const selfJid = sock && sock.user && sock.user.id;
  if (!selfJid) return { changed: false, state, reason: 'no-sock' };

  if (enabled) {
    const orig = await ensureBackup(sock, botId, selfJid);
    if (!orig) return { changed: false, state, reason: 'no-pfp' };
    const themed = await buildThemed(orig);
    await setPicture(sock, themed);
    lastUploadAt.set(botId, Date.now());
    await setState(botId, 'themed');
    console.log(`🎅 [${botId}] xmas pfp applied (themed)`);
    return { changed: true, state: 'themed' };
  }

  // restore original
  const p = backupPath(botId);
  let orig = null;
  try { if (fs.existsSync(p)) orig = fs.readFileSync(p); } catch (e) { orig = null; }
  if (!orig || orig.length < 500) {
    await setState(botId, 'original');
    return { changed: false, state: 'original', reason: 'no-backup' };
  }
  const plain = await buildPlain(orig);
  await setPicture(sock, plain);
  lastUploadAt.set(botId, Date.now());
  await setState(botId, 'original');
  console.log(`🎅 [${botId}] xmas pfp restored (original)`);
  return { changed: true, state: 'original' };
}

// 90s aligner — the flag propagates fleet-wide via christmas.refresh (45s),
// so each bot adjusts its own picture within ~2min of any box's toggle.
function startPolling(getSock, botId) {
  const id = String(botId || 'bot');
  if (pollersStarted.has(id)) return;
  pollersStarted.add(id);
  const t = setInterval(() => {
    let sock = null;
    try { sock = typeof getSock === 'function' ? getSock() : null; } catch (e) { sock = null; }
    if (!sock || !sock.user) return;
    Promise.resolve(sync(sock, botId))
      .catch((e) => console.error('[xmasPfp] poll sync failed:', e && e.message ? e.message : e));
  }, POLL_MS);
  if (t.unref) t.unref();
}

module.exports = { sync, startPolling, buildThemed, buildPlain, setPicture, ensureBackup, backupPath, getState, setState };
