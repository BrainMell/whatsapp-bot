'use strict';
// Scrabble dictionary: sorted array + binary search (≈15 MB, loaded lazily, freed when no game is running).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

let WORDS = null;
let users = 0;

function load() {
  if (WORDS) return WORDS;
  const txt = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'words.txt.gz'))).toString('latin1');
  WORDS = txt.split('\n').filter((w) => w.length > 1 && /^[a-z]+$/.test(w)); // 1-letter words are not legal
  WORDS.sort();
  return WORDS;
}
function lower(a, x) { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; }
function isWord(w) { const a = load(); w = String(w).toLowerCase(); const i = lower(a, w); return i < a.length && a[i] === w; }
function hasPrefix(p) { const a = load(); p = String(p).toLowerCase(); const i = lower(a, p); return i < a.length && a[i].startsWith(p); }
function size() { return load().length; }
/** callers bracket game lifetime with retain()/release() so the array can be dropped when idle */
function retain() { users++; load(); }
function release() { users = Math.max(0, users - 1); if (!users) WORDS = null; }

module.exports = { isWord, hasPrefix, size, retain, release };
