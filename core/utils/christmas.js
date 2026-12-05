// ============================================
// CHRISTMAS THEME (owner 2026-12-05 Mellow): bot-wide festive skin with a
// runtime off switch. Covers: card frames + Santa hats (see
// sharpChildWorker op 'xmas-frame'), caption header sprinkles, menu banners,
// economy game headers. The RPG (combat/classes/skills) is untouched.
//
// USAGE:
//   const christmas = require('../utils/christmas');   (path depth varies)
//   if (christmas.on()) ...                            sync flag, cheap
//   christmas.head('CARD APPEARED')                    -> '🎄 *CARD APPEARED* ❄️' or '*CARD APPEARED*'
//   await christmas.setEnabled(false)                  (toggle command)
//
// The flag lives in the System collection (key christmas_theme), so one box
// toggles it for the whole fleet; every process refreshes its local copy
// every 45s (and immediately on set). Missing doc = ON (theme ships enabled,
// owner asked for the switch, not for a disabled default).
// ============================================
'use strict';

const System = require('../models/System');

const KEY = 'christmas_theme';
const REFRESH_MS = 45 * 1000;

let flag = true;

function refresh() {
  System.findOne({ key: KEY }).lean()
    .then((d) => { flag = d ? !!d.value : true; })
    .catch(() => { /* keep last known value */ });
}
refresh();
const _t = setInterval(refresh, REFRESH_MS);
if (_t.unref) _t.unref();

// Cheap synchronous check for hot caption paths — reads the bg-refreshed flag.
const on = () => flag;

async function isEnabled() {
  try {
    const d = await System.findOne({ key: KEY }).lean();
    flag = d ? !!d.value : true;
  } catch (e) { /* keep last known */ }
  return flag;
}

async function setEnabled(v) {
  flag = !!v;
  await System.updateOne({ key: KEY }, { $set: { value: !!v } }, { upsert: true });
}

// Header decorator for caption titles: 'CARD APPEARED' -> '🎄 *CARD APPEARED* ❄️'
// when the theme is on, unchanged bold otherwise. left/right default festive.
function head(text, left = '🎄', right = '❄️') {
  return on() ? `${left} *${text}* ${right}` : `*${text}*`;
}

module.exports = { on, isEnabled, setEnabled, head, refresh };
