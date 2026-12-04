'use strict';
const { DISCIPLINES } = require('./generator');

const TREE_DISCIPLINE = {
  ELEMENTAL: ['FIRE_MAGIC', 'ICE_MAGIC', 'ELEMENTS', 'NATURE', 'HARVEST'],
  DESTRUCTION: ['OFFENSE', 'RAGE', 'DESTRUCTION', 'SLAYER', 'WAR'],
  MARTIAL: ['COMBAT_MASTERY', 'COMBAT', 'PRECISION', 'BUSHIDO', 'MARTIAL', 'ASSASSINATION', 'EVASION', 'ZEN'],
  DEFENSE: ['DEFENSE', 'GUARD', 'GUARDIAN', 'PROTECTION'],
  SUPPORT: ['HEALING', 'HOLY', 'HOLY_MAGIC', 'HOLINESS', 'DIVINE', 'MUSIC', 'GOLD', 'WEALTH', 'COMMAND', 'DOMINION'],
  SHADOW: ['SHADOW', 'DARK', 'UNDEATH', 'DEATH', 'VOID'],
  ARCANE: ['ARCANE_MAGIC', 'ARCANE', 'TIME', 'TECH', 'MASTERY'],
  TRANSFORM: ['DRACO', 'BROOD', 'ASCENSION', 'ASCENDANCY', 'IMMORTALITY'],
};

const TREE_LOOKUP = {};
for (const [d, trees] of Object.entries(TREE_DISCIPLINE)) for (const t of trees) TREE_LOOKUP[t] = d;

const KEYWORDS = [
  [/FIRE|ICE|FROST|ELEM|NATURE|STORM|EARTH|WIND|WATER/, 'ELEMENTAL'],
  [/RAGE|DESTR|SLAY|WAR|BLAST|OFFENS/, 'DESTRUCTION'],
  [/DEF|GUARD|SHIELD|PROTECT|WARD/, 'DEFENSE'],
  [/HEAL|HOLY|DIVINE|SAINT|MUSIC|SUPPORT|BLESS/, 'SUPPORT'],
  [/SHADOW|DARK|DEATH|UNDEAD|VOID|NECRO/, 'SHADOW'],
  [/DRAC|BROOD|ASCEN|MORPH|SHAPE/, 'TRANSFORM'],
  [/ARCANE|TIME|TECH|MAGIC|SPELL/, 'ARCANE'],
];

function disciplineOfTree(treeName) {
  const key = String(treeName || '').toUpperCase();
  if (TREE_LOOKUP[key]) return TREE_LOOKUP[key];
  for (const [re, d] of KEYWORDS) if (re.test(key)) return d;
  return 'MARTIAL';
}

let _index = null;
let _indexTrees = null;

function buildIndex(skillTree) {
  const trees = skillTree.SKILL_TREES;
  if (_index && _indexTrees === trees && _index.size) return _index;
  const map = new Map();
  for (const [classId, tree] of Object.entries(trees)) {
    for (const [treeName, t] of Object.entries(tree.trees || {})) {
      for (const [skillId, sk] of Object.entries(t.skills || {})) {
        if (!map.has(skillId)) map.set(skillId, []);
        map.get(skillId).push({
          classId,
          treeName,
          name: sk.name || skillId,
          tier: sk.tier || 1,
          maxLevel: sk.maxLevel || 1,
          ultimate: !!(sk.isUltimate || sk.ultimate),
        });
      }
    }
  }
  _index = map;
  _indexTrees = trees;
  return map;
}

function resolveSkill(index, skillId, lineage) {
  const list = index.get(skillId);
  if (!list || !list.length) return null;
  if (lineage && lineage.length) {
    const up = lineage.map((c) => String(c).toUpperCase());
    for (const hit of list) if (up.includes(hit.classId)) return hit;
  }
  return list[0];
}

function buildSigils(user, skillTree, classSystem) {
  const out = [];
  if (!user || !user.skills || typeof user.skills !== 'object') return out;
  let lineage = null;
  try { lineage = user.class ? classSystem.getLineage(user.class) : null; } catch (e) { lineage = null; }
  const index = buildIndex(skillTree);
  for (const [skillId, lvl] of Object.entries(user.skills)) {
    const level = Number(lvl) || 0;
    if (level <= 0) continue;
    const def = resolveSkill(index, skillId, lineage);
    const maxLevel = def ? def.maxLevel : Math.max(level, 1);
    out.push({
      id: skillId,
      name: def ? def.name : skillId,
      discipline: def ? disciplineOfTree(def.treeName) : 'MARTIAL',
      tier: def ? def.tier : 1,
      level,
      maxLevel,
      mastered: level >= maxLevel,
      ultimate: def ? def.ultimate : false,
      equipped: Array.isArray(user.equippedSkills) ? user.equippedSkills.includes(skillId) : false,
    });
  }
  out.sort((a, b) => (a.discipline < b.discipline ? -1 : a.discipline > b.discipline ? 1 : a.id < b.id ? -1 : 1));
  return out;
}

function ringForDiscipline(discipline, ringCount) {
  const i = DISCIPLINES.indexOf(discipline);
  return (i < 0 ? 0 : i) % Math.max(1, ringCount);
}

function summarize(sigils) {
  const byDiscipline = {};
  for (const d of DISCIPLINES) byDiscipline[d] = 0;
  let mastered = 0;
  let ultimates = 0;
  for (const s of sigils) {
    byDiscipline[s.discipline] += 1;
    if (s.mastered) mastered += 1;
    if (s.ultimate) ultimates += 1;
  }
  return { count: sigils.length, mastered, ultimates, byDiscipline };
}

function disciplineOfSkill(user, skillId, skillTree, classSystem) {
  let lineage = null;
  try { lineage = user && user.class ? classSystem.getLineage(user.class) : null; } catch (e) { lineage = null; }
  const def = resolveSkill(buildIndex(skillTree), skillId, lineage);
  return def ? disciplineOfTree(def.treeName) : null;
}

module.exports = { disciplineOfSkill, disciplineOfTree, buildSigils, ringForDiscipline, summarize, TREE_DISCIPLINE };
