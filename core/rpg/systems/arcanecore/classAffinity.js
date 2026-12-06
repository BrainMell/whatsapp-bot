'use strict';
const generator = require('./generator');
const { disciplineOfTree } = require('./sigils');

const ATTUNED_MIN = 1.5;
const KIN_MIN = 1.3;
const ATTUNED_BONUS = 1.08;
const KIN_BONUS = 1.04;

const classSys = () => require('../characters/classSystem');
const trees = () => require('../characters/skillTree').SKILL_TREES || {};

const cache = new Map();

function tierOf(score) {
  return score >= ATTUNED_MIN ? 'attuned' : score >= KIN_MIN ? 'kin' : 'neutral';
}

function disciplinesOfClass(classId) {
  const t = trees()[String(classId || '').toUpperCase()];
  if (!t || !t.trees) return [];
  return Object.keys(t.trees).map(disciplineOfTree);
}

function scoreFor(core, classId) {
  const ds = disciplinesOfClass(classId);
  if (!ds.length) return 1;
  const w = core.affinity.weights;
  const sum = ds.reduce((a, d) => a + (Number.isFinite(w[d]) ? w[d] : 1), 0);
  return Math.round((sum / ds.length) * 100) / 100;
}

function advancedClasses() {
  const all = classSys().getAllClasses();
  return Object.values(all).filter((c) => c && c.tier && c.tier !== 'STARTER');
}

function rank(core) {
  const key = core.seed || JSON.stringify(core.affinity.weights);
  if (cache.has(key)) return cache.get(key);
  const list = advancedClasses().map((c) => {
    const score = scoreFor(core, c.id);
    return { id: c.id, name: c.name, icon: c.icon, tier: c.tier, score, fit: tierOf(score) };
  }).sort((a, b) => b.score - a.score);
  if (cache.size > 200) cache.clear();
  cache.set(key, list);
  return list;
}

function multFor(core, classId) {
  try {
    const c = classSys().getClassById(classId);
    if (!c || c.tier === 'STARTER') return 1;
    const f = tierOf(scoreFor(core, classId));
    return f === 'attuned' ? ATTUNED_BONUS : f === 'kin' ? KIN_BONUS : 1;
  } catch (e) { return 1; }
}

module.exports = { rank, multFor, scoreFor, tierOf, ATTUNED_MIN, KIN_MIN, ATTUNED_BONUS, KIN_BONUS };
