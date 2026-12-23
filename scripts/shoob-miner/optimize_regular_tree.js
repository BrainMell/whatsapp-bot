#!/usr/bin/env node
/* optimize_regular_tree.js (2026-12-23) - one-shot; run with the local
 * wa-media-backfill STOPPED (manifest race). Lossless pass found the tree is
 * 96% PNG/GIF where brotli saves ~0%, so this re-encodes card art PNGs to
 * WebP q82 (87-91% smaller, WhatsApp-native, decode-verified before commit).
 * GIFs are skipped (animated). Manifest entries updated: {file,bytes,raw,fmt}.
 * Idempotent: only plain .png files are considered. */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const REG = '/home/ubuntu/whatsapp-bot/scripts/shoob-miner/media/regular';
const MANIFEST = path.join(REG, 'manifest.json');
const MIN_SAVING = 0.20;   // keep original unless webp saves >=20%

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && e.name.endsWith('.png')) out.push(p);
  }
  return out;
}

(async () => {
  const man = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  if (!man.files) man.files = {};
  const files = walk(REG, []);
  let n = 0, before = 0, after = 0, skipped = 0, skippedBytes = 0, failed = 0;
  for (const f of files) {
    try {
      const buf = fs.readFileSync(f);
      const wbuf = await sharp(buf).webp({ quality: 82, effort: 4 }).toBuffer();
      const wmeta = await sharp(wbuf).metadata();
      if (wmeta.format !== 'webp' || wbuf.length > buf.length * (1 - MIN_SAVING)) {
        skipped++; skippedBytes += buf.length; continue;
      }
      const wPath = f.replace(/\.png$/, '.webp');
      fs.writeFileSync(wPath, wbuf);
      const back = await sharp(fs.readFileSync(wPath)).metadata();   // verify from disk
      if (back.format !== 'webp') { fs.unlinkSync(wPath); failed++; continue; }
      fs.unlinkSync(f);
      n++; before += buf.length; after += wbuf.length;
      const id = path.basename(f).split('_')[0];
      const old = man.files[id] || {};
      man.files[id] = { ...old, file: wPath, bytes: wbuf.length, raw: buf.length, url: old.url || null, status: 'ok', fmt: 'webp' };
    } catch (e) { failed++; console.error('fail', f, e.message); }
  }
  man.updatedAt = new Date().toISOString();
  const entries = Object.values(man.files);
  man.totalFiles = entries.length;
  man.totalBytes = entries.reduce((a, e) => a + (e.bytes || 0), 0);
  const tmp = MANIFEST + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(man));
  fs.renameSync(tmp, MANIFEST);
  console.log('pngs found:', files.length);
  console.log('re-encoded:', n, (before / 1048576).toFixed(1) + 'MB ->', (after / 1048576).toFixed(1) + 'MB',
    '(' + (before ? ((1 - after / before) * 100).toFixed(1) : 0) + '% saved)');
  console.log('kept as png:', skipped, '(' + (skippedBytes / 1048576).toFixed(1) + 'MB)');
  console.log('failures:', failed);
})().catch((e) => { console.error('fatal', e); process.exit(1); });
