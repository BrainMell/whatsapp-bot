'use strict';
// LUDO - command layer. Same public API as the old core/games/ludo.js (startGame, rollDice, movePiece, showBoard, endGame,
// leaveGame, handleParticipantLeave), now split into: board.js (geometry) / engine.js (rules) / render.js (board art) /
// anim.js (premade dice clips + move clips) / this file (chat messages, rewards, forfeits).
const botConfig = require('../../../botConfig');
const economy = require('../../rpg/systems/economy/economy');
const { LudoGame, normalizeJid } = require('./engine');
const render = require('./render');
const anim = require('./anim');

const activeGames = new Map();
let globalSock = null;
const IDLE_MS = 30 * 60 * 1000;
const WIN_REWARD = 500;
const EMOJI = { red: '🔴', green: '🟢', yellow: '🟡', blue: '🔵' };

const displayName = (jid) => { try { return economy.getDisplayName(jid) || ''; } catch (e) { return ''; } };
const tag = (jid) => `@${normalizeJid(jid)}`;                       // a real WhatsApp tag (needs the jid in `mentions`)
const prefix = () => botConfig.getPrefix();
const uniq = (arr) => arr.filter((v, i, a) => v && a.indexOf(v) === i);

// ---- sending helpers ----------------------------------------------------------------------------------------------
async function sendText(sock, chatId, text, mentions, m) {
  try { await sock.sendMessage(chatId, { text, mentions: mentions || [] }, m ? { quoted: m } : undefined); } catch (e) { console.warn('[Ludo] text send failed:', e && e.message); }
}
async function sendBoard(sock, chatId, game, caption, mentions, m) {
  let buf = null;
  try { buf = render.renderBoardJpeg(game, { nameOf: displayName }); }
  catch (e) {
    console.warn('[Ludo] node board render failed, trying Go service:', e && e.message);
    try { buf = await require('../../utils/goImageService').renderLudoBoard(legacyPayload(game)); } catch (e2) { buf = null; }
  }
  if (buf) { try { await sock.sendMessage(chatId, { image: buf, caption, mentions: mentions || [] }, m ? { quoted: m } : undefined); return true; } catch (e) { console.warn('[Ludo] board send failed:', e && e.message); } }
  await sendText(sock, chatId, caption, mentions, m); return false;
}
async function sendClip(sock, chatId, mp4, caption, mentions, m) {
  await sock.sendMessage(chatId, { video: mp4, mimetype: 'video/mp4', gifPlayback: true, caption, mentions: mentions || [] }, m ? { quoted: m } : undefined);
}
/** premade dice clip with the roll text; plain text if the clip is unavailable */
async function sendDice(sock, chatId, color, roll, caption, mentions, m) {
  try { await sendClip(sock, chatId, await anim.getDiceClip(color, roll), caption, mentions, m); return; } catch (e) { console.warn('[Ludo] dice clip failed:', e && e.message); }
  await sendText(sock, chatId, caption, mentions, m);
}
/** start rendering the move clip now (resolves to an mp4 Buffer, or null if it is slow/fails) */
function prepMove(game) {
  return Promise.race([anim.renderMoveClip(game, { nameOf: displayName }), new Promise((_, rej) => setTimeout(() => rej(new Error('move clip slow')), 9000))])
    .catch((e) => { console.warn('[Ludo] move clip failed, will use the still board:', e && e.message); return null; });
}
/** send a prepared move clip (hopping pawn); the still board is the fallback */
async function deliverMove(sock, chatId, game, clipPromise, caption, mentions, m) {
  const mp4 = await clipPromise;
  if (mp4) { try { await sendClip(sock, chatId, mp4, caption, mentions, m); return; } catch (e) { console.warn('[Ludo] clip send failed:', e && e.message); } }
  await sendBoard(sock, chatId, game, caption, mentions, m);
}
/** old Go-service payload, only used as a last-resort fallback renderer */
function legacyPayload(game) {
  const B = require('./board');
  return {
    players: game.players.filter((p) => !game.isForfeited(p)).map((p) => ({
      jid: p.fullJid, color: p.color, pfpUrl: '', playerName: displayName(p.fullJid), isCurrentTurn: !game.gameOver && game.getCurrentPlayer() === p,
      pieces: p.pieces.filter((pc) => !pc.forfeited).map((pc) => ({
        id: pc.id, position: B.ringIndex(p.color, pc.progress), inBase: pc.progress === -1, inHome: pc.progress === B.FINISH,
        onHomePath: pc.progress > B.LAST_RING_PROGRESS && pc.progress < B.FINISH, homePathIndex: pc.progress > B.LAST_RING_PROGRESS ? pc.progress - 51 : -1,
      })),
    })),
    lastRoll: game.lastRoll || 0,
  };
}

// ---- lifecycle ----------------------------------------------------------------------------------------------------
function armTimeout(game, sock) {
  if (sock) game.sock = sock;
  if (game.timeout) clearTimeout(game.timeout);
  game.lastAction = Date.now();
  game.timeout = setTimeout(async () => {
    if (activeGames.get(game.chatId) !== game) return;
    activeGames.delete(game.chatId);
    const s = game.sock || globalSock;
    if (s) await sendText(s, game.chatId, `*${botConfig.getBotName()}*\n\n⏰ *LUDO DISSOLVED*\n\nThe game was closed after 30 minutes of inactivity.\nNo contest - no rewards awarded.`);
  }, IDLE_MS);
  if (game.timeout.unref) game.timeout.unref();
}
function closeGame(chatId) { const g = activeGames.get(chatId); if (g && g.timeout) clearTimeout(g.timeout); activeGames.delete(chatId); }

function awardWin(winnerJid, game) {
  try { economy.addMoney(winnerJid, WIN_REWARD); } catch (e) { /* ignore */ }
  try {
    const social = require('../../rpg/systems/meta/socialSystem'); const ids = game.players.map((p) => p.fullJid);
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) social.incrementRelationship(ids[i], ids[j], 5);
  } catch (e) { /* ignore */ }
}
async function sendWin(sock, chatId, player, caption, mentions, m) {
  try {
    const wc = require('../winClips');
    const nm = displayName(player.fullJid) || 'Player';
    return await wc.sendWin(sock, chatId, () => wc.ludo({ name: nm, color: player.color }), caption, { mentions }, { quoted: m });
  } catch (e) { return false; }
}

// ---- message building ---------------------------------------------------------------------------------------------
function nextTurnLine(game) { const p = game.getCurrentPlayer(); return `▶️ ${EMOJI[p.color]} ${tag(p.fullJid)}, your turn - \`${prefix()} ludo roll\``; }

/** what happened on a move, as caption lines */
function moveLines(game, player, res) {
  const lines = [];
  const who = `${EMOJI[player.color]} ${tag(player.fullJid)}`;
  if (res.enteredFromBase) lines.push(`🚪 ${who} brings piece *${res.piece.id}* out of base!`);
  else lines.push(`${who} moves piece *${res.piece.id}* (${res.fromProgress >= 0 ? `+${res.roll}` : 'in'})`);
  for (const v of res.captured) lines.push(`💥 *CAPTURED!* ${EMOJI[v.color]} ${tag(v.jid)}'s piece *${v.pieceId}* goes back to base!`);
  if (res.reachedHome) lines.push(`🏠 *Piece ${res.piece.id} is HOME!*`);
  return lines;
}
function afterMoveLines(game, player, res) {
  if (res.won) return [`🏆 *VICTORY!* ${tag(player.fullJid)} brought all four pieces home!`, `💰 Reward: *+${WIN_REWARD} Zeni*`];
  if (res.extraTurn) {
    const why = res.roll === 6 ? 'You rolled a 6' : res.captured.length ? 'Capture bonus' : 'Home bonus';
    return [`🔥 *Extra turn!* (${why}) - \`${prefix()} ludo roll\``];
  }
  return [nextTurnLine(game)];
}
const mentionsOf = (game, extra = []) => uniq([...game.players.map((p) => p.fullJid), ...extra]);

// ---- commands -----------------------------------------------------------------------------------------------------
async function startGame(sock, chatId, starterJid, mentionedJids, BOT_MARKER, m) {
  globalSock = sock;
  if (activeGames.has(chatId)) return { success: false, message: BOT_MARKER + `❌ A Ludo game is already in progress!\nUse \`${prefix()} ludo end\` to stop it.` };
  const players = []; const seen = new Set();
  for (const jid of [starterJid, ...(mentionedJids || [])]) { const n = normalizeJid(jid); if (n && !seen.has(n)) { seen.add(n); players.push(jid); } }
  if (players.length < 2 || players.length > 4) return { success: false, message: BOT_MARKER + '❌ Ludo needs 2-4 players! Tag your friends: `ludo start @friend1 @friend2`' };
  const unregistered = players.filter((j) => { try { return !economy.isRegistered(j); } catch (e) { return true; } });
  if (unregistered.length) {
    return { success: false, mentions: unregistered, message: BOT_MARKER + `❌ *Ludo needs registered adventurers!*\n\nNot registered yet: ${unregistered.map(tag).join(' ')}\nEveryone types \`${prefix()} register <nickname>\` first, then start again.` };
  }
  const game = new LudoGame(chatId, players);
  game.sock = sock; activeGames.set(chatId, game); armTimeout(game, sock);
  anim.warmDiceClips().catch(() => {});      // make sure every dice clip exists before the first roll

  const list = game.players.map((p) => `${EMOJI[p.color]} ${tag(p.fullJid)} (${p.color.toUpperCase()})`).join('\n');
  const caption = BOT_MARKER + `🎲 *LUDO STARTED!* 🎲\n\n👥 *PLAYERS*\n${list}\n\n${nextTurnLine(game)}\n\n` +
    `📜 *RULES*\n• Roll a *6* to bring a piece out of base\n• Land on a lone enemy piece = it goes back to base\n• ⭐ squares are *safe*\n• 2 of your pieces together = a *WALL* nobody can land on or pass 🛡️\n` +
    `• A 6, a capture or a piece reaching home = *roll again*\n• Three 6s in a row = *BURNED*\n• You need the exact roll to get home\n• Pieces are numbered 1-4\n\n` +
    `🎮 *COMMANDS*\n• \`${prefix()} ludo roll\`\n• \`${prefix()} ludo move <1-4>\`\n• \`${prefix()} ludo board\`\n• \`${prefix()} ludo leave\` / \`ludo end\` (forfeits!)\n\nLeaving the group mid-game also counts as a forfeit.`;
  await sendBoard(sock, chatId, game, caption, mentionsOf(game), m);
  return { success: true };
}

async function rollDice(sock, chatId, senderJid, BOT_MARKER, m) {
  globalSock = sock;
  const game = activeGames.get(chatId);
  if (!game) return { success: false, message: BOT_MARKER + '❌ No active Ludo game!' };
  const player = game.getCurrentPlayer();
  if (game.isForfeited(player)) game.passTurn();
  if (normalizeJid(game.getCurrentPlayer().fullJid) !== normalizeJid(senderJid)) return { success: false, message: BOT_MARKER + '❌ Not your turn!' };
  if (game.awaitingMove && game.lastRoll) {
    const movable = game.getMovablePieces(player);
    if (movable.length) return { success: false, message: BOT_MARKER + `❌ You already rolled *${game.lastRoll}* - move a piece first (no rerolls)!\nMovable: *${movable.join(', ')}* → \`${prefix()} ludo move <n>\`` };
    game.awaitingMove = false;                       // stale roll with nothing playable: allow a fresh roll
  }

  const roll = game.rollDice();
  armTimeout(game, sock);
  const who = `${EMOJI[player.color]} ${tag(player.fullJid)}`;
  let diceCaption = BOT_MARKER + `🎲 ${who} rolled *${roll.roll}*${roll.roll === 6 ? ' 🔥' : ''}`;
  let secondary;                                     // second message, prepared while the dice clip is being sent
  let won = null;

  if (roll.burned) {
    game.burnTurn();
    diceCaption += `\n\n🔥 *BURNED!* Three 6s in a row - your turn is lost!`;
    secondary = () => sendBoard(sock, chatId, game, `${nextTurnLine(game)}`, mentionsOf(game), m);
  } else {
    const movable = game.getMovablePieces(player);
    if (!movable.length) {
      const sk = game.skipStuckTurn(roll.roll, roll.bonus);
      diceCaption += `\n\n🚫 No piece can move.` + (sk.extraTurn ? `\n🔥 But you rolled a 6 - roll again! \`${prefix()} ludo roll\`` : '');
      secondary = () => sendBoard(sock, chatId, game, sk.extraTurn ? `🔥 ${who} rolls again - \`${prefix()} ludo roll\`` : nextTurnLine(game), mentionsOf(game), m);
    } else if (movable.length === 1) {
      const res = game.movePiece(player, movable[0]);
      if (res.success) {
        diceCaption += `\n\n✨ Only piece *${movable[0]}* can move - auto-moving!`;
        const lines = [...moveLines(game, player, res), '', ...afterMoveLines(game, player, res)];
        const clip = prepMove(game);                  // starts rendering NOW, while the premade dice clip is on its way out
        if (res.won) { awardWin(player.fullJid, game); won = { player, text: BOT_MARKER + lines.join('\n'), clip }; }
        secondary = () => deliverMove(sock, chatId, game, clip, (res.won ? BOT_MARKER : '') + lines.join('\n'), mentionsOf(game), m);
      } else {                                         // should not happen (movable was just computed) - never strand the turn
        game.passTurn(); diceCaption += `\n\n🚫 ${res.error}`;
        secondary = () => sendBoard(sock, chatId, game, nextTurnLine(game), mentionsOf(game), m);
      }
    } else {
      diceCaption += `\n\n👉 Pick a piece: *${movable.join(', ')}* → \`${prefix()} ludo move <n>\`` + (roll.bonus ? `\n🔥 Rolled a 6 - you roll again after this move!` : '');
      secondary = () => sendBoard(sock, chatId, game, `🎯 ${who}, choose piece *${movable.join(' / ')}* (rolled ${roll.roll})`, mentionsOf(game), m);
    }
  }

  const mentions = mentionsOf(game);
  // the dice clip is premade, so it goes out immediately; the second message is rendered right behind it
  await sendDice(sock, chatId, player.color, roll.roll, diceCaption, mentions, m);
  if (won) { closeGame(chatId); await sendMoveThenWin(sock, chatId, game, won, mentions, m); return { success: true }; }
  if (secondary) await secondary();
  return { success: true };
}

/** winning move: the victory clip (or, if it is unavailable, the move clip / board) */
async function sendMoveThenWin(sock, chatId, game, won, mentions, m) {
  const sent = await sendWin(sock, chatId, won.player, won.text, mentions, m);
  if (!sent) await deliverMove(sock, chatId, game, won.clip || prepMove(game), won.text, mentions, m);
  return true;
}

async function movePiece(sock, chatId, senderJid, pieceNum, BOT_MARKER, m) {
  globalSock = sock;
  const game = activeGames.get(chatId);
  if (!game) return { success: false, message: BOT_MARKER + '❌ No active Ludo game!' };
  const player = game.getPlayerByJid(senderJid);
  if (!player) return { success: false, message: BOT_MARKER + "❌ You're not in this game!" };
  if (normalizeJid(game.getCurrentPlayer().fullJid) !== normalizeJid(senderJid)) return { success: false, message: BOT_MARKER + '❌ Not your turn!' };
  if (!game.awaitingMove) return { success: false, message: BOT_MARKER + `🎲 Roll first! \`${prefix()} ludo roll\`` };
  const id = parseInt(pieceNum, 10);
  const res = game.movePiece(player, id);
  if (!res.success) {
    const movable = game.getMovablePieces(player);
    return { success: false, message: BOT_MARKER + `❌ ${res.error}` + (movable.length ? `\nMovable: *${movable.join(', ')}*` : '') };
  }
  armTimeout(game, sock);
  const lines = [...moveLines(game, player, res), '', ...afterMoveLines(game, player, res)];
  const mentions = mentionsOf(game);
  if (res.won) {
    awardWin(player.fullJid, game); closeGame(chatId);
    await sendMoveThenWin(sock, chatId, game, { player, text: BOT_MARKER + lines.join('\n'), clip: prepMove(game) }, mentions, m);
    return { success: true };
  }
  await deliverMove(sock, chatId, game, prepMove(game), BOT_MARKER + lines.join('\n'), mentions, m);
  return { success: true };
}

async function showBoard(sock, chatId, BOT_MARKER, m) {
  globalSock = sock;
  const game = activeGames.get(chatId);
  if (!game) return { success: false, message: BOT_MARKER + '❌ No active Ludo game!' };
  const cur = game.getCurrentPlayer();
  const movable = game.awaitingMove ? game.getMovablePieces(cur) : [];
  const caption = BOT_MARKER + `🎲 *LUDO BOARD*\n\nTurn: ${EMOJI[cur.color]} ${tag(cur.fullJid)}\nLast roll: ${game.lastRoll || 'none'}\n\n` +
    (movable.length ? `Move: *${movable.join(', ')}* → \`${prefix()} ludo move <n>\`` : `\`${prefix()} ludo roll\``);
  await sendBoard(sock, chatId, game, caption, mentionsOf(game), m);
  return { success: true };
}

/** shared by end / leave / group-leave: forfeit a player and announce it */
async function applyForfeit(sock, chatId, game, jid, how, BOT_MARKER, m, quiet = false) {
  const result = game.forfeitPlayer(jid);
  if (!result) return null;
  if (game.gameOver && game.activePlayers().length === 0) {
    closeGame(chatId);
    await sendText(sock, chatId, BOT_MARKER + '🏁 *LUDO ENDED* - everyone forfeited. No contest, no rewards.', [], m);
    return result;
  }
  let msg = BOT_MARKER + `🏳️ *FORFEIT!* ${tag(result.player.fullJid)} ${how} - their pieces are out of play.\n\n`;
  const mentions = uniq([result.player.fullJid, game.getCurrentPlayer() && game.getCurrentPlayer().fullJid]);
  if (result.ended && result.winner) {
    msg += `🏆 *VICTORY BY FORFEIT!* ${tag(result.winner.fullJid)} wins! 💰 +${WIN_REWARD} Zeni`;
    awardWin(result.winner.fullJid, game); closeGame(chatId);
    await sendText(sock, chatId, msg, uniq([...mentions, result.winner.fullJid]), m);
    return result;
  }
  armTimeout(game, sock);
  msg += nextTurnLine(game);
  if (quiet) await sendText(sock, chatId, msg, mentions, m); else await sendBoard(sock, chatId, game, msg, mentionsOf(game), m);
  return result;
}

// ending is a FORFEIT, not a neutral cancel (last active player wins)
async function endGame(sock, chatId, senderJid, BOT_MARKER, m) {
  globalSock = sock;
  const game = activeGames.get(chatId);
  if (!game) return { success: false, message: BOT_MARKER + '❌ No active Ludo game!' };
  if (!game.getPlayerByJid(senderJid)) return { success: false, message: BOT_MARKER + '❌ Only players in the game can end it!' };
  const r = await applyForfeit(sock, chatId, game, senderJid, 'abandoned the match', BOT_MARKER, m);
  if (!r) { closeGame(chatId); }
  return { success: true };
}
async function leaveGame(sock, chatId, senderJid, BOT_MARKER, m) {
  globalSock = sock;
  const game = activeGames.get(chatId);
  if (!game) return { success: false, message: BOT_MARKER + '❌ No active Ludo game!' };
  if (!game.getPlayerByJid(senderJid)) return { success: false, message: BOT_MARKER + "❌ You're not in this game!" };
  const r = await applyForfeit(sock, chatId, game, senderJid, 'has left the match', BOT_MARKER, m);
  if (!r) return { success: false, message: BOT_MARKER + '❌ You already forfeited!' };
  return { success: true };
}
// engine hook: group departure (leave OR kick) forfeits the departing player
async function handleParticipantLeave(sock, chatId, leaverJid) {
  const game = activeGames.get(chatId);
  if (!game) return null;
  const player = game.getPlayerByJid(leaverJid);
  if (!player || game.isForfeited(player)) return null;
  return applyForfeit(sock || game.sock || globalSock, chatId, game, leaverJid, 'left the group', `*${botConfig.getBotName()}*\n\n`, null, true);
}

// boot-time premake of every dice clip (24 tiny mp4s, cached on disk); LUDO_PREMAKE=0 turns it off
if (process.env.LUDO_PREMAKE !== '0') { const t = setTimeout(() => { anim.warmDiceClips().catch(() => {}); }, 20000); if (t.unref) t.unref(); }

module.exports = { startGame, rollDice, movePiece, showBoard, endGame, leaveGame, handleParticipantLeave, _activeGames: activeGames, _LudoGame: LudoGame };
