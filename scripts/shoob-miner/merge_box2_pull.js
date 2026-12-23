#!/usr/bin/env node
/* merge_box2_pull.js (2026-12-23) - runs on box1 after pull_box2_regular.sh
 * rsyncs box2's media/regular into the staging dir (REG/.box2pull).
 * Moves new files into the live tree, merges box2's manifest entries for them
 * (identical absolute layout on both boxes), saves manifest. The mtime bump
 * makes running bots rebuild their mirror map automatically. */
const fs = require('fs');
const path = require('path');

const REG = '/home/ubuntu/whatsapp-bot/scripts/shoob-miner/media/regular';
const STAGE = path.join(REG, '.box2pull');
const MANIFEST = path.join(REG, 'manifest.json');

if (!fs.existsSync(STAGE)) { console.log('[merge] no staging dir - nothing pulled'); process.exit(0); }

const man = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
if (!man.files) man.files = {};

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && e.name !== 'manifest.json' && e.name !== 'backfill_status.json') out.push(p);
  }
  return out;
}

const staged = walk(STAGE, []);
let moved = 0, alreadyHad = 0;
const arrived = new Set();
for (const f of staged) {
  const rel = path.relative(STAGE, f);
  const dest = path.join(REG, rel);
  const id = path.basename(f).split('_')[0];
  if (fs.existsSync(dest)) { alreadyHad++; }
  else { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.renameSync(f, dest); moved++; }
  arrived.add(id);
}
// pull box2's manifest for the staged batch (rsync copied it into STAGE/manifest.json)
// NOTE: read it BEFORE the staging dir is removed
let addedEntries = 0;
try {
  const box2man = JSON.parse(fs.readFileSync(path.join(STAGE, 'manifest.json'), 'utf8'));
  for (const [id, e] of Object.entries(box2man.files || {})) {
    if (!arrived.has(id)) continue;
    if (!fs.existsSync(e.file)) continue;            // file didn't survive the move (already had it)
    if (!man.files[id] || man.files[id].file !== e.file) { man.files[id] = e; addedEntries++; }
  }
} catch (e) { console.error('[merge] box2 manifest read failed:', e.message); }
fs.rmSync(STAGE, { recursive: true, force: true });

man.updatedAt = new Date().toISOString();
const entries = Object.values(man.files);
man.totalFiles = entries.length;
man.totalBytes = entries.reduce((a, e) => a + (e.bytes || 0), 0);
const tmp = MANIFEST + '.tmp';
fs.writeFileSync(tmp, JSON.stringify(man));
fs.renameSync(tmp, MANIFEST);
console.log(`[merge] moved ${moved}, already had ${alreadyHad}, manifest entries added ${addedEntries}, total ${entries.length}`);
