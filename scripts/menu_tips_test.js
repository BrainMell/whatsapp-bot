#!/usr/bin/env node
// The menu footer TIPS are shown to EVERY player: they must never send players to a mod/admin-only command or leak spawn timing.
// node scripts/menu_tips_test.js
console.warn = () => {}; console.info = () => {};
const fs = require('fs');
const src = fs.readFileSync(require('path').join(__dirname, '..', 'core', 'engine.js'), 'utf8').split('\n');
const a = src.findIndex((l) => l.includes('const TIPS = ['));
let b = a; while (!src[b].startsWith('      ];')) b++;
const tips = src.slice(a + 1, b).join('\n');
const reg = require('../core/utils/commandRegistry');
const playerCats = new Set(); const cats = {};
for (const [c, list] of Object.entries(reg)) for (const e of list || []) if (e && e.cmd) { const k = e.cmd.split(' ')[0].toLowerCase(); (cats[k] = cats[k] || new Set()).add(c); }
// engine-level aliases that exist but are not separate registry rows
const ENGINE_ONLY = new Set(['reactions']);
const STAFF = /^(MODERATOR|ADMIN|OWNER)$/;
const named = [...new Set([...tips.matchAll(/\\`\$\{prefix\} ([a-z0-9]+)/g)].map((m) => m[1]))];
let fail = 0;
for (const c of named) {
  const cs = cats[c] ? [...cats[c]] : [];
  const ok = ENGINE_ONLY.has(c) || (cs.length && cs.some((x) => !STAFF.test(x)));
  if (!ok) { fail++; console.log(`FAIL :: tip points players at staff-only command "${c}" (${cs.join(',') || 'not in registry'})`); }
}
if (/every \d+ minutes|spawninfo/i.test(tips)) { fail++; console.log('FAIL :: a tip leaks card spawn timing / the mod-only spawninfo command'); }
if (/Reply to any message and use .*pin/i.test(tips)) { fail++; console.log('FAIL :: pin tip tells players to pin (admins only)'); }
console.log(`${fail ? 'FAILED' : 'OK'} - ${named.length} commands named in ${(tips.match(/^\s*`/gm) || []).length} tips`);
process.exit(fail ? 1 : 0);
