'use strict';
// 🔮 CORE TRAITS (2026-12-04) — permanent marks the Core earns from feats.
// The trait system existed (evolution.js TRAITS + full renderer support:
// prismatic glow, starforged ring, eclipse halo, ancient weathering) but
// nothing granted the traits. This module is the grant path: deterministic
// rules over ALREADY-persisted player state (no new storage), swept on the
// same throttle as the stage-reward sweep, plus a direct marker written by
// the spin event's legendary pull (starforged).
const { TRAITS, grantTrait } = require('./evolution');

const DAY = 86400000;

// Each rule: id = trait key in evolution.TRAITS, test(user) over persisted
// state only, hint = what earned it (shown in the announcement).
const RULES = [
  {
    id: 'starforged',
    hint: 'pulled a LEGENDARY prize from the event wheel',
    test: (u) => !!(u.core && u.core.eventLegend),
  },
  {
    id: 'prismatic',
    hint: 'bound 6 or more different summons to your soul',
    test: (u) => Array.isArray(u.summonCards) &&
      new Set((u.summonCards || []).map((e) => e && e.cardId).filter(Boolean)).size >= 6,
  },
  {
    id: 'eclipse',
    hint: 'reached level 60 — the deep dark knows your name',
    test: (u) => (Number(u.level) || 0) >= 60,
  },
  {
    id: 'ancient',
    hint: 'walked this realm for 60 days',
    test: (u) => {
      const t = u.createdAt || (u.profile && u.profile.stats && u.profile.stats.firstSeen);
      const ts = t ? (Date.parse(t) || new Date(t).getTime() || 0) : 0;
      return ts > 0 && (Date.now() - ts) >= 60 * DAY;
    },
  },
];

/** sweep: grant every earned-but-unheld trait. Returns message events; never throws. */
function evaluateTraits(deps, jid) {
  const out = [];
  try {
    const user = deps.economy.getUser(jid);
    if (!user || !user.core || !user.core.seed) return out;
    let dirty = false;
    for (const rule of RULES) {
      let earned = false;
      try { earned = !!rule.test(user); } catch (e) { earned = false; }
      if (!earned) continue;
      const added = grantTrait(user.core, rule.id);
      if (added) {
        dirty = true;
        const t = TRAITS[rule.id];
        out.push({ type: 'trait', trait: rule.id, label: t.label, desc: t.desc, source: rule.hint });
      }
    }
    if (dirty) deps.economy.scheduleSave(jid);
  } catch (e) { console.warn('[ArcaneTraits] sweep failed:', e && e.message ? e.message : e); }
  return out;
}

function traitText(events, prefix) {
  const lines = [];
  for (const e of events) {
    lines.push(`✨ *${e.label}* — ${e.desc}`);
    lines.push(`   _Earned: ${e.source}. It shows on your ${String(prefix).trim()} core and burns brighter in battle._`);
  }
  return lines.join('\n');
}

module.exports = { RULES, evaluateTraits, traitText };
