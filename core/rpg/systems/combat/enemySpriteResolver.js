'use strict';
// Mirrors Bot_genaration pkg/combat/sprites.go GetEnemySpritePath + the facing table, so the Node-drawn victory/defeat
// card shows the SAME enemy sprite the Go combat image showed. Tables live in rpgasset/enemySpriteTables.json
// (regenerate with scripts/gen_enemy_sprite_tables.py <path to sprites.go> whenever the Go tables change).
const fs = require('fs');
const path = require('path');
let T = null;
const tables = () => (T || (T = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'rpgasset', 'enemySpriteTables.json'), 'utf8'))));
const ENEMY_DIR = path.join(__dirname, '..', '..', '..', 'rpgasset', 'enemies');

function sanitizeNameKey(name) {
  return String(name || '').toUpperCase().trim().replace(/[^A-Z0-9 '&-]/g, '').trim();
}
const pick = (list, i) => (list && list.length ? list[((Math.floor(i) % list.length) + list.length) % list.length] : '');

/** filename combat draws for this enemy (same order as the Go service). */
function resolveEnemyFile(name, level, index, isBoss) {
  const t = tables();
  const up = sanitizeNameKey(name), us = up.replace(/ /g, '_');
  const lvl = Number(level) || 1, idx = Number(index) || 0;
  let file = '';
  if (isBoss) {
    if (up && t.BossNameSprites[up]) return t.BossNameSprites[up];
    if (up && t.EnemyNameSprites[up]) return t.EnemyNameSprites[up];
    if (us && t.EnemyNameSprites[us]) return t.EnemyNameSprites[us];
    file = pick(t.BossSprites[lvl <= 60 ? 'MID_BOSSES' : lvl <= 90 ? 'HIGH_BOSSES' : 'CALAMITY'], idx);
  } else {
    if (up && t.EnemyNameSprites[up]) return t.EnemyNameSprites[up];
    if (us && t.EnemyNameSprites[us]) return t.EnemyNameSprites[us];
    if (up) for (const mob of t.mobNameOrder) if (up.includes(mob)) return t.mobNameToFrame[mob];
    const bucket = lvl <= 10 ? 'FIRE_LOW' : lvl <= 20 ? 'WATER_LOW' : lvl <= 30 ? 'EARTH_MID' : lvl <= 40 ? 'ICE_MID' : lvl <= 50 ? 'FIRE_HIGH' : lvl <= 60 ? 'WATER_HIGH' : lvl <= 70 ? 'EARTH_HIGH' : lvl <= 80 ? 'MUTATED' : lvl <= 90 ? 'HYBRID' : 'FIRE_ELITE';
    file = pick(t.EnemySprites[bucket], idx);
  }
  return file || 'fire (5).png';
}

/** {dir,file} for the card, or null when the file is not on disk. `position` = index in the enemy array (Go's fallback rotation). */
function resolveEnemyArtLikeCombat(enemy) {
  try {
    const e = enemy || {};
    const si = Number(e.spriteIndex) || 0;
    const file = resolveEnemyFile(e.name, e.level, si > 0 ? si : (Number(e.position) || 0), !!e.isBoss);
    return fs.existsSync(path.join(ENEMY_DIR, file)) ? { dir: ENEMY_DIR, file } : null;
  } catch (err) { return null; }
}

/** which way this file's art faces, from the Go table (CENTER when unlisted) */
function facingOf(file) {
  try { return tables().SpriteFacing[String(file || '').toLowerCase()] || 'CENTER'; } catch (e) { return 'CENTER'; }
}
/** combat's rule: players on the left flip when their art faces LEFT; enemies on the right flip when theirs faces RIGHT */
const flipForPlayer = (file) => facingOf(file) === 'LEFT';
const flipForEnemy = (file) => facingOf(file) === 'RIGHT';

module.exports = { resolveEnemyFile, resolveEnemyArtLikeCombat, facingOf, flipForPlayer, flipForEnemy, sanitizeNameKey };
