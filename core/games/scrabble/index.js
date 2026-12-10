'use strict';
// 🔤 SCRABBLE for the bot (2026-11-28).
//   .j sb                 open a lobby in this group      .j sb join | leave | go      join / leave / start (host)
//   .j sb bot [easy|normal|hard]   instant game vs the bot (works in DMs too)
//   .j sb WORD h8 a       play WORD starting at H8 (a = across, d = down); plain "WORD h8 a" works on your turn
//   .j sb pass | swap abc | rack | board | scores | hint | resign | end | dict word | top | help
// Racks are private: they arrive as an image in your DMs. Blanks are used automatically when you lack a letter.
const R = require('./rules');
const D = require('./dict');
const AI = require('./ai');
const RN = require('./render');
const system = require('../../utils/system');

const games = new Map();                 // chatId -> game
const TURN_MS = 10 * 60 * 1000;
const MAX_PLAYERS = 4;
const DEFAULT_LEVEL = 'normal';
const BOT_NAME = 'Joker Bot';

const norm = (j) => String(j || '').split('@')[0].split(':')[0];
function phoneJid(jid) { try { const lr = require('../../utils/lidResolver'); return lr.resolveToPhone(jid, global.WA_AUTH_PATH || null) || jid; } catch (e) { return jid; } }
const pid = (jid) => norm(phoneJid(jid));
const has = (g, jid) => g.players.find((p) => !p.bot && p.id === pid(jid));
const cur = (g) => g.players[g.turn];
const info = (g, after) => ({ sub: g.players.some((p) => p.bot) ? `vs ${BOT_NAME} (${g.level})` : `${g.players.length} players`, turn: g.phase === 'done' ? -1 : g.turn, turnLabel: g.phase === 'done' ? 'Game over' : `${cur(g).name} to play`, bag: g.bag.length, players: g.players.map((p) => ({ name: p.name, score: p.score, tiles: p.rack.length, bot: p.bot })) });
const mentionOf = (p) => (p.bot ? p.name : '@' + p.id);
const mentionsFor = (list) => list.filter((p) => !p.bot).map((p) => p.jid);

function find(chatId) { return games.get(chatId) || null; }
function gamesOf(jid) { const id = pid(jid); return [...games.values()].filter((g) => g.players.some((p) => !p.bot && p.id === id)); }
function retire(g) { clearTimeout(g.timer); games.delete(g.chatId); D.release(); }

// ---- scores / stats ---------------------------------------------------------------------------------------
function stat(p, fn) { try { const all = system.get('scrabble_scores', {}); const r = all[p.id] || (all[p.id] = { name: p.name, played: 0, wins: 0, best: 0, bestWord: '', bestWordScore: 0 }); r.name = p.name; fn(r); system.set('scrabble_scores', all); } catch (e) { /* best-effort */ } }
function leaderboard() {
  const rows = Object.values(system.get('scrabble_scores', {})).filter((r) => r.played > 0).sort((a, b) => b.wins - a.wins || b.best - a.best);
  if (!rows.length) return '🔤 No Scrabble games finished yet. Start one with `sb bot`!';
  return '🔤 *SCRABBLE LEADERBOARD*\n' + rows.slice(0, 10).map((r, i) => `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} ${r.name} - ${r.wins}W/${r.played}G · best game ${r.best} · top word ${r.bestWord ? `${r.bestWord.toUpperCase()} (${r.bestWordScore})` : '-'}`).join('\n');
}

const HELP = (p) => `🔤 *SCRABBLE*\n• \`${p} sb\` - open a lobby (others \`${p} sb join\`, host \`${p} sb go\`)\n• \`${p} sb bot [easy|normal|hard]\` - play the bot right now\n\n` +
  `*Playing a word:* \`${p} sb HELLO h8 a\` - first letter on H8, a = across / d = down. Or just send \`hello h8 a\` on your turn. The first word must cover the ★ (H8).\n` +
  `Extra letters you place can't spell anything invalid - bad words are just rejected, no penalty.\n` +
  `Missing a letter? A blank tile fills in for you automatically.\n\n` +
  `• \`sb pass\` · \`sb swap abc\` (needs 7+ tiles in the bag) · \`sb rack\` (resend your rack) · \`sb board\` · \`sb scores\`\n• \`sb hint\` (-20 pts, 2 per game) · \`sb dict word\` · \`sb resign\` · \`sb end\` (host) · \`sb top\`\n` +
  `🎒 Your rack comes to your DMs as an image. Use all 7 tiles for a 50-point BINGO. Turns time out after 10 minutes.\n💰 Winning pays Zeni.`;

// ---- sending ----------------------------------------------------------------------------------------------------
async function sendRack(g, p) {
  if (p.bot) return true;
  try { await g.sock.sendMessage(phoneJid(p.jid), { image: RN.rackImage(p.rack.map((t) => t), p.name, g.bag.length), caption: `🔤 *${g.chatName || 'Scrabble'}* - your rack.\nPlay in the group: \`${g.prefix} sb WORD h8 a\`` }); return true; }
  catch (e) { console.error('[scrabble] rack DM failed:', e && e.message); return false; }
}
async function say(g, text, extra = {}) { try { await g.sock.sendMessage(g.chatId, { text: (g.mark || '') + text, ...extra }); } catch (e) { /* ignore */ } }
async function postBoard(g, caption, mv, before) {
  const mentions = mentionsFor([cur(g)]);
  const cap = (g.mark || '') + caption;
  if (mv && before) {
    try { const mp4 = await RN.moveClip(before, mv, { ...info(g), after: info(g) }); await g.sock.sendMessage(g.chatId, { video: mp4, caption: cap, gifPlayback: true, mimetype: 'video/mp4', mentions }); return; }
    catch (e) { console.error('[scrabble] clip failed:', e && e.message); }
  }
  const last = mv ? new Set(mv.placed.map((p) => p.r + ',' + p.c)) : undefined;
  try { await g.sock.sendMessage(g.chatId, { image: RN.still(g.board, info(g), { last }), caption: cap, mentions }); }
  catch (e) { console.error('[scrabble] board image failed:', e && e.message); await say(g, cap + '\n\n(Board image unavailable right now - send `' + g.prefix + ' sb board` in a moment.)', { mentions }); }
}

// ---- lifecycle -------------------------------------------------------------------------------------------------
function makeGame(c, host, withBot, level) {
  const g = { chatId: c.chatId, chatName: c.chatName, sock: c.sock, prefix: c.prefix, mark: c.mark || '', phase: 'lobby', players: [], host: host.id, board: R.newBoard(), bag: [], turn: 0, scoreless: 0, first: true, started: 0, level: level || DEFAULT_LEVEL, history: [], timer: null, last: null };
  g.players.push(host);
  if (withBot) g.players.push({ id: 'bot', jid: null, name: BOT_NAME, bot: true, rack: [], score: 0, hints: 0, timeouts: 0 });
  D.retain(); games.set(c.chatId, g); return g;
}
const mkPlayer = (jid, name) => ({ id: pid(jid), jid, name: String(name || 'Player').slice(0, 20), bot: false, rack: [], score: 0, hints: 0, timeouts: 0 });

async function begin(g) {
  g.phase = 'play'; g.bag = R.newBag(); g.started = Date.now();
  for (const p of g.players) while (p.rack.length < R.C && g.bag.length) p.rack.push(g.bag.pop());
  g.turn = Math.floor(Math.random() * g.players.length);
  const failed = [];
  for (const p of g.players) if (!(await sendRack(g, p))) failed.push(p);
  await postBoard(g, `🔤 *Scrabble!* ${g.players.map((p) => mentionOf(p)).join(', ')}\n🎲 ${mentionOf(cur(g))} goes first - cover the ★ with \`${g.prefix} sb WORD h8 a\`.\n📩 Racks sent to your DMs.${failed.length ? `\n⚠️ Couldn't DM ${failed.map((p) => p.name).join(', ')} - message me anything, then send \`${g.prefix} sb rack\`.` : ''}`);
  armTimer(g); if (cur(g).bot) setTimeout(() => botTurn(g).catch((e) => console.error('[scrabble] bot', e && e.message)), 1500);
}

function armTimer(g) {
  clearTimeout(g.timer); if (g.phase !== 'play' || cur(g).bot) return;
  const who = cur(g);
  g.timer = setTimeout(async () => {
    if (g.phase !== 'play' || cur(g) !== who) return;
    who.timeouts += 1; g.scoreless += 1;
    if (who.timeouts >= 2) { await say(g, `⏰ ${mentionOf(who)} timed out twice and is out of the game.`, { mentions: mentionsFor([who]) }); await dropPlayer(g, who); return; }
    await say(g, `⏰ ${mentionOf(who)} ran out of time - turn skipped.`, { mentions: mentionsFor([who]) });
    await advance(g, null);
  }, TURN_MS); if (g.timer.unref) g.timer.unref();
}

async function dropPlayer(g, p) {
  const idx = g.players.indexOf(p); g.bag.push(...p.rack); p.rack = []; shuffleBag(g);
  const wasTurn = idx === g.turn; g.players.splice(idx, 1);
  if (idx < g.turn) g.turn -= 1; if (g.turn >= g.players.length) g.turn = 0;
  const humans = g.players.filter((x) => !x.bot);
  if (g.players.length < 2 || !humans.length) return finish(g, 'Not enough players left.');
  if (wasTurn) { await advance(g, null, true); }
}
const shuffleBag = (g) => { for (let i = g.bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [g.bag[i], g.bag[j]] = [g.bag[j], g.bag[i]]; } };

/** after a turn: check end, rotate, announce */
async function advance(g, mv, silent) {
  if (g.phase !== 'play') return;
  const p = cur(g);
  if (p && !p.rack.length && !g.bag.length) return finish(g, `${p.name} played their last tile.`);
  if (g.scoreless >= g.players.length * 2) return finish(g, 'Everyone passed twice in a row.');
  if (!silent) g.turn = (g.turn + 1) % g.players.length;
  if (!mv) await say(g, `➡️ ${mentionOf(cur(g))}'s turn`, { mentions: mentionsFor([cur(g)]) });
  armTimer(g);
  if (cur(g).bot) setTimeout(() => botTurn(g).catch((e) => console.error('[scrabble] bot', e && e.message)), 1500);
}

async function finish(g, reason) {
  if (g.phase === 'done') return; g.phase = 'done'; clearTimeout(g.timer);
  const out = g.players.find((p) => !p.rack.length);
  let pool = 0;
  for (const p of g.players) { const pen = R.rackValue(p.rack); p.penalty = pen; p.score = Math.max(0, p.score - pen); pool += pen; }
  if (out) out.score += pool;
  const ranked = g.players.slice().sort((a, b) => b.score - a.score);
  const top = ranked[0].score; const winners = ranked.filter((p) => p.score === top);
  const lines = ranked.map((p, i) => `${['🥇', '🥈', '🥉', '4.'][i]} ${mentionOf(p)} - *${p.score}*${p.penalty ? ` (-${p.penalty} tiles)` : ''}${out === p && pool ? ` (+${pool} from racks)` : ''}`);
  const humans = g.players.filter((p) => !p.bot); const botGame = g.players.some((p) => p.bot);
  const turns = g.history.filter((h) => h.p !== 'bot').length;
  let zeniNote = '';
  try {
    const economy = require('../../rpg/systems/economy/economy');
    for (const w of winners.filter((p) => !p.bot)) {
      if (turns < 4) continue;
      const mult = botGame ? ({ easy: 0.5, normal: 1, hard: 1.5 }[g.level] || 1) : 1.3;
      const amt = Math.min(2000, Math.round((200 + Math.min(w.score, 400) * 2) * mult));
      economy.addMoney(w.jid, amt, 'Scrabble win'); w.reward = amt;
    }
    if (winners.some((p) => p.reward)) zeniNote = '\n💰 ' + winners.filter((p) => p.reward).map((p) => `${p.name} +${p.reward} Zeni`).join(' · ');
  } catch (e) { /* economy optional */ }
  for (const p of humans) stat(p, (r) => { r.played += 1; if (winners.includes(p)) r.wins += 1; r.best = Math.max(r.best, p.score); });
  const bestPlay = g.history.reduce((b, h) => (h.score > (b ? b.score : 0) ? h : b), null);
  if (bestPlay && bestPlay.p !== 'bot') { const hp = humans.find((p) => p.id === bestPlay.p); if (hp) stat(hp, (r) => { if (bestPlay.score > r.bestWordScore) { r.bestWord = bestPlay.word; r.bestWordScore = bestPlay.score; } }); }
  const cap = `🏁 *GAME OVER* - ${reason}\n${lines.join('\n')}\n${winners.length > 1 ? '🤝 Tie!' : `🏆 ${mentionOf(winners[0])} wins!`}${bestPlay ? `\n⭐ Best play: ${bestPlay.word.toUpperCase()} (${bestPlay.score})` : ''}${zeniNote}\n\`${g.prefix} sb\` to play again · \`${g.prefix} sb top\``;
  const _wc = require('../winClips');
  const _wName = winners.length > 1 ? winners.map((p) => p.name).join(' & ') : winners[0].name;
  const _sent = await _wc.sendWin(g.sock, g.chatId, () => _wc.scrabble({ name: winners.length > 1 ? 'TIE' : _wName, score: winners[0].score, lines: [bestPlay ? `Best play: ${bestPlay.word.toUpperCase()} (${bestPlay.score})` : '', winners.length > 1 ? _wName : `${g.players.length} players`].filter(Boolean) }), (g.mark || '') + cap, { mentions: mentionsFor(ranked) });
  if (!_sent) { try { await g.sock.sendMessage(g.chatId, { image: RN.still(g.board, info(g)), caption: (g.mark || '') + cap, mentions: mentionsFor(ranked) }); } catch (e) { await say(g, cap); } }
  retire(g);
}

// ---- moves ------------------------------------------------------------------------------------------------------------
function draw(g, p, n) { for (let i = 0; i < n && g.bag.length; i++) p.rack.push(g.bag.pop()); }
async function commitMove(g, p, ev, wordLabel) {
  const before = g.board.map((row) => row.slice());
  R.apply(g.board, ev.placed);
  for (const u of ev.used) p.rack.splice(p.rack.indexOf(u), 1);
  draw(g, p, ev.used.length);
  p.score += ev.score; p.timeouts = 0; g.scoreless = 0; g.first = false;
  g.history.push({ p: p.id, word: ev.main, score: ev.score });
  const extra = ev.words.length > 1 ? `\n🔗 also: ${ev.words.slice(1).map((x) => `${x.w} (${x.score})`).join(', ')}` : '';
  const mv = { placed: ev.placed, score: ev.score, word: ev.main, bingo: ev.bingo, name: p.name };
  g.last = mv;
  const done = !p.rack.length && !g.bag.length;
  const next = g.players[(g.turn + 1) % g.players.length];
  const cap = `${p.bot ? '🤖' : '✅'} *${p.name}* played *${ev.main.toUpperCase()}* for *${ev.score}*${ev.bingo ? ' 🎉 BINGO!' : ''}${extra}${done ? '' : `\n➡️ ${mentionOf(next)}'s turn`}`;
  // advance turn pointer BEFORE posting so the header shows who is up next
  if (!done) g.turn = (g.turn + 1) % g.players.length;
  await postBoard(g, cap, mv, before);
  if (!p.bot) await sendRack(g, p);
  if (done) { g.turn = g.players.indexOf(p); await finish(g, `${p.name} played their last tile.`); return; }
  if (g.scoreless >= g.players.length * 2) { await finish(g, 'Everyone passed twice in a row.'); return; }
  armTimer(g);
  if (cur(g).bot) setTimeout(() => botTurn(g).catch((e) => console.error('[scrabble] bot', e && e.message)), 1500);
}

async function botTurn(g) {
  if (g.phase !== 'play' || !cur(g).bot) return;
  const p = cur(g);
  const moves = AI.movesFor(g.board, p.rack, g.first);
  const mv = AI.choose(moves, g.level);
  if (mv) { const ev = R.evaluate(g.board, p.rack, mv.word, mv.r, mv.c, mv.dir, g.first); if (ev.ok) return commitMove(g, p, ev); }
  // nothing playable: swap everything if the bag allows, else pass
  if (g.bag.length >= R.C) { const old = p.rack.splice(0); draw(g, p, old.length); g.bag.push(...old); shuffleBag(g); g.scoreless += 1; g.turn = (g.turn + 1) % g.players.length; await say(g, `🤖 ${p.name} swapped its tiles.\n➡️ ${mentionOf(cur(g))}'s turn`, { mentions: mentionsFor([cur(g)]) }); }
  else { g.scoreless += 1; g.turn = (g.turn + 1) % g.players.length; await say(g, `🤖 ${p.name} passes.\n➡️ ${mentionOf(cur(g))}'s turn`, { mentions: mentionsFor([cur(g)]) }); }
  if (g.scoreless >= g.players.length * 2) return finish(g, 'Everyone passed twice in a row.');
  armTimer(g); if (cur(g).bot) setTimeout(() => botTurn(g).catch(() => {}), 1500);
}

// ---- command parsing --------------------------------------------------------------------------------------------------
const DIRS = { a: 'a', across: 'a', r: 'a', right: 'a', h: 'a', d: 'd', down: 'd', v: 'd', vertical: 'd' };
function parsePlay(args) {
  const t = args.split(/\s+/).filter(Boolean).map((x) => x.toLowerCase());
  const ci = t.findIndex((x) => /^[a-o]\d{1,2}$/.test(x)); if (ci < 0) return null;
  const coord = R.parseCoord(t[ci]); if (!coord) return null;
  const rest = t.filter((_, i) => i !== ci); if (rest.length !== 2) return null;
  let dirTok = rest.find((x) => x.length === 1 && DIRS[x]); let word = rest.find((x) => x !== dirTok);
  if (!dirTok) { dirTok = rest.find((x) => ['across', 'down', 'right', 'vertical'].includes(x)); word = rest.find((x) => x !== dirTok); }
  if (!dirTok || !word || !/^[a-z]{2,15}$/.test(word)) return null;
  return { word, ...coord, dir: DIRS[dirTok] };
}
const PLAIN = /^\s*[a-z]{2,15}\s+[a-o]\d{1,2}\s+(a|d|across|down|r|v)\s*$|^\s*[a-o]\d{1,2}\s+(a|d|across|down|r|v)\s+[a-z]{2,15}\s*$/i;
function wantsPlain(chatId, jid, txt) {
  if (!PLAIN.test(String(txt || ''))) return false;
  const g = find(chatId); return !!(g && g.phase === 'play' && cur(g) && !cur(g).bot && cur(g).id === pid(jid));
}
async function handlePlain(c) { return playWord(c, find(c.chatId), String(c.txt).trim()); }

async function playWord(c, g, args) {
  const { m } = c; const reply = (t) => c.sock.sendMessage(c.chatId, { text: (c.mark || '') + t }, { quoted: m });
  const p = has(g, c.senderJid);
  if (!p) { await reply('You are not in this game.'); return true; }
  if (cur(g) !== p) { await reply(`⏳ It's ${cur(g).name}'s turn.`); return true; }
  const pl = parsePlay(args);
  if (!pl) { await reply(`Format: \`${g.prefix} sb HELLO h8 a\` (a = across, d = down).`); return true; }
  const ev = R.evaluate(g.board, p.rack, pl.word, pl.r, pl.c, pl.dir, g.first);
  if (!ev.ok) { await c.sock.sendMessage(c.chatId, { react: { text: '❌', key: m.key } }).catch(() => {}); await reply(`❌ ${ev.err}`); return true; }
  await commitMove(g, p, ev); return true;
}

async function handle(c) {
  const { sock, chatId, m, lowerTxt, prefix, senderJid } = c; const mark = c.mark || '';
  const pf = String(prefix || '').toLowerCase(); if (!lowerTxt.startsWith(pf + ' ')) return false;
  const rest = c.txt.slice(pf.length).trim(); const word = rest.split(/\s+/)[0].toLowerCase();
  if (!['sb', 'scrabble', 'scrab'].includes(word)) return false;
  const args = rest.slice(word.length).trim(); const a0 = (args.split(/\s+/)[0] || '').toLowerCase(); const aRest = args.slice(a0.length).trim();
  const reply = (t, extra) => sock.sendMessage(chatId, { text: mark + t, ...(extra || {}) }, { quoted: m });
  const name = m.pushName || 'Player';
  const isGroup = chatId.endsWith('@g.us');
  c = { ...c, chatName: c.chatName };

  if (a0 === 'help' || a0 === '?') { await reply(HELP(prefix)); return true; }
  if (a0 === 'top' || a0 === 'lb') { await reply(leaderboard()); return true; }
  if (a0 === 'dict' || a0 === 'check') { const w = aRest.toLowerCase().replace(/[^a-z]/g, ''); if (!w) { await reply(`Usage: \`${prefix} sb dict word\``); return true; } D.retain(); const ok = D.isWord(w); D.release(); await reply(ok ? `✅ *${w.toUpperCase()}* is valid.` : `❌ *${w.toUpperCase()}* is not in the dictionary.`); return true; }

  // DM: rack lookup / bot games only
  if (!isGroup && a0 === 'rack') {
    const mine = gamesOf(senderJid); if (!mine.length) { await reply('You are not in a Scrabble game.'); return true; }
    for (const g of mine) { const p = has(g, senderJid); await sock.sendMessage(chatId, { image: RN.rackImage(p.rack, p.name, g.bag.length), caption: mark + `🔤 Your rack (${g.chatName || 'game'}).` }); }
    return true;
  }

  let g = find(chatId);
  if (a0 === 'bot' || a0 === 'solo') {
    if (g) { await reply('A game is already running here. `' + prefix + ' sb board`'); return true; }
    const level = ['easy', 'normal', 'hard'].includes(aRest.toLowerCase()) ? aRest.toLowerCase() : DEFAULT_LEVEL;
    g = makeGame(c, mkPlayer(senderJid, name), true, level);
    await reply(`🔤 *Scrabble vs ${BOT_NAME}* (${level}). Shuffling the bag...`); await begin(g); return true;
  }
  if (!g && (a0 === '' || a0 === 'new' || a0 === 'start' || a0 === 'lobby')) {
    if (!isGroup) { await reply(`Scrabble in DMs is vs the bot: \`${prefix} sb bot\`. For friends, open a lobby in a group.`); return true; }
    g = makeGame(c, mkPlayer(senderJid, name), false);
    await reply(`🔤 *SCRABBLE LOBBY* - ${name} is hosting!\n👥 ${g.players.map((p) => p.name).join(', ')}\n\`${prefix} sb join\` to sit down (2-${MAX_PLAYERS} players) · host: \`${prefix} sb go\` · or \`${prefix} sb bot\` for solo.`); return true;
  }
  if (!g) { await reply(`No Scrabble game here. \`${prefix} sb\` opens a lobby, \`${prefix} sb bot\` plays the bot.`); return true; }

  // ---- lobby ----
  if (g.phase === 'lobby') {
    if (a0 === 'join') { if (has(g, senderJid)) { await reply('You are already in.'); return true; } if (g.players.length >= MAX_PLAYERS) { await reply('Lobby is full.'); return true; } g.players.push(mkPlayer(senderJid, name)); await reply(`✅ ${name} joined! 👥 ${g.players.map((p) => p.name).join(', ')}`); return true; }
    if (a0 === 'leave') { const p = has(g, senderJid); if (!p) return true; if (g.host === p.id) { retire(g); await reply('Lobby closed (host left).'); return true; } g.players.splice(g.players.indexOf(p), 1); await reply(`👋 ${name} left.`); return true; }
    if (a0 === 'addbot') { if (g.host !== pid(senderJid)) { await reply('Only the host can add the bot.'); return true; } if (!g.players.some((p) => p.bot)) g.players.push({ id: 'bot', jid: null, name: BOT_NAME, bot: true, rack: [], score: 0, hints: 0, timeouts: 0 }); await reply(`🤖 ${BOT_NAME} will play.`); return true; }
    if (a0 === 'go' || a0 === 'start' || a0 === 'begin') {
      if (g.host !== pid(senderJid)) { await reply('Only the host can start.'); return true; }
      if (g.players.length < 2) { await reply(`Need at least 2 players - \`${prefix} sb join\` or \`${prefix} sb addbot\`.`); return true; }
      await begin(g); return true;
    }
    if (a0 === 'end' || a0 === 'cancel') { if (g.host !== pid(senderJid)) return true; retire(g); await reply('Lobby closed.'); return true; }
    await reply(`Lobby open: ${g.players.map((p) => p.name).join(', ')}. \`${prefix} sb join\` / \`${prefix} sb go\``); return true;
  }

  // ---- in play ----
  const p = has(g, senderJid);
  if (a0 === 'board' || a0 === 'show' || a0 === '') { await sock.sendMessage(chatId, { image: RN.still(g.board, info(g), { last: g.last ? new Set(g.last.placed.map((x) => x.r + ',' + x.c)) : undefined }), caption: mark + `🔤 ${cur(g).name}'s turn${cur(g).bot ? '' : ' - ' + mentionOf(cur(g))}`, mentions: mentionsFor([cur(g)]) }, { quoted: m }); return true; }
  if (a0 === 'scores' || a0 === 'score') { await reply('🔤 ' + g.players.map((x, i) => `${i === g.turn ? '▶️ ' : ''}${x.name}: ${x.score}`).join('\n') + `\n🎒 ${g.bag.length} tiles in the bag`); return true; }
  if (!p) { await reply('You are not in this game - spectating is fine, `' + prefix + ' sb board`.'); return true; }
  if (a0 === 'rack' || a0 === 'tiles') { const ok = await sendRack(g, p); await reply(ok ? '📩 Rack sent to your DMs.' : `Couldn't DM you - send me a message first, then retry. Your rack: ${p.rack.map((t) => (t === '?' ? '*' : t)).join(' ')}`); return true; }
  if (a0 === 'resign' || a0 === 'quit' || a0 === 'leave') { await reply(`🏳️ ${name} resigned.`); await dropPlayer(g, p); return true; }
  if (a0 === 'end' || a0 === 'stop') { if (g.host !== p.id) { await reply('Only the host can end the game (or `' + prefix + ' sb resign`).'); return true; } await finish(g, 'Ended by the host.'); return true; }
  if (a0 === 'hint') {
    if (cur(g) !== p) { await reply(`⏳ It's ${cur(g).name}'s turn.`); return true; }
    if (p.hints >= 2) { await reply('No hints left this game.'); return true; }
    const best = AI.choose(AI.movesFor(g.board, p.rack, g.first, 2000), 'hard');
    p.hints += 1; p.score = Math.max(0, p.score - 20);
    const msg = best ? `💡 Best I see: *${best.word.toUpperCase()}* at ${R.coordName(best.r, best.c)} ${best.dir === 'a' ? 'across' : 'down'} for ${best.score} (-20)` : '💡 No playable word - try `swap` or `pass`.';
    try { await sock.sendMessage(phoneJid(p.jid), { text: mark + msg }); await reply('💡 Hint sent to your DMs (-20).'); } catch (e) { await reply(msg); }
    return true;
  }
  if (cur(g) !== p && ['pass', 'swap', 'play', 'p'].includes(a0)) { await reply(`⏳ It's ${cur(g).name}'s turn.`); return true; }
  if (a0 === 'pass') { g.scoreless += 1; p.timeouts = 0; g.turn = (g.turn + 1) % g.players.length; await say(g, `⏭️ ${name} passes.\n➡️ ${mentionOf(cur(g))}'s turn`, { mentions: mentionsFor([cur(g)]) }); if (g.scoreless >= g.players.length * 2) { await finish(g, 'Everyone passed twice in a row.'); return true; } armTimer(g); if (cur(g).bot) setTimeout(() => botTurn(g).catch(() => {}), 1200); return true; }
  if (a0 === 'swap' || a0 === 'exchange') {
    if (g.bag.length < R.C) { await reply('Swapping needs at least 7 tiles left in the bag.'); return true; }
    const want = aRest.toUpperCase().replace(/[^A-Z*?]/g, '').replace(/\*/g, '?').split(''); if (!want.length) { await reply(`Usage: \`${prefix} sb swap abc\` (use * for a blank)`); return true; }
    const left = p.rack.slice(); const out = [];
    for (const t of want) { const i = left.indexOf(t); if (i < 0) { await reply(`You don't have ${t === '?' ? 'a blank' : t}.`); return true; } left.splice(i, 1); out.push(t); }
    p.rack = left; draw(g, p, out.length); g.bag.push(...out); shuffleBag(g); g.scoreless += 1; p.timeouts = 0; g.turn = (g.turn + 1) % g.players.length;
    await sendRack(g, p); await say(g, `🔄 ${name} swapped ${out.length} tile${out.length > 1 ? 's' : ''}.\n➡️ ${mentionOf(cur(g))}'s turn`, { mentions: mentionsFor([cur(g)]) });
    if (g.scoreless >= g.players.length * 2) { await finish(g, 'Everyone passed twice in a row.'); return true; } armTimer(g); if (cur(g).bot) setTimeout(() => botTurn(g).catch(() => {}), 1200); return true;
  }
  const playArgs = (a0 === 'play' || a0 === 'p') ? aRest : args;
  return playWord(c, g, playArgs);
}

module.exports = { handle, handlePlain, wantsPlain, _games: games, _parsePlay: parsePlay, _persist: { games, armTimer, botTurn, cur } };
