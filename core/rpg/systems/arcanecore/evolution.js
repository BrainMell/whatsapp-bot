'use strict';

const STAGES = [
  { id: 0, name: 'Dormant', need: { level: 0, sigils: 0, mastered: 0 }, extraRings: 0 },
  { id: 1, name: 'Awakened', need: { level: 10, sigils: 3, mastered: 0 }, extraRings: 0 },
  { id: 2, name: 'Resonant', need: { level: 25, sigils: 8, mastered: 1 }, extraRings: 1 },
  { id: 3, name: 'Ascendant', need: { level: 50, sigils: 15, mastered: 3 }, extraRings: 1 },
  { id: 4, name: 'Transcendent', need: { level: 70, sigils: 24, mastered: 6 }, extraRings: 2 },
];

const TRAITS = {
  prismatic: { label: 'Prismatic', desc: 'Light splits across every surface' },
  starforged: { label: 'Starforged', desc: 'A ring of captured starlight' },
  eclipse: { label: 'Eclipse', desc: 'A halo of consuming dark' },
  ancient: { label: 'Ancient', desc: 'Worn, weathered, older than the realm' },
};

function stageFor(level, summary) {
  let stage = STAGES[0];
  for (const s of STAGES) {
    if (
      level >= s.need.level &&
      summary.count >= s.need.sigils &&
      summary.mastered >= s.need.mastered
    ) stage = s;
  }
  return stage;
}

function progressToNext(level, summary) {
  const cur = stageFor(level, summary);
  const next = STAGES[cur.id + 1];
  if (!next) return null;
  return {
    next: next.name,
    level: { have: level, need: next.need.level },
    sigils: { have: summary.count, need: next.need.sigils },
    mastered: { have: summary.mastered, need: next.need.mastered },
  };
}

function grantTrait(coreState, trait) {
  if (!coreState || !TRAITS[trait]) return false;
  if (!Array.isArray(coreState.traits)) coreState.traits = [];
  if (coreState.traits.includes(trait)) return false;
  coreState.traits.push(trait);
  return true;
}

module.exports = { STAGES, TRAITS, stageFor, progressToNext, grantTrait };
