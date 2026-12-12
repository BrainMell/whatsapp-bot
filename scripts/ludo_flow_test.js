#!/usr/bin/env node
// Player-facing flow test for core/games/ludo: real command handlers + real renderer/clips, with a fake WhatsApp socket and a
// stubbed economy/botConfig (no Mongo needed). Run: node scripts/ludo_flow_test.js
const Module = require('module'), os = require('os'), path = require('path');
const names = { '111@s.whatsapp.net': 'Lapis', '222@s.whatsapp.net': '~Alfred', '333@s.whatsapp.net': 'ace', '444@s.whatsapp.net': '~Psater' };
const wallet = {}; const registered = new Set(Object.keys(names));
const stubs = {
  economy: { isRegistered: (j) => registered.has(j), getDisplayName: (j) => names[j] || 'Player', addMoney: (j, n) => { wallet[j] = (wallet[j] || 0) + n; } },
  botConfig: { getPrefix: () => '.g', getBotName: () => 'TestBot', getDataPath: (d) => path.join(os.tmpdir(), 'ludo_flow_' + d) },
};
const orig = Module._load;
Module._load = function (req, ...rest) {
  if (/rpg\/systems\/economy\/economy$/.test(req)) return stubs.economy;
  if (/botConfig$/.test(req)) return stubs.botConfig;
  if (/socialSystem$/.test(req)) return { incrementRelationship() {} };
  return orig.call(this, req, ...rest);
};
const ludo = require('../core/games/ludo');
const { activeGames } = ludo._internals;
let pass = 0, fail = 0;
const t = (n, ok, d = '') => { (ok ? pass++ : fail++); console.log(`${ok ? 'PASS' : 'FAIL'} :: ${n}${!ok && d ? ' :: ' + d : ''}`); };
const MK = '*TestBot*\n\n', CHAT = '1203@g.us', m = { key: { id: 'x' } };
const J = ['111@s.whatsapp.net', '222@s.whatsapp.net', '333@s.whatsapp.net'];
function fakeSock() { const sent = []; return { sent, sendMessage: async (jid, c) => { sent.push({ jid, kind: c.video ? 'video' : c.image ? 'image' : 'text', caption: c.caption || c.text || '', mentions: c.mentions || [], bytes: (c.video || c.image || []).length }); return { key: { id: 'z' } }; } }; }
const fixDice = (g, faces) => { let i = 0; g.rng = () => faces[i++ % faces.length]; };
const cur = (g) => g.getCurrentPlayer().fullJid;
const last = (s, n = 1) => s.sent.slice(-n);

(async () => {
  const sock = fakeSock();
  let r = await ludo.startGame(sock, CHAT, J[0], [J[1], J[2]], MK, m);
  const g = activeGames.get(CHAT);
  t('start: success, board image sent with real @mentions', r.success && sock.sent.length === 1 && sock.sent[0].kind === 'image' && /@111/.test(sock.sent[0].caption) && sock.sent[0].mentions.length === 3 && sock.sent[0].bytes > 20000);
  t('start: 3 players seated red/green/yellow', g.players.map((p) => p.color).join() === 'red,green,yellow');
  r = await ludo.startGame(sock, CHAT, J[0], [J[1]], MK, m);
  t('start twice refused with a message', !r.success && /already in progress/.test(r.message));
  r = await ludo.startGame(fakeSock(), 'x@g.us', J[0], [], MK, m);
  t('start with 1 player refused with a message', !r.success && /2-4/.test(r.message));
  registered.delete(J[2]); r = await ludo.startGame(fakeSock(), 'y@g.us', J[0], [J[2]], MK, m); registered.add(J[2]);
  t('unregistered player refused with a message', !r.success && /registered/.test(r.message) && r.mentions.length === 1);

  r = await ludo.rollDice(sock, CHAT, J[1], MK, m);
  t('roll out of turn: returns a message (engine sends it)', !r.success && /Not your turn/.test(r.message));
  r = await ludo.movePiece(sock, CHAT, J[0], 1, MK, m);
  t('move before rolling: returns "Roll the dice first" - the moveResult crash', !r.success && /Roll the dice first/.test(r.message), JSON.stringify(r));
  r = await ludo.movePiece(sock, CHAT, '999@s.whatsapp.net', 1, MK, m);
  t('move by a stranger refused', !r.success && /not in this game/.test(r.message));

  // roll 3 with everything in the yard -> no move, turn passes
  fixDice(g, [3]); sock.sent.length = 0;
  r = await ludo.rollDice(sock, CHAT, J[0], MK, m);
  t('roll 3 in yard: dice clip then board, turn passes', r.success && sock.sent[0].kind === 'video' && sock.sent[1].kind === 'image' && /No piece can move/.test(sock.sent[1].caption) && cur(g) === J[1], JSON.stringify(sock.sent.map((s) => s.kind)));

  // roll 6 -> choose, then move -> clip, extra turn
  fixDice(g, [6]); sock.sent.length = 0;
  r = await ludo.rollDice(sock, CHAT, J[1], MK, m);
  t('roll 6: dice clip + choice board, extra turn promised', r.success && sock.sent[0].kind === 'video' && /Movable pieces/.test(sock.sent[1].caption) && g.awaitingMove);
  r = await ludo.rollDice(sock, CHAT, J[1], MK, m);
  t('second roll while a roll is pending is refused (no rerolls)', !r.success && /already rolled/.test(r.message));
  sock.sent.length = 0;
  r = await ludo.movePiece(sock, CHAT, J[1], 2, MK, m);
  t('move 2: hop clip sent, same player keeps the turn', r.success && sock.sent.length === 1 && sock.sent[0].kind === 'video' && sock.sent[0].bytes > 5000 && /Extra turn/.test(sock.sent[0].caption) && cur(g) === J[1]);
  fixDice(g, [4]);
  sock.sent.length = 0; r = await ludo.rollDice(sock, CHAT, J[1], MK, m);
  t('only one legal move -> auto-played: dice clip then hop clip, turn passes', r.success && sock.sent.length === 2 && sock.sent[0].kind === 'video' && sock.sent[1].kind === 'video' && /played it for you/.test(sock.sent[1].caption) && cur(g) === J[2], sock.sent.map((s) => s.kind).join());

  // concurrency: two rolls fired together
  fixDice(g, [2]); const s2 = fakeSock();
  const [a, b] = await Promise.all([ludo.rollDice(s2, CHAT, J[2], MK, m), ludo.rollDice(s2, CHAT, J[2], MK, m)]);
  t('two simultaneous rolls: exactly one is processed', [a, b].filter((x) => x.success).length === 1 && g.diceHistory.filter((d) => d.player === J[2]).length === 1);

  // capture narrative: green piece captures a red piece
  const g2s = fakeSock(); await ludo.startGame(g2s, 'cap@g.us', J[0], [J[1]], MK, m);
  const cg = activeGames.get('cap@g.us'); // red + yellow
  cg.players[0].pieces[0].progress = 9; cg.players[1].pieces[0].progress = 36; // red ring 9; yellow progress 36 = ring (26+36)%52 = 10
  cg.currentTurnIndex = 0; fixDice(cg, [1]); g2s.sent.length = 0;
  await ludo.rollDice(g2s, 'cap@g.us', J[0], MK, m);
  const capMsg = g2s.sent.find((s) => /CAPTURED/.test(s.caption));
  t('capture: clip caption names the victim, extra turn, victim mentioned', !!capMsg && capMsg.kind === 'video' && capMsg.mentions.includes(J[1]) && /Extra turn/.test(capMsg.caption) && cg.players[1].pieces[0].progress === -1, JSON.stringify(g2s.sent.map((s) => s.caption.slice(0, 50))));

  // win
  const wsock = fakeSock(); await ludo.startGame(wsock, 'win@g.us', J[0], [J[1]], MK, m);
  const wg = activeGames.get('win@g.us'); wg.players[0].pieces.forEach((p, i) => { p.progress = i < 3 ? 56 : 55; });
  fixDice(wg, [1]); wsock.sent.length = 0;
  r = await ludo.rollDice(wsock, 'win@g.us', J[0], MK, m);
  t('win: clip + victory message, reward paid, game removed', r.success && wallet[J[0]] === 500 && !activeGames.has('win@g.us') && wsock.sent.some((s) => /VICTORY/.test(s.caption)), JSON.stringify(wsock.sent.map((s) => s.kind + ':' + s.caption.slice(0, 30))));
  r = await ludo.rollDice(wsock, 'win@g.us', J[0], MK, m);
  t('roll after the game ended: "No active game"', !r.success && /No active/.test(r.message));

  // forfeits
  const fs = fakeSock(); await ludo.startGame(fs, 'f@g.us', J[0], [J[1], J[2]], MK, m);
  const fg = activeGames.get('f@g.us');
  r = await ludo.leaveGame(fs, 'f@g.us', J[1], MK, m);
  t('leave: forfeit announced with board, game continues', r.success && fg.isForfeited(fg.players[1]) && activeGames.has('f@g.us') && fs.sent.at(-1).kind === 'image');
  r = await ludo.leaveGame(fs, 'f@g.us', J[1], MK, m);
  t('leave twice: refused with a message', !r.success && /already forfeited/.test(r.message));
  await ludo.handleParticipantLeave(fs, 'f@g.us', J[2]);
  t('group departure forfeits -> last player wins, reward paid, game removed', !activeGames.has('f@g.us') && wallet[J[0]] === 1000 && /VICTORY BY FORFEIT/.test(fs.sent.at(-1).caption));
  r = await ludo.handleParticipantLeave(fs, 'nogame@g.us', J[0]);
  t('departure with no game is a no-op', r === null);
  const es = fakeSock(); await ludo.startGame(es, 'e@g.us', J[0], [J[1]], MK, m);
  r = await ludo.endGame(es, 'e@g.us', '999@s.whatsapp.net', MK, m);
  t('end by a non-player refused with a message', !r.success && /Only players/.test(r.message));
  r = await ludo.endGame(es, 'e@g.us', J[0], MK, m);
  t('end by a player forfeits; 2-player game ends with the other winning', r.success && !activeGames.has('e@g.us'));

  // never a bare failure (engine would send text: undefined)
  const bare = []; for (const rs of [await ludo.showBoard(sock, 'none@g.us', MK, m), await ludo.endGame(sock, 'none@g.us', J[0], MK, m), await ludo.leaveGame(sock, 'none@g.us', J[0], MK, m)]) bare.push(!rs.success && typeof rs.message === 'string' && rs.message.length > 0);
  t('every refusal carries a message', bare.every(Boolean));

  for (const [, game] of activeGames) { clearTimeout(game.timeout); }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('FLOW TEST CRASH', e.stack); process.exit(1); });
