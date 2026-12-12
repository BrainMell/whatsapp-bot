'use strict';
// Ludo command layer: the exports core/engine.js calls (startGame, rollDice, movePiece, showBoard, endGame, leaveGame,
// handleParticipantLeave). Rules live in ./engine, drawing in ./render, clips in ./anim - this file only does chat I/O.
//
// Contract with core/engine.js: a handler that returns { success: false, message } gets that message sent by the engine,
// so every refusal returns a message and never sends it itself (a bare { success: false } crashed with "text: undefined").
const botConfig = require('../../../botConfig');
const economy = require('../../rpg/systems/economy/economy');
const { LudoGame, normalizeJid } = require('./engine');
const R = require('./render');
const A = require('./anim');

const IDLE_MS = 30 * 60 * 1000;
const WIN_REWARD = 500;
const EMOJI = { red: '🔴', green: '🟢', yellow: '🟡', blue: '🔵' };
const activeGames = new Map();
const P = () => botConfig.getPrefix();
const marker = () => `*${botConfig.getBotName()}*\n\n`;
const tag = (jid) => '@' + normalizeJid(jid);
const uniq = (arr) => arr.filter((v, i, a) => v && a.indexOf(v) === i);
const nameOf = (jid) => { try { return economy.getDisplayName(jid) || ''; } catch (e) { return ''; } };

// ---- per-chat serialisation: two quick commands can never interleave their (async) rendering/sending --------------
const locks = new Map();
function withLock(chatId, fn) {
  const prev = locks.get(chatId) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  locks.set(chatId, tail);
  tail.then(() => { if (locks.get(chatId) === tail) locks.delete(chatId); });
  return run;
}

// ---- idle timeout (one timer per game, always cleared on teardown) ---------------------------------------------------
function armTimeout(game, sock) {
  if (sock) game.sock = sock;
  clearTimeout(game.timeout);
  game.timeout = setTimeout(async () => {
    if (activeGames.get(game.chatId) !== game) return;
    activeGames.delete(game.chatId); game.timeout = null;
    try { await game.sock.sendMessage(game.chatId, { text: marker() + `⌛ *LUDO DISSOLVED* ⌛\n\nThe game was closed after 30 minutes of inactivity.\n📊 *No contest* - no rewards awarded.\n\nStart a fresh game anytime with \`${P()} ludo start @user\`.` }); } catch (e) { /* chat gone */ }
  }, IDLE_MS);
}
function dispose(game) {
  clearTimeout(game.timeout); game.timeout = null;
  if (activeGames.get(game.chatId) === game) activeGames.delete(game.chatId);
}

// ---- sending ---------------------------------------------------------------------------------------------------------
function boardJpeg(game) { try { return R.renderBoardJpeg(game, { nameOf }); } catch (e) { console.error('[Ludo] board render failed:', e.message); return null; } }
async function sendBoard(sock, chatId, game, caption, mentions, m) {
  const image = boardJpeg(game);
  if (image) await sock.sendMessage(chatId, { image, caption, mentions }, { quoted: m });
  else await sock.sendMessage(chatId, { text: caption, mentions }, { quoted: m });
}
const sendVideo = (sock, chatId, video, caption, mentions, m) => sock.sendMessage(chatId, { video, caption, mentions, gifPlayback: true, mimetype: 'video/mp4' }, { quoted: m });
/** the hop animation (already rendering if `pending` is given); falls back to the still board if the clip fails */
async function sendMoveClip(sock, chatId, game, caption, mentions, m, pending) {
  let clip = null;
  try { clip = await (pending || A.renderMoveClip(game, { nameOf })); } catch (e) { console.error('[Ludo] move clip failed:', e.message); }
  if (clip) { try { await sendVideo(sock, chatId, clip, caption, mentions, m); return; } catch (e) { console.error('[Ludo] move clip send failed:', e.message); } }
  await sendBoard(sock, chatId, game, caption, mentions, m);
}
/** the premade dice clip - memory-cached, so this is instant once warm */
async function sendDice(sock, chatId, player, roll, caption, mentions, m, pending) {
  try { const clip = await (pending || A.getDiceClip(player.color, roll)); await sendVideo(sock, chatId, clip, caption, mentions, m); }
  catch (e) { console.error('[Ludo] dice clip failed:', e.message); await sock.sendMessage(chatId, { text: caption, mentions }, { quoted: m }); }
}

// ---- text ------------------------------------------------------------------------------------------------------------
function nextLine(game) {
  const cur = game.getCurrentPlayer();
  return `🎯 ${tag(cur.fullJid)} ${EMOJI[cur.color]} - \`${P()} ludo roll\``;
}
function narrate(game, player, mv) {
  const out = [];
  if (mv.fromBase) out.push(`${EMOJI[player.color]} Piece ${mv.move.pieceId} enters the board!`);
  for (const c of mv.captured) out.push(`⚔️ *CAPTURED!* ${tag(c.jid)}'s ${EMOJI[c.color]} piece ${c.pieceId} goes back to the yard!`);
  if (mv.reachedHome && !mv.won) out.push(`🏠 *PIECE HOME!* ${EMOJI[player.color]} piece ${mv.move.pieceId} made it to the centre!`);
  return out;
}
function afterMoveLine(game, player, mv) {
  if (!mv.extraTurn) return nextLine(game);
  const why = mv.captured.length ? 'capture' : mv.reachedHome ? 'home run' : 'rolled a 6';
  return `🔥 Extra turn (${why})! ${tag(player.fullJid)} - \`${P()} ludo roll\``;
}
function awardWin(game, winnerJid) {
  try { economy.addMoney(winnerJid, WIN_REWARD); } catch (e) { console.error('[Ludo] reward failed:', e.message); }
  try {
    const social = require('../../rpg/systems/meta/socialSystem');
    const jids = game.players.map((p) => p.fullJid);
    for (let i = 0; i < jids.length; i++) for (let j = i + 1; j < jids.length; j++) social.incrementRelationship(jids[i], jids[j], 5);
  } catch (e) { /* social is optional */ }
}
/** win animation, falling back to the still board */
async function sendVictory(sock, chatId, game, player, caption, mentions, m) {
  try {
    const wc = require('../winClips');
    if (await wc.sendWin(sock, chatId, () => wc.ludo({ name: R.cleanName(nameOf(player.fullJid), 'Player'), color: player.color }), caption, { mentions }, { quoted: m })) return;
  } catch (e) { /* fall through */ }
  await sendBoard(sock, chatId, game, caption, mentions, m);
}
async function finishWin(sock, chatId, game, player, m) {
  awardWin(game, player.fullJid);
  dispose(game);
  const caption = `👑 *VICTORY!* 👑\n${tag(player.fullJid)} ${EMOJI[player.color]} wins the match!\n💰 *Reward:* +${WIN_REWARD} Zeni\n\n🎉 All four pieces home! 🎉`;
  await sendVictory(sock, chatId, game, player, caption, [player.fullJid], m);
}

// ---- handlers --------------------------------------------------------------------------------------------------------
async function startGame(sock, chatId, starterJid, mentionedJids, BOT_MARKER, m) {
  return withLock(chatId, async () => {
    const MK = BOT_MARKER || marker();
    if (activeGames.has(chatId)) return { success: false, message: MK + `❌ A Ludo game is already in progress!\nUse \`${P()} ludo end\` to stop it.` };
    const seen = new Set(), players = [];
    for (const jid of [starterJid, ...(mentionedJids || [])]) { const n = normalizeJid(jid); if (n && !seen.has(n)) { seen.add(n); players.push(jid); } }
    if (players.length < 2 || players.length > 4) return { success: false, message: MK + '❌ Ludo needs 2-4 players!' };
    const unregistered = players.filter((j) => { try { return !economy.isRegistered(j); } catch (e) { return false; } });
    if (unregistered.length) {
      return { success: false, mentions: unregistered, message: MK + `❌ *Ludo needs registered adventurers!*\n\nNot registered yet: ${unregistered.map(tag).join(' ')}\nEveryone types \`${P()} register <nickname>\` first, then start the match.` };
    }
    const game = new LudoGame(chatId, players);
    game.sock = sock;
    activeGames.set(chatId, game);
    armTimeout(game, sock);
    A.warmDiceClips().catch(() => {});                       // premake every dice clip in the background (disk-cached)

    const list = game.players.map((p) => `${EMOJI[p.color]} ${tag(p.fullJid)} (${p.color.toUpperCase()})`).join('\n');
    const caption = `${MK}┌───────────────┐\n🎲 *LUDO STARTED!* 🎲\n└───────────────┘\n\n👥 *PLAYERS:*\n${list}\n\n📜 *RULES:*\n• Roll a 6 to bring a piece out\n• 6, capture or home = extra turn 🔥\n• Land on a lone enemy = it restarts from the yard ⚔️\n• 2 pieces together = WALL 🛡️ (can't be passed or landed on)\n• ⭐ squares and start squares are safe\n• 3 sixes in a row = BURNED ⚡\n• Exact roll needed to reach the centre 🏠\n\n🎮 *COMMANDS:*\n• \`${P()} ludo roll\`\n• \`${P()} ludo move <1-4>\`\n• \`${P()} ludo board\`\n• \`${P()} ludo end\` / \`${P()} ludo leave\` (⚠️ forfeits!)\n\nLeaving the group mid-game also counts as a forfeit.\n\n${nextLine(game)}`;
    await sendBoard(sock, chatId, game, caption, game.players.map((p) => p.fullJid), m);
    return { success: true };
  });
}

async function rollDice(sock, chatId, senderJid, BOT_MARKER, m) {
  return withLock(chatId, async () => {
    const MK = BOT_MARKER || marker();
    const game = activeGames.get(chatId);
    if (!game) return { success: false, message: MK + '❌ No active Ludo game!' };
    const player = game.getCurrentPlayer();
    if (normalizeJid(player.fullJid) !== normalizeJid(senderJid)) return { success: false, message: MK + '❌ Not your turn!' };
    if (game.isForfeited(player)) return { success: false, message: MK + '❌ You have forfeited this game!' };
    if (game.awaitingMove) {
      return { success: false, message: MK + `❌ You already rolled *${game.lastRoll}* - move a piece first (no rerolls)!\nMovable: ${game.getMovablePieces(player).join(', ')} → \`${P()} ludo move <piece>\`` };
    }
    game.sock = sock; armTimeout(game, sock);

    const r = game.rollDice();
    const dice = A.getDiceClip(player.color, r.roll).catch(() => null);        // already cached after the first game
    const rolled = `🎲 ${tag(player.fullJid)} ${EMOJI[player.color]} rolled *${r.roll}*${r.roll === 6 ? ' - SIX!' : ''}`;
    const mentions = (extra) => uniq([player.fullJid, game.getCurrentPlayer().fullJid, ...(extra || [])]);

    // a lone legal move is played for the player; start rendering its clip while the dice clip goes out
    let mv = null, pendingMove = null;
    if (!r.burned && r.movable.length === 1) {
      mv = game.movePiece(player, r.movable[0]);
      if (mv.success) { pendingMove = A.renderMoveClip(game, { nameOf }); pendingMove.catch(() => {}); }
    }
    await sendDice(sock, chatId, player, r.roll, rolled, [player.fullJid], m, dice);

    if (r.burned) {
      await sendBoard(sock, chatId, game, `${MK}⚡ *BURNED!* ⚡\nThree 6s in a row - ${tag(player.fullJid)}'s turn is lost!\n\n${nextLine(game)}`, mentions(), m);
    } else if (r.noMoves) {
      const again = r.extraTurn ? `🎲 But it's a 6 - roll again! \`${P()} ludo roll\`` : nextLine(game);
      await sendBoard(sock, chatId, game, `${MK}❌ No piece can move with a ${r.roll}.\n\n${again}`, mentions(), m);
    } else if (!mv) {
      await sendBoard(sock, chatId, game, `${MK}✅ Movable pieces: *${r.movable.join(', ')}*\n\nUse \`${P()} ludo move <piece>\`${r.extraTurn ? '\n🔥 You rolled a 6 - extra turn after this move!' : ''}`, mentions(), m);
    } else if (!mv.success) {                                // cannot happen (movable was verified) but never strand a turn
      game.passTurn();
      await sendBoard(sock, chatId, game, `${MK}❌ ${mv.error}\n\n${nextLine(game)}`, mentions(), m);
    } else {
      const lines = [`✅ Only piece ${r.movable[0]} could move - played it for you.`, ...narrate(game, player, mv)];
      if (mv.won) {
        await sendMoveClip(sock, chatId, game, `${MK}${lines.join('\n')}`, [player.fullJid], m, pendingMove);
        await finishWin(sock, chatId, game, player, m);
      } else {
        await sendMoveClip(sock, chatId, game, `${MK}${lines.join('\n')}\n\n${afterMoveLine(game, player, mv)}`, mentions(mv.captured.map((c) => c.jid)), m, pendingMove);
      }
    }
    return { success: true };
  });
}

async function movePiece(sock, chatId, senderJid, pieceNum, BOT_MARKER, m) {
  return withLock(chatId, async () => {
    const MK = BOT_MARKER || marker();
    const game = activeGames.get(chatId);
    if (!game) return { success: false, message: MK + '❌ No active Ludo game!' };
    const player = game.getPlayerByJid(senderJid);
    if (!player) return { success: false, message: MK + "❌ You're not in this game!" };
    if (normalizeJid(game.getCurrentPlayer().fullJid) !== normalizeJid(senderJid)) return { success: false, message: MK + '❌ Not your turn!' };
    const mv = game.movePiece(player, pieceNum);
    if (!mv.success) return { success: false, message: MK + `❌ ${mv.error}` };
    game.sock = sock; armTimeout(game, sock);

    const pending = A.renderMoveClip(game, { nameOf }); pending.catch(() => {});
    const lines = [`🎮 ${tag(player.fullJid)} moved piece ${pieceNum}`, ...narrate(game, player, mv)];
    if (mv.won) {
      await sendMoveClip(sock, chatId, game, `${MK}${lines.join('\n')}`, [player.fullJid], m, pending);
      await finishWin(sock, chatId, game, player, m);
    } else {
      await sendMoveClip(sock, chatId, game, `${MK}${lines.join('\n')}\n\n${afterMoveLine(game, player, mv)}`, uniq([player.fullJid, game.getCurrentPlayer().fullJid, ...mv.captured.map((c) => c.jid)]), m, pending);
    }
    return { success: true };
  });
}

async function showBoard(sock, chatId, BOT_MARKER, m) {
  return withLock(chatId, async () => {
    const MK = BOT_MARKER || marker();
    const game = activeGames.get(chatId);
    if (!game) return { success: false, message: MK + '❌ No active Ludo game!' };
    const cur = game.getCurrentPlayer();
    const hint = game.awaitingMove ? `Rolled *${game.lastRoll}* - movable: ${game.getMovablePieces(cur).join(', ')} → \`${P()} ludo move <piece>\`` : `\`${P()} ludo roll\``;
    await sendBoard(sock, chatId, game, `${MK}🎲 *LUDO BOARD*\n\nCurrent turn: ${tag(cur.fullJid)} ${EMOJI[cur.color]}\n${hint}`, [cur.fullJid], m);
    return { success: true };
  });
}

// ---- forfeits --------------------------------------------------------------------------------------------------------
/** shared tail for end / leave / group departure. Returns true if the game is over. */
async function announceForfeit(sock, chatId, game, result, verb, m) {
  const MK = marker(), leaver = result.player;
  if (game.gameOver && !result.winner) {
    dispose(game);
    await sock.sendMessage(chatId, { text: MK + '🏁 *LUDO ENDED* - everyone forfeited. No contest, no rewards.' }, m ? { quoted: m } : undefined);
    return true;
  }
  let msg = `${MK}🏃 *FORFEIT!* ${tag(leaver.fullJid)} ${verb} - their pieces are out of play.\n\n`;
  if (result.ended && result.winner) {
    msg += `👑 *VICTORY BY FORFEIT!* ${tag(result.winner.fullJid)} wins! 💰 +${WIN_REWARD} Zeni`;
    awardWin(game, result.winner.fullJid);
    dispose(game);
    await sock.sendMessage(chatId, { text: msg, mentions: [leaver.fullJid, result.winner.fullJid] }, m ? { quoted: m } : undefined);
    return true;
  }
  armTimeout(game, sock);
  msg += nextLine(game);
  await sendBoard(sock, chatId, game, msg, uniq([leaver.fullJid, game.getCurrentPlayer().fullJid]), m);
  return false;
}

async function endGame(sock, chatId, senderJid, BOT_MARKER, m) {
  return withLock(chatId, async () => {
    const MK = BOT_MARKER || marker();
    const game = activeGames.get(chatId);
    if (!game) return { success: false, message: MK + '❌ No active Ludo game!' };
    if (!game.getPlayerByJid(senderJid)) return { success: false, message: MK + '❌ Only players in the game can end it!' };
    const result = game.forfeitPlayer(senderJid);
    if (!result) { dispose(game); return { success: true }; }
    await announceForfeit(sock, chatId, game, result, 'abandoned the match', m);
    return { success: true };
  });
}
async function leaveGame(sock, chatId, senderJid, BOT_MARKER, m) {
  return withLock(chatId, async () => {
    const MK = BOT_MARKER || marker();
    const game = activeGames.get(chatId);
    if (!game) return { success: false, message: MK + '❌ No active Ludo game!' };
    if (!game.getPlayerByJid(senderJid)) return { success: false, message: MK + "❌ You're not in this game!" };
    const result = game.forfeitPlayer(senderJid);
    if (!result) return { success: false, message: MK + '❌ You already forfeited!' };
    await announceForfeit(sock, chatId, game, result, 'has left the match', m);
    return { success: true };
  });
}
/** engine hook: leaving or being removed from the group forfeits the player */
async function handleParticipantLeave(sock, chatId, leaverJid) {
  return withLock(chatId, async () => {
    const game = activeGames.get(chatId);
    if (!game) return null;
    const result = game.forfeitPlayer(leaverJid);
    if (!result) return null;
    await announceForfeit(sock, chatId, game, result, 'left the group', null);
    return result;
  });
}

module.exports = { startGame, rollDice, movePiece, showBoard, endGame, leaveGame, handleParticipantLeave, _internals: { activeGames, LudoGame, normalizeJid } };
