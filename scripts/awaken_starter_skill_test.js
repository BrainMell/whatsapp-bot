#!/usr/bin/env node
// "Anyone who has a class holds its starter skill" - core/rpg/systems/arcanecore/awakening.js. node scripts/awaken_starter_skill_test.js
console.warn = () => {}; console.error = () => {}; console.info = () => {};
const log = console.log; let pass = 0, fail = 0;
const t = (n, ok, d = '') => { (ok ? pass++ : fail++); log(`${ok ? 'PASS' : 'FAIL'} :: ${n}${!ok && d ? ' :: ' + d : ''}`); };
const aw = require('../core/rpg/systems/arcanecore/awakening');
const cs = require('../core/rpg/systems/characters/classSystem');
const st = require('../core/rpg/systems/characters/skillTree');
const want = { FIGHTER: 'slash', SCOUT: 'quick_strike', APPRENTICE: 'fire_bolt', ACOLYTE: 'smite' };
for (const [c, id] of Object.entries(want)) { const u = { class: c, skills: {} }; const r = aw.ensureStarterSkill(u); t(`${c} gets ${id}`, r && r.id === id && u.skills[id] === 1, JSON.stringify(r)); }
t('idempotent', (() => { const u = { class: 'FIGHTER', skills: { slash: 3 } }; return aw.ensureStarterSkill(u) === null && u.skills.slash === 3; })());
t('no class = no skill', aw.ensureStarterSkill({ skills: {} }) === null && aw.ensureStarterSkill({ class: null }) === null);
const evolved = Object.keys(st.SKILL_TREES).map((id) => cs.getClassById(id)).find((c) => c && c.tier !== 'STARTER' && c.evolvedFrom && want[cs.getLineage(c.id).slice(-1)[0]]);
if (evolved) { const root = cs.getLineage(evolved.id).slice(-1)[0]; const u = { class: evolved.id, skills: {} }; const r = aw.ensureStarterSkill(u); t(`evolved ${evolved.id} gets its ancestor ${root}'s opener (${want[root]})`, r && r.id === want[root], JSON.stringify(r)); }

// the real flow: checkUnlocks (runs from engine.js on a player's messages)
const mkDeps = (user) => ({ economy: { getUser: () => user, scheduleSave() { this.saved = (this.saved || 0) + 1; } }, arcane: { snapshot: () => ({ stage: { id: 0 }, core: { affinity: {} } }) }, passiveCards: {} });
let u = { class: 'ACOLYTE', skills: {}, core: { awakened: true } }; let d = mkDeps(u);
let ev = aw.checkUnlocks(d, 'j');
t('awakened player with a class: skill granted + announced + saved', u.skills.smite === 1 && ev.some((e) => e.type === 'starterSkill') && d.economy.saved >= 1);
t('announcement text mentions it', /starter skill/i.test(aw.unlockText(ev, '.j')));
ev = aw.checkUnlocks(d, 'j'); t('second check is silent', ev.length === 0);
u = { class: 'FIGHTER', skills: {}, core: { awakened: true, classPending: true } }; aw.checkUnlocks(mkDeps(u), 'j');
t('class step still pending -> NO skill yet (new players must reach the class choice)', Object.keys(u.skills).length === 0);
u = { class: 'FIGHTER', skills: {}, core: { awakened: true, offer: { kind: 'class', ids: [] } } }; aw.checkUnlocks(mkDeps(u), 'j');
t('class offer open -> NO skill yet', Object.keys(u.skills).length === 0);
u = { class: 'FIGHTER', skills: {}, core: { awakened: false } }; aw.checkUnlocks(mkDeps(u), 'j');
t('has a class but never awakened (registration/reset/admin class) -> still gets the starter skill', u.skills.slash === 1);
u = { class: 'FIGHTER', skills: {} }; aw.checkUnlocks(mkDeps(u), 'j');
t('legacy account with no core object at all -> still gets it', u.skills.slash === 1);
u = { skills: {}, core: { awakened: false } }; aw.checkUnlocks(mkDeps(u), 'j');
t('no class -> nothing granted', Object.keys(u.skills).length === 0);
u = { skills: {}, level: 1 }; t('brand-new classless account can still choose a class', aw.canChooseClass(u) === true);
u = { class: 'FIGHTER', skills: { slash: 1 }, level: 1 }; t('...but not once a skill exists (why timing matters)', aw.canChooseClass(u) === false);
// 2026-12-15 owner report: "Your Core resonates..." popped up for people who only registered. Not awakened = silent grant, no event.
{
  const unaw = { class: 'FIGHTER', skills: {}, core: { awakened: false } }; const dn = mkDeps(unaw);
  const evn = aw.checkUnlocks(dn, 'j');
  t('registered but NOT awakened: skill still granted + saved, but NO announcement event', unaw.skills.slash === 1 && evn.length === 0 && dn.economy.saved >= 1, JSON.stringify(evn));
  const legacy = { class: 'FIGHTER', skills: {} };
  t('legacy account with no core object: granted silently', aw.checkUnlocks(mkDeps(legacy), 'j').length === 0 && legacy.skills.slash === 1);
  const awk = { class: 'FIGHTER', skills: {}, core: { awakened: true } };
  t('awakened player is still told about their starter skill', aw.checkUnlocks(mkDeps(awk), 'j').some((e) => e.type === 'starterSkill'));
}
log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
