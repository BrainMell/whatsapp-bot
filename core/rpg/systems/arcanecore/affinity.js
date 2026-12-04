'use strict';
const { disciplineOfTree } = require('./sigils');

const MAX_DISCOUNT = 0.2;
const MAX_SURCHARGE = 0.15;

function weightFor(core, discipline) {
  const w = core && core.affinity && core.affinity.weights ? core.affinity.weights[discipline] : 1;
  return Number.isFinite(w) ? w : 1;
}

function learnModifier(core, discipline) {
  const w = weightFor(core, discipline);
  const t = (w - 1.15) / 0.45;
  const costMult = t >= 0
    ? 1 - Math.min(1, t) * MAX_DISCOUNT
    : 1 + Math.min(1, -t) * MAX_SURCHARGE;
  return {
    discipline,
    weight: w,
    costMult: Math.round(costMult * 100) / 100,
    tier: w >= 1.4 ? 'resonant' : w >= 1.0 ? 'neutral' : 'foreign',
  };
}

function modifierForTree(core, treeName) {
  return learnModifier(core, disciplineOfTree(treeName));
}

function adjustedCost(core, treeName, baseCost) {
  const m = modifierForTree(core, treeName);
  return Math.max(1, Math.round(Number(baseCost) * m.costMult));
}

module.exports = { learnModifier, modifierForTree, adjustedCost, weightFor };
