'use strict';
// 💾 SESSION PERSISTENCE (owner 2026-12-06: "if someone's in the middle of something and I restart the server for an update the thing
// stops ... no matter what, be it a game or an rpg or whatever, it should always continue").
// Live game sessions are plain objects in in-memory Maps, so a restart used to wipe them. This module:
//   - snapshots every registered game's sessions to <instanceDir>/sessions/<name>.json every 8 s (only when something changed)
//     and synchronously on exit / SIGINT / SIGTERM (so pm2 restart and `git pull + restart` lose nothing)
//   - restores them once the WhatsApp socket is up, re-arms their timers, and tells each chat the game was restored
// It never writes before the restore has run (an early snapshot of empty Maps would erase the saved games).
// RPG combat already has its own snapshot + auto-resume (guildAdventure.autoResumeAfterRestart); chess already persists to the system
// store; quiz is auto-resumed from its existing snapshot here. SESSION_PERSIST=0 disables everything.
const fs = require('fs');
const path = require('path');

const SPECS = new Map();
const lastJson = new Map();
let started = false, armed = false, restored = false, timer = null;
const SKIP = new Set(['sock', 'timeout', 'timer', 'timeoutId', 'nextTimerId', 'reassureTimerId', 'hardCapTimerId', 'readyTimerId']);

const dir = () => path.join(global.WA_INSTANCE_DIR || path.join(__dirname, '..', 'data'), 'sessions');
const fileOf = (name) => path.join(dir(), `${name}.json`);

function replacer() {
  const seen = new WeakSet();
  return function rep(k, v) {
    if (SKIP.has(k) || typeof v === 'function') return undefined;
    if (v instanceof Map) return { __map: [...v.entries()] };
    if (v instanceof Set) return { __set: [...v.values()] };
    if (v && typeof v === 'object') {
      if (typeof v.hasRef === 'function' || v._idleTimeout !== undefined) return undefined;          // Node Timeout objects
      if (seen.has(v)) return undefined;                                                            // circular guard
      seen.add(v);
    }
    return v;
  };
}
function reviver(k, v) {
  if (v && typeof v === 'object') { if (Array.isArray(v.__map)) return new Map(v.__map); if (Array.isArray(v.__set)) return new Set(v.__set); }
  return v;
}

function register(name, spec) { SPECS.set(name, spec); }

function snapshotOf(name, spec) {
  let entries;
  try { entries = spec.collect(); } catch (e) { return null; }
  return JSON.stringify({ v: 1, at: Date.now(), entries }, replacer());
}

function writeOne(name, json, sync) {
  const f = fileOf(name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp';
  if (sync) { fs.writeFileSync(tmp, json); fs.renameSync(tmp, f); }
  else fs.writeFile(tmp, json, (e) => { if (!e) { try { fs.renameSync(tmp, f); } catch (x) { /* next tick retries */ } } });
}

function save(sync = false) {
  if (!armed || process.env.SESSION_PERSIST === '0') return;
  for (const [name, spec] of SPECS) {
    try {
      const json = snapshotOf(name, spec);
      if (json === null) continue;
      // compare without the timestamp so an unchanged Map does not rewrite the file every 8 s
      const cmp = json.replace(/^\{"v":1,"at":\d+,/, '{');
      const empty = /"entries":\[\]\}$/.test(json);
      if (lastJson.get(name) === cmp) continue;
      lastJson.set(name, cmp);
      if (empty) { try { fs.unlinkSync(fileOf(name)); } catch (e) { /* none */ } continue; }
      writeOne(name, json, sync);
    } catch (e) { console.log(`[sessionPersist] save ${name} failed:`, e && e.message); }
  }
}

function registerAll() {
  const tryReg = (name, fn) => { try { fn(); } catch (e) { console.log(`[sessionPersist] ${name} adapter skipped:`, e && e.message); } };
  const botConfig = () => require('../../botConfig');
  const marker = () => { try { return `*${botConfig().getBotName()}*\n\n`; } catch (e) { return ''; } };

  tryReg('mahjong', () => {
    const games = require('../games/mahjong')._games;
    register('mahjong', {
      ttlMs: 6 * 3600000,
      collect: () => [...games.entries()],
      restore: (k, v) => { if (games.has(k)) return false; v.touched = Date.now(); games.set(k, v); return true; },
      notice: (k, v) => ({ chatId: k.split('|')[0], text: `🀄 The bot restarted, but ${v.name ? v.name + "'s" : 'your'} Mahjong board is restored (${(v.tiles || []).filter((t) => t.alive).length} tiles left). Carry on!` }),
    });
  });
  tryReg('tictactoe', () => {
    const P = require('../games/tictactoe')._persist;
    register('tictactoe', {
      ttlMs: 2 * 3600000,
      collect: () => [...P.activeGames.entries()],
      restore: (k, v) => { if (P.activeGames.has(k)) return false; P.activeGames.set(k, v); return true; },
      rearm: (k, v, ctx) => P.rearm(k, ctx.sock),
      notice: (k) => ({ chatId: k, text: '❌⭕ The bot restarted, but your Tic-Tac-Toe game is restored. Carry on!' }),
    });
  });
  tryReg('wordle', () => {
    const P = require('../games/wordle')._persist;
    register('wordle', {
      ttlMs: 2 * 3600000,
      collect: () => [...P.activeGames.entries()],
      restore: (k, v) => { if (P.activeGames.has(k)) return false; const g = Object.assign(Object.create(P.WordleGame.prototype), v); g.timeout = null; P.activeGames.set(k, g); return true; },
      rearm: (k, v, ctx) => { const g = P.activeGames.get(k); if (g) g.resetTimeout(ctx.sock, marker()); },
      notice: (k, v) => ({ chatId: v.chatId, text: `🟩 The bot restarted, but ${v.playerName ? v.playerName + "'s" : 'your'} Wordle is restored (${(v.guesses || []).length}/${v.maxGuesses || 6} guesses used). Carry on!` }),
    });
  });
  tryReg('ludo', () => {
    const { activeGames, LudoGame } = require('../games/ludo')._internals;
    register('ludo', {
      ttlMs: 6 * 3600000,
      collect: () => [...activeGames.entries()],
      restore: (k, v) => {
        if (activeGames.has(k)) return false;
        const g = Object.assign(Object.create(LudoGame.prototype), v);
        g.forfeited = v.forfeited instanceof Set ? v.forfeited : new Set(v.forfeited || []); g.timeout = null; g.sock = null;
        activeGames.set(k, g); return true;
      },
      rearm: (k, v, ctx) => { const g = activeGames.get(k); if (g) g.resetTimeout(ctx.sock); },
      notice: (k) => ({ chatId: k, text: '🎲 The bot restarted, but your Ludo game is restored. Carry on!' }),
    });
  });
  tryReg('scrabble', () => {
    const P = require('../games/scrabble')._persist;
    register('scrabble', {
      ttlMs: 12 * 3600000,
      collect: () => [...P.games.entries()],
      restore: (k, v) => { if (P.games.has(k)) return false; v.timer = null; P.games.set(k, v); return true; },
      rearm: (k, v, ctx) => { const g = P.games.get(k); if (!g) return; g.sock = ctx.sock; if (g.phase === 'play') { P.armTimer(g); if (P.cur(g).bot) setTimeout(() => P.botTurn(g).catch(() => {}), 2500); } },
      notice: (k) => ({ chatId: k, text: '🔤 The bot restarted, but your Scrabble game is restored. Carry on!' }),
    });
  });
}

/** after a restart, pick quizzes back up from their existing snapshot (data/quiz_resume) */
async function resumeQuizzes(sock) {
  try {
    const qdir = path.join(__dirname, '..', 'data', 'quiz_resume');
    if (!fs.existsSync(qdir)) return;
    const quiz = require('../games/quiz');
    const mark = (() => { try { return `*${require('../../botConfig').getBotName()}*\n\n`; } catch (e) { return ''; } })();
    for (const f of fs.readdirSync(qdir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(qdir, f), 'utf8'), reviver);
        if (!j || !j.chatId || Date.now() - j.at > 45 * 60000) continue;
        const r = await quiz.resumeQuiz(sock, j.chatId, j.session && j.session.askedBy, mark, '', true);
        if (r && r.message && !r.silent) await sock.sendMessage(j.chatId, { text: r.message }).catch(() => {});
        console.log(`[sessionPersist] quiz auto-resumed in ${j.chatId}`);
        await new Promise((res) => setTimeout(res, 1500));
      } catch (e) { console.log('[sessionPersist] quiz resume failed:', e && e.message); }
    }
  } catch (e) { /* none */ }
}

/** once per process, when the socket is up */
async function restore(sock) {
  if (restored || process.env.SESSION_PERSIST === '0') { return; }
  restored = true;
  const notices = new Map();
  try {
    for (const [name, spec] of SPECS) {
      let data = null;
      try { data = JSON.parse(fs.readFileSync(fileOf(name), 'utf8'), reviver); } catch (e) { continue; }
      if (!data || !Array.isArray(data.entries)) continue;
      if (Date.now() - data.at > (spec.ttlMs || 6 * 3600000)) { try { fs.unlinkSync(fileOf(name)); } catch (e) { /* ignore */ } continue; }
      let n = 0;
      for (const [k, v] of data.entries) {
        try {
          if (!spec.restore(k, v)) continue;
          n += 1;
          if (spec.rearm) { try { spec.rearm(k, v, { sock }); } catch (e) { console.log(`[sessionPersist] rearm ${name}/${k} failed:`, e && e.message); } }
          const nt = spec.notice && spec.notice(k, v);
          if (nt && nt.chatId) notices.set(`${name}|${nt.chatId}|${nt.text}`, nt);
        } catch (e) { console.log(`[sessionPersist] restore ${name}/${k} failed:`, e && e.message); }
      }
      if (n) console.log(`♻️ [sessionPersist] restored ${n} ${name} session(s)`);
    }
  } finally { armed = true; }
  for (const nt of notices.values()) {
    try { await sock.sendMessage(nt.chatId, { text: `♻️ ${nt.text}` }); } catch (e) { /* chat gone */ }
    await new Promise((r) => setTimeout(r, 1200));
  }
  await resumeQuizzes(sock);
}

function start() {
  if (started || process.env.SESSION_PERSIST === '0') return;
  started = true;
  registerAll();
  timer = setInterval(() => save(false), 8000); if (timer.unref) timer.unref();
  process.on('exit', () => save(true));
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { save(true); process.exit(0); });
  console.log(`💾 [sessionPersist] armed for: ${[...SPECS.keys()].join(', ') || '(none)'}`);
}

module.exports = { start, restore, register, save, _specs: SPECS };
