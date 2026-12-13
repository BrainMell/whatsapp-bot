// Simulated-time tests for core/utils/deafSocketGuard.js (no WhatsApp, no Mongo needed).
const g = require('../core/utils/deafSocketGuard');
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const MIN = 60e3, DAY0 = Date.UTC(2026, 11, 14, 10, 0, 0); // Monday 10:00 UTC
function seed(id, day, night) { const s = g._st(id); s.rates = new Array(168).fill(night); for (let d = 0; d < 7; d++) for (let h = 8; h < 22; h++) s.rates[d * 24 + h] = day; s.idx = new Date(DAY0).getUTCDay() * 24 + 10; return s; }
function run(id, from, maxMin, onTick) { const acts = []; for (let t = from; t < from + maxMin * MIN; t += 30e3) { if (onTick) onTick(t); const v = g.evaluate(id, t, true); if (v.action !== 'none') { acts.push([Math.round((t - from) / MIN * 10) / 10, v.action, v.attempt]); if (v.action === 'exit') break; } } return acts; }

// 1) busy hours, deaf socket: reconnects fast, then escalates to a clean exit
seed('busy', 0.5, 0.01); g.onOpen('busy', DAY0); g._st('busy').lastLive = DAY0 - MIN;
const a1 = run('busy', DAY0, 90); console.log('  busy/deaf timeline (min, action, attempt):', JSON.stringify(a1));
ok(a1.length === 4 && a1[0][1] === 'reconnect' && a1[3][1] === 'exit', 'deaf busy bot: 3 reconnects then exit');
ok(a1[0][0] <= 13, 'first reconnect within ~12 min at 0.5 msg/min (old rule: 20+ min and needed an active sibling)');
ok(a1[3][0] <= 35, 'clean restart within ~35 min total');

// 2) quiet night: hours of silence must NOT trigger
seed('night', 0.5, 0.01); const s2 = g._st('night'); const NIGHT = Date.UTC(2026, 11, 14, 1, 0, 0); s2.idx = new Date(NIGHT).getUTCDay() * 24 + 1; g.onOpen('night', NIGHT);
ok(run('night', NIGHT, 300).length === 0, 'quiet hours: 5h of silence never triggers (no false positives)');

// 3) deaf, one reconnect restores delivery -> no further action
seed('rec', 0.5, 0.01); g.onOpen('rec', DAY0); g._st('rec').lastLive = DAY0 - MIN; let revived = false;
const a3 = run('rec', DAY0, 60, (t) => { if (!revived && g._st('rec').tries === 1) { revived = true; g.noteLive('rec', t + 60e3); } else if (revived && t % (2 * MIN) === 0) g.noteLive('rec', t); });
ok(a3.length === 1 && a3[0][1] === 'reconnect', 'one reconnect that restores traffic stops the escalation');

// 4) no baseline yet (new bot): guard stays out of the way
const s4 = g._st('new'); s4.rates.fill(null); g.onOpen('new', DAY0);
ok(run('new', DAY0, 120).length === 0, 'no learned baseline: guard does nothing (legacy watchdog still applies)');
process.exit(fail ? 1 : 0);
