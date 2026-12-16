// Logic test for the 2026-12-16 deaf-guard fix: unlearned hours must no longer disable the guard.
// Run: node /home/ubuntu/whatsapp-bot/scripts/deaf_guard_test.js   (exits non-zero on failure)
const path = require('path');
const G = require(path.join('/home/ubuntu/whatsapp-bot', 'core/utils/deafSocketGuard.js'));

const now = Date.now();
const min = 60e3;
let fails = 0;
function check(name, got, want) {
  const ok = got === want;
  if (!ok) fails++;
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + name + ' -> ' + JSON.stringify(got) + (ok ? '' : ' (want ' + JSON.stringify(want) + ')'));
}

// Case 1 (THE BUG): verified session, ALL baseline slots null (unlearned hour), silent 50 min.
// Old code: lam==null -> action 'none' forever. New code: fallback 0.5/min -> expected=25>=6 -> reconnect.
{
  const bot = 'TEST-UNLEARNED';
  const s = G._st(bot);
  s.rates = new Array(168).fill(null);
  s.verified = true; s.lastLive = now - 50 * min; s.openedAt = now - 51 * min; s.tries = 0; s.forces = [];
  const v = G.evaluate(bot, now, true);
  check('unlearned hour, 50min silence -> reconnect', v.action, 'reconnect');
  check('reason mentions fallback', /unlearned-hour fallback/.test(v.reason || ''), true);
}

// Case 2: unlearned hour, verified, silent only 5 min -> expected 2.5 < 6, cap 15min not hit -> none.
{
  const bot = 'TEST-SHORT';
  const s = G._st(bot);
  s.rates = new Array(168).fill(null);
  s.verified = true; s.lastLive = now - 5 * min; s.openedAt = now - 6 * min; s.tries = 0; s.forces = [];
  const v = G.evaluate(bot, now, true);
  check('unlearned hour, 5min silence -> none', v.action, 'none');
}

// Case 3: unlearned hour, verified, silent 16 min -> absolute cap fires even though expected=8>=6 anyway.
{
  const bot = 'TEST-CAP';
  const s = G._st(bot);
  s.rates = new Array(168).fill(null);
  s.verified = true; s.lastLive = now - 16 * min; s.openedAt = now - 17 * min; s.tries = 0; s.forces = [];
  const v = G.evaluate(bot, now, true);
  check('unlearned hour, 16min silence -> reconnect (cap)', v.action, 'reconnect');
}

// Case 4: unlearned hour, UNVERIFIED fresh connection (just reconnected), silent 3 min -> none (verify grace).
{
  const bot = 'TEST-FRESH';
  const s = G._st(bot);
  s.rates = new Array(168).fill(null);
  s.verified = false; s.lastLive = 0; s.openedAt = now - 3 * min; s.tries = 0; s.forces = [];
  const v = G.evaluate(bot, now, true);
  check('unlearned hour, fresh open 3min -> none', v.action, 'none');
}

// Case 5: healthy learned baseline 2.0/min for this hour, verified, silent 4 min -> expected 8 >= 6 -> reconnect.
{
  const bot = 'TEST-HEALTHY';
  const s = G._st(bot);
  s.rates = new Array(168).fill(null);
  const i = new Date(now).getUTCDay() * 24 + new Date(now).getUTCHours();
  s.rates[i] = 2.0; s.rates[(i + 167) % 168] = 2.0; s.rates[(i + 1) % 168] = 2.0;
  s.verified = true; s.lastLive = now - 4 * min; s.openedAt = now - 5 * min; s.tries = 0; s.forces = [];
  const v = G.evaluate(bot, now, true);
  check('healthy baseline, 4min silence -> reconnect', v.action, 'reconnect');
}

// Case 6: healthy baseline 2.0/min, verified, silent 1 min -> expected 2 < 6 -> none.
{
  const bot = 'TEST-CALM';
  const s = G._st(bot);
  s.rates = new Array(168).fill(null);
  const i = new Date(now).getUTCDay() * 24 + new Date(now).getUTCHours();
  s.rates[i] = 2.0; s.rates[(i + 167) % 168] = 2.0; s.rates[(i + 1) % 168] = 2.0;
  s.verified = true; s.lastLive = now - 1 * min; s.openedAt = now - 2 * min; s.tries = 0; s.forces = [];
  const v = G.evaluate(bot, now, true);
  check('healthy baseline, 1min silence -> none', v.action, 'none');
}

// Case 7: socket reports closed -> never act (close handler owns reconnect).
{
  const bot = 'TEST-CLOSED';
  const s = G._st(bot);
  s.rates = new Array(168).fill(null);
  s.verified = true; s.lastLive = now - 50 * min; s.openedAt = now - 51 * min; s.tries = 0; s.forces = [];
  const v = G.evaluate(bot, now, false);
  check('socket closed -> none', v.action, 'none');
}

if (fails) { console.log('FAILED: ' + fails); process.exit(1); }
console.log('ALL TESTS PASS');
