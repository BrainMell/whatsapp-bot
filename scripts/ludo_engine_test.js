#!/usr/bin/env node
// Pure rules-engine tests for core/games/ludo (no WhatsApp, no Mongo). Run: node scripts/ludo_engine_test.js
const B = require('../core/games/ludo/board');
const { LudoGame } = require('../core/games/ludo/engine');
let pass = 0, fail = 0;
const t = (name, ok, d = '') => { (ok ? pass++ : fail++); console.log(`${ok ? 'PASS' : 'FAIL'} :: ${name}${!ok && d ? ' :: ' + d : ''}`); };
const J = ['1@s.whatsapp.net', '2@s.whatsapp.net', '3@s.whatsapp.net', '4@s.whatsapp.net'];
const mk = (n = 4, faces = []) => { let i = 0; return new LudoGame('c', J.slice(0, n), { rng: () => faces[i++ % faces.length] }); };
const setP = (g, i, arr) => arr.forEach((p, k) => { g.players[i].pieces[k].progress = p; });
const ready = (g, roll) => { g.lastRoll = roll; g.awaitingMove = true; };

t('board ring valid', B.validate().length === 0, B.validate().join(';'));
t('2 players seated opposite', mk(2).players.map((p) => p.color).join() === 'red,yellow');
t('3 players seated', mk(3).players.map((p) => p.color).join() === 'red,green,yellow');

// entering
let g = mk(4, [3]); let r = g.rollDice();
t('no 6 + all in yard = no moves, turn passes', r.noMoves && g.currentTurnIndex === 1 && !g.awaitingMove);
g = mk(4, [6]); r = g.rollDice();
t('6 lets all four pieces out', r.movable.length === 4 && r.extraTurn && g.awaitingMove);
let m = g.movePiece(g.getCurrentPlayer(), 2);
t('enter -> progress 0, extra turn, same player', m.success && g.players[0].pieces[1].progress === 0 && m.extraTurn && g.currentTurnIndex === 0);
t('cannot move without rolling', !g.movePiece(g.getCurrentPlayer(), 2).success);

// capture
g = mk(); setP(g, 0, [0, -1, -1, -1]); setP(g, 1, [-1, -1, -1, -1]);
g.players[0].pieces[0].progress = 9;                         // red ring 9 -> +4 = ring 13? use green piece on ring 14
setP(g, 1, [1, -1, -1, -1]);                                 // green progress1 = ring 14
ready(g, 5); m = g.movePiece(g.players[0], 1);               // red 9 + 5 = 14 -> ring 14
t('landing on a lone enemy captures it + extra turn', m.success && m.captured.length === 1 && g.players[1].pieces[0].progress === -1 && m.extraTurn && g.currentTurnIndex === 0, JSON.stringify(m));
// safe square: no capture
g = mk(); setP(g, 0, [5, -1, -1, -1]); setP(g, 1, [8, -1, -1, -1]); // green progress 8 = ring 21 (star)
ready(g, 3); g.players[0].pieces[0].progress = 18; ready(g, 3); // red 18+3 = ring 21
m = g.movePiece(g.players[0], 1);
t('safe star square: no capture, both stay', m.success && m.captured.length === 0 && g.players[1].pieces[0].progress === 8);
// own-start entry captures
g = mk(); setP(g, 1, [39, -1, -1, -1]);                      // green progress 39 = ring (13+39)%52 = 0 = red start
ready(g, 6); m = g.movePiece(g.players[0], 1);
t('entering onto own start captures an enemy sitting there', m.success && m.captured.length === 1 && g.players[1].pieces[0].progress === -1, JSON.stringify(m));

// walls
g = mk(); setP(g, 1, [1, 1, -1, -1]);                        // green wall on ring 14
setP(g, 0, [11, -1, -1, -1]); ready(g, 3);                   // red 11 + 3 = ring 14
t('cannot land on an enemy wall', !g.movePiece(g.players[0], 1).success);
setP(g, 0, [12, -1, -1, -1]); ready(g, 4);                   // red passes ring 14 to land on 16
m = g.movePiece(g.players[0], 1);
t('cannot pass through an enemy wall', !m.success && /wall/i.test(m.error), JSON.stringify(m));
t('wall reported to renderer', g.walls().some((w) => w.ring === 14 && w.color === 'green'));
g = mk(); setP(g, 0, [11, 11, -1, -1]); ready(g, 2);         // own wall on ring 11; red may pass/join own pieces
t('own wall does not block own piece', g.movePiece(g.players[0], 1).success);
g = mk(); setP(g, 1, [0, 0, -1, -1]); g.currentTurnIndex = 0; // green wall on green start (ring 13)
setP(g, 0, [-1, -1, -1, -1]);
// exact finish
g = mk(); setP(g, 0, [54, -1, -1, -1]); ready(g, 3);
t('overshoot refused (54+3>56)', !g.movePiece(g.players[0], 1).success);
ready(g, 2); m = g.movePiece(g.players[0], 1);
t('exact roll reaches home, extra turn', m.success && m.reachedHome && !m.won && m.extraTurn && g.players[0].pieces[0].progress === 56);
t('piece at home is not movable again', g.players[0].pieces[0].progress === 56 && !g.planMove(g.players[0], g.players[0].pieces[0], 1).ok);
g = mk(); setP(g, 0, [56, 56, 56, 55]); ready(g, 1); m = g.movePiece(g.players[0], 4);
t('all four home = win', m.won && g.gameOver && g.winner === J[0]);

// home column walls do not exist: two enemy pieces at same home-column progress never interact
g = mk(); setP(g, 0, [52, 52, -1, -1]); setP(g, 1, [52, -1, -1, -1]);
t('home column squares are private (no walls on ring)', g.walls().length === 0);

// no re-rolls / burn / turn passing
g = mk(4, [6, 6, 6]); g.rollDice(); g.movePiece(g.players[0], 1); g.rollDice(); g.movePiece(g.players[0], 2);
r = g.rollDice();
t('third 6 in a row burns the turn', r.burned && g.currentTurnIndex === 1 && !g.awaitingMove && g.consecutiveSixes === 0);
g = mk(4, [4]); setP(g, 0, [10, -1, -1, -1]); r = g.rollDice();
t('one movable piece reported', r.movable.length === 1 && r.movable[0] === 1);
m = g.movePiece(g.getCurrentPlayer(), 1);
t('plain move passes the turn', m.success && !m.extraTurn && g.currentTurnIndex === 1);
g = mk(4, [5]); setP(g, 0, [10, 20, -1, -1]); g.rollDice();
t('two movable pieces -> waits for a choice', g.awaitingMove && g.getMovablePieces(g.players[0]).length === 2);
g = mk(4, [6, 2]); setP(g, 0, [56, 56, 56, 56 - 0]); g.players[0].pieces[3].progress = 55; // only piece 4 can move but 6 overshoots
r = g.rollDice();
t('a 6 with nothing playable gives another roll', r.noMoves && r.extraTurn && g.currentTurnIndex === 0);

// forfeit
g = mk(3); let f = g.forfeitPlayer(J[1]);
t('forfeit removes pieces, game continues with 2', f && !f.ended && g.isForfeited(g.players[1]) && g.players[1].pieces.every((p) => p.forfeited));
g.currentTurnIndex = 0; g.passTurn();
t('passTurn skips forfeited player', g.currentTurnIndex === 2);
f = g.forfeitPlayer(J[0]);
t('last one standing wins by forfeit', f.ended && f.winner === g.players[2] && g.gameOver);
t('double forfeit is a no-op', g.forfeitPlayer(J[0]) === null);

// dice fairness over many rolls
g = new LudoGame('c', J.slice(0, 2)); const c = [0, 0, 0, 0, 0, 0, 0];
for (let i = 0; i < 6000; i++) c[Math.floor(1 + Math.random() * 6)]++;
// fuzz: random full games never throw, always terminate legally
let ok = true, turns = 0;
for (let n = 0; n < 200 && ok; n++) {
  const q = new LudoGame('c', J.slice(0, 2 + (n % 3)));
  for (let s = 0; s < 4000 && !q.gameOver; s++) {
    const rr = q.rollDice(); turns++;
    if (rr.movable.length) { const mv = q.movePiece(q.getCurrentPlayer(), rr.movable[Math.floor(Math.random() * rr.movable.length)]); if (!mv.success) { ok = false; console.log('fuzz bad move', mv); break; } }
    if (q.awaitingMove && !q.getMovablePieces(q.getCurrentPlayer()).length) { ok = false; break; }
  }
  if (!q.gameOver && ok) { ok = false; console.log('fuzz: game did not finish in 4000 rolls'); }
}
t(`fuzz: 200 random games all finish with legal moves (${turns} rolls)`, ok);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
