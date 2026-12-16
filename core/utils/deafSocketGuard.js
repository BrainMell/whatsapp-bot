'use strict';
// 🛡️ DEAF-SOCKET GUARD (2026-12-13)
//
// Failure mode: the WhatsApp socket reports "open", sends fine (cards drop, replies leave) but WhatsApp
// has stopped streaming live messages to it ("history only"), so the bot never sees a command. API probes
// and pings still succeed, so they cannot detect this. The older watchdog in engine.js only fired after
// 20+ min of silence AND a sibling bot receiving traffic in the last 2 min, with a 30-min rate limit, so a
// deaf bot with quiet/restarted siblings stayed deaf for hours and the 2nd/3rd reconnect that is often
// needed was blocked.
//
// This guard needs no sibling. It learns each bot's OWN normal traffic (messages/min per hour-of-week) and
// reconnects when the observed silence is statistically implausible, so quiet hours never false-trigger.
// After every (re)connect it also VERIFIES that a live message arrives; failed verification retries up to
// MAX_RECONNECTS times, then exits so pm2 boots a clean process.

const HOUR = 3600e3;
const TICK_MS = 30e3;
const MAX_RECONNECTS = 3;
const VERIFIED_MIN_SILENCE = 4 * 60e3, VERIFIED_EXPECTED = 6;     // steady state: P(false alarm) ~ e^-6
const VERIFY_MIN_SILENCE = 150e3, VERIFY_EXPECTED = 3;             // right after a reconnect: be quicker
const SETTLE_MS = 45e3;                                            // let a forced reconnect finish
const FORCE_CAP = { windowMs: 6 * HOUR, max: 12 };                 // if the model is wrong, stop thrashing
const FALLBACK_RATE = 0.5;                                           // unlearned hour: conservative msgs/min floor (2026-12-16)
const ABSOLUTE_MAX_SILENCE = 15 * 60e3;                            // hard cap: 15 min with ZERO live inbound fires even with no baseline (2026-12-16)

const bots = new Map();
let armed = false;

function hourOfWeek(t) { const d = new Date(t); return d.getUTCDay() * 24 + d.getUTCHours(); }
function st(botId) {
  let s = bots.get(botId);
  if (!s) { s = { rates: new Array(168).fill(null), idx: null, count: 0, observedMs: 0, lastLive: 0, openedAt: 0, verified: false, tries: 0, lastForce: 0, forces: [], loaded: false, lastSave: 0 }; bots.set(botId, s); }
  return s;
}
function lambda(s, now) {                    // expected live messages per minute at this time of week
  const i = hourOfWeek(now), r = s.rates; const pick = (k) => r[(k + 168) % 168];
  const parts = [[pick(i - 1), 1], [pick(i), 2], [pick(i + 1), 1]].filter(([v]) => v != null);
  if (!parts.length) return null;
  const w = parts.reduce((a, [, k]) => a + k, 0); return parts.reduce((a, [v, k]) => a + v * k, 0) / w;
}
function roll(s, now) {                      // close out the previous hour into the EWMA baseline
  const i = hourOfWeek(now);
  if (s.idx == null) { s.idx = i; return false; }
  if (s.idx === i) return false;
  const tainted = s.forces.some((t) => now - t < 70 * 60e3);        // a deaf hour must not teach the baseline that 0 msgs is normal
  if (s.observedMs >= 20 * 60e3 && !tainted) { const rate = s.count / (s.observedMs / 60e3); s.rates[s.idx] = s.rates[s.idx] == null ? rate : s.rates[s.idx] * 0.7 + rate * 0.3; }
  s.idx = i; s.count = 0; s.observedMs = 0; return true;
}
async function persist(botId, s) {
  try { const System = require('../models/System'); s.lastSave = Date.now(); await System.findOneAndUpdate({ key: 'wa_rate_' + botId }, { $set: { value: JSON.stringify(s.rates) } }, { upsert: true }); } catch (_) { /* best effort */ }
}
async function load(botId, s) {
  if (s.loaded) return; s.loaded = true;
  try { const System = require('../models/System'); const d = await System.findOne({ key: 'wa_rate_' + botId }); const arr = d && JSON.parse(d.value); if (Array.isArray(arr) && arr.length === 168) s.rates = arr.map((v) => (typeof v === 'number' && v >= 0 ? v : null)); } catch (_) { /* start with no baseline */ }
}

// Called for every LIVE inbound message (real message, not backlog).
function noteLive(botId, now) { const s = st(botId); now = now || Date.now(); roll(s, now); s.lastLive = now; s.count++; if (!s.verified) { s.verified = true; s.tries = 0; } }
// Called on every connection 'open'. A fresh connection must prove it receives live traffic.
function onOpen(botId, now) { const s = st(botId); s.openedAt = now || Date.now(); s.verified = false; load(botId, s); }

// Pure decision function (also used by the tests). Returns {action:'none'|'reconnect'|'exit', reason}.
function evaluate(botId, now, sockOpen) {
  const s = st(botId); roll(s, now); if (sockOpen === false) return { action: 'none' };
  s.observedMs += TICK_MS;
  // 2026-12-16 FIX: an unlearned hour used to DISABLE the guard entirely (lam==null -> action none);
  // Goten sat deaf 50 min (07:47-08:37 UTC, baseline slots 78-83 all NULL) until a random 500 close.
  // Fall back to a conservative floor rate + an absolute silence cap so every hour is protected.
  let lam = lambda(s, now); const unlearned = lam == null; if (unlearned) lam = FALLBACK_RATE;
  const silent = now - Math.max(s.lastLive, s.openedAt); const expected = lam * silent / 60e3;
  const bad = s.verified
    ? (silent >= VERIFIED_MIN_SILENCE && expected >= VERIFIED_EXPECTED) || silent >= ABSOLUTE_MAX_SILENCE
    : (silent >= VERIFY_MIN_SILENCE && expected >= VERIFY_EXPECTED) || silent >= ABSOLUTE_MAX_SILENCE;
  if (!bad) return { action: 'none' };
  if (now - s.lastForce < SETTLE_MS) return { action: 'none' };
  s.forces = s.forces.filter((t) => now - t < FORCE_CAP.windowMs);
  if (s.forces.length >= FORCE_CAP.max) return { action: 'none', reason: 'force cap reached; baseline may be wrong' };
  const why = `${s.verified ? 'silent' : 'not verified after reconnect'} ${Math.round(silent / 1000)}s, expected ~${expected.toFixed(1)} msgs (baseline ${lam.toFixed(2)}/min${unlearned ? ', unlearned-hour fallback' : ''})`;
  s.lastForce = now; s.forces.push(now);
  if (s.tries >= MAX_RECONNECTS) return { action: 'exit', reason: why + `, ${s.tries} reconnects did not restore live delivery` };
  s.tries++; s.verified = false; s.openedAt = now; return { action: 'reconnect', reason: why, attempt: s.tries };
}

function isOpen(sock) { try { const w = sock.ws; if (!w) return true; if (typeof w.isOpen === 'boolean') return w.isOpen; if (typeof w.readyState === 'number') return w.readyState === 1; } catch (_) { /* unknown */ } return true; }

function arm(getSocks) {
  if (armed) return; armed = true;
  const t = setInterval(async () => {
    try {
      const socks = getSocks(); if (!socks) return; const now = Date.now();
      for (const [bid, sock] of socks) {
        try {
          if (!sock) continue; const s = st(bid);
          if (roll(s, now) || now - s.lastSave > 10 * 60e3) persist(bid, s);
          const v = evaluate(bid, now, isOpen(sock)); if (v.action === 'none') { if (v.reason) console.log(`🛡️ [${bid}] deaf-guard: ${v.reason}`); continue; }
          if (v.action === 'reconnect') { console.log(`🛡️ [${bid}] DEAF-GUARD: ${v.reason} - forcing reconnect (attempt ${v.attempt}/${MAX_RECONNECTS})`); try { sock.end(new Error('deaf-guard: no live inbound')); } catch (_) { /* close handler reconnects */ } }
          else { console.error(`🚨 [${bid}] DEAF-GUARD: ${v.reason} - exiting so pm2 restarts a clean process`); await persist(bid, s); process.exit(1); }
        } catch (_) { /* per-bot isolation */ }
      }
    } catch (_) { /* never throw */ }
  }, TICK_MS);
  if (t.unref) t.unref();
  console.log('🛡️ Deaf-socket guard armed (learned per-bot baseline; silence + failed live-verification -> reconnect, then clean restart)');
}
module.exports = { arm, onOpen, noteLive, evaluate, _st: st, _lambda: lambda };
