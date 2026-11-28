'use strict';
// node scripts/sim/run_sweep.js <outDir> [categories comma list] [limit]
const fs = require('fs'), path = require('path');
const out = path.resolve(process.argv[2] || '/tmp/wasim_out'); fs.mkdirSync(out, { recursive: true });
const cats = (process.argv[3] || 'ECONOMY,PROGRESSION,RPG,GUILDS,GAMBLING,CARDS').split(',');
const limit = Number(process.argv[4] || 0);

// capture console (engine is chatty); keep it out of stdout
const buf = []; const keep = (lvl) => (...a) => { buf.push({ lvl, s: a.map((x) => (typeof x === 'string' ? x : (x && x.stack) || JSON.stringify(x))).join(' ').slice(0, 400), t: Date.now() }); if (buf.length > 20000) buf.splice(0, 10000); };
const real = { log: console.log, err: console.error };
console.log = keep('log'); console.info = keep('log'); console.warn = keep('warn'); console.error = keep('error');
process.on('uncaughtException', (e) => buf.push({ lvl: 'error', s: 'UNCAUGHT ' + (e && e.stack || e), t: Date.now() }));
process.on('unhandledRejection', (e) => buf.push({ lvl: 'error', s: 'UNHANDLED ' + (e && e.stack || e), t: Date.now() }));

const { boot } = require('./wa_sim');
const P1 = '2348011111111@s.whatsapp.net', P2 = '2348022222222@s.whatsapp.net', P3 = '2348033333333@s.whatsapp.net', G = '120363000000000001@g.us';
const ARG = (ph) => {
  const p = ph.replace(/[<>\[\]]/g, '').trim().toLowerCase();
  if (/^@|user|target/.test(p)) return '@' + P2.split('@')[0];
  if (/1-16/.test(p)) return '1'; if (/1-10/.test(p)) return '3'; if (/1-5/.test(p)) return '2'; if (/1-3/.test(p)) return '2';
  if (/amt|amount|stake|price/.test(p)) return '100';
  if (/^%$/.test(p)) return '10'; if (/time/.test(p)) return '1d';
  if (/mines/.test(p)) return '3'; if (/risk/.test(p)) return 'low'; if (/bet/.test(p)) return 'red';
  if (/h\/t/.test(p)) return 'h'; if (/h\/l/.test(p)) return 'h'; if (/r\/p\/s/.test(p)) return 'r'; if (/l\/c\/r/.test(p)) return 'l';
  if (/atk\/skill/.test(p)) return 'atk'; if (/attack\/ability/.test(p)) return 'attack'; if (/up\|learn/.test(p)) return 'up';
  if (/recruit\|member/.test(p)) return 'officer';
  if (/stat/.test(p)) return 'atk'; if (/^skill$/.test(p)) return 'slash'; if (/item/.test(p)) return 'minor_potion';
  if (/rank/.test(p)) return 'F'; if (/series|anime/.test(p)) return 'naruto'; if (/maker/.test(p)) return 'x';
  if (/emoji/.test(p)) return '🔥'; if (/name|nickname|deck/.test(p)) return 'Tester'; if (/text|msg|title|motto/.test(p)) return 'hello world';
  if (/#|id|slot|index|bag|coll|page|^n$|runeid|listing/.test(p)) return '1';
  if (p.includes('|')) return p.split('|')[0].trim();
  return '1';
};
function build(entry, prefix) {
  const cmd = String(entry.cmd || '').trim(); if (!cmd || /\.\.\./.test(cmd) || /<image>/.test(cmd)) return null;
  let u = String(entry.usage || cmd).split(' | ')[0].trim();
  if (!u.toLowerCase().startsWith(cmd.split(' ')[0].toLowerCase())) u = cmd;
  // required <...> args only; "[..]" omitted
  const phs = u.match(/<[^>]+>/g) || [];
  let line = u.replace(/\s*\[[^\]]+\]/g, '');
  for (const ph of phs) line = line.replace(ph, ARG(ph));
  line = line.replace(/<[^>]+>/g, '1').replace(/\s+/g, ' ').trim();
  return `${prefix} ${line}`;
}
const LATE = /^(guild (delete|leave|kick)|quest|solo|abyss|raid|duel|challenge|pvp|trial|combat|bounty|reset|burn|dismantle|gw |cq|war|wr)/i;
const GROUPY = /^(guild|gw|cq|war|wr|raid|cqtest|rank on|rank off|join|forcestart|status|end|abort|list|repay)/i;
const FLAG = [[/\bundefined\b/i, 'prints "undefined"'], [/\bNaN\b/, 'prints NaN'], [/\[object Object\]/, '[object Object]'], [/\bnull\b(?!\s*\))/i, 'prints null'], [/TypeError|ReferenceError|Cannot read|is not a function|at .*\.js:\d+/i, 'raw JS error shown to user'], [/\$\{[a-z]/i, 'unrendered template ${}']];

(async () => {
  const sim = await boot({ outDir: path.join(out, '_media'), settleMs: 4000 });
  for (const [j, n] of [[P1, 'Hero'], [P2, 'Mage'], [P3, 'Rogue']]) sim.seedPlayer(j, { nickname: n });
  sim.group(G, 'Sim Guild HQ', [P1, P2, P3], [P1]);
  const reg = require(path.resolve(__dirname, '../../core/utils/commandRegistry'));
  let cmds = [];
  for (const c of cats) for (const e of (reg[c] || [])) { const line = build(e, sim.prefix); if (line) cmds.push({ cat: c, line, desc: e.desc }); }
  const seen = new Set(); cmds = cmds.filter((c) => (seen.has(c.line) ? false : (seen.add(c.line), true)));
  cmds.sort((a, b) => (LATE.test(a.line.slice(sim.prefix.length + 1)) ? 1 : 0) - (LATE.test(b.line.slice(sim.prefix.length + 1)) ? 1 : 0));
  if (limit) cmds = cmds.slice(0, limit);
  real.log(`sweeping ${cmds.length} commands`);
  const results = [];
  let i = 0;
  for (const c of cmds) {
    i++;
    const body = c.line.slice(sim.prefix.length + 1);
    const grp = GROUPY.test(body);
    const chat = grp ? G : P1;
    sim.state.outDir = path.join(out, '_media'); const b0 = buf.length;
    let r;
    try { r = await sim.say({ chat, from: P1, text: c.line, name: 'Hero', quietMs: 1600, maxMs: 40000, mentions: /@\d{8,}/.test(c.line) ? [P2] : undefined }); }
    catch (e) { r = { texts: [], media: [], reacts: [], raw: [], ms: 0, err: String(e) }; }
    const errs = buf.slice(b0).filter((l) => (l.lvl === 'error' || /TypeError|ReferenceError|Cannot read|is not a function|UNCAUGHT|UNHANDLED/.test(l.s)) && !/Cannot call `|bufferCommands|Error saving system key/.test(l.s)).map((l) => l.s);
    const flags = [];
    const alltext = r.texts.join('\n') + '\n' + r.media.map((m) => m.caption || '').join('\n');
    if (!r.texts.length && !r.media.length && !r.reacts.length) flags.push('NO RESPONSE');
    for (const [re, why] of FLAG) if (re.test(alltext)) flags.push(why);
    if (errs.length) flags.push(`${errs.length} console error(s)`);
    if (r.ms > 9000) flags.push('slow ' + (r.ms / 1000).toFixed(1) + 's');
    for (const m of r.media) if (m.bytes < 3000) flags.push('tiny media ' + m.bytes + 'B');
    if (r.texts.some((t) => t.length > 3800)) flags.push('very long text');
    results.push({ i, cat: c.cat, line: c.line, chat: grp ? 'group' : 'dm', ms: r.ms, texts: r.texts, media: r.media.map((m) => ({ kind: m.kind, file: m.file && path.relative(out, m.file), bytes: m.bytes, caption: m.caption })), reacts: r.reacts, errs: errs.slice(0, 4), flags });
    if (/^(quest|solo|raid|abyss|duel|challenge|trial|pvp|combat)/i.test(body)) { try { await sim.say({ chat: P1, from: P1, text: `${sim.prefix} stop`, quietMs: 600, maxMs: 4000 }); } catch (e) {} }
    if (i % 20 === 0) { real.log(`${i}/${cmds.length}`); fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1)); }
  }
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1));
  real.log('done', results.length, 'flagged', results.filter((r) => r.flags.length).length);
  process.exit(0);
})().catch((e) => { real.err('SWEEP FAIL', e); process.exit(1); });
