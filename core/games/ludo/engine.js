'use strict';
// Ludo rules engine - pure game state, no chat/render/network code.
// Rules: roll a 6 to leave base; three 6s in a row burns the turn; two pieces of one colour on a square form a WALL that
// nobody can land on OR pass; landing on a lone opponent piece sends it back to base (not on safe squares); a 6, a capture
// or a piece reaching home gives an extra roll; first player to bring all four pieces home wins.
const crypto = require('crypto');
const B = require('./board');

const normalizeJid = (jid) => String(jid || '').split('@')[0].split(':')[0];
// opposite corners for 2 players, evenly spread for 3
const seatColors = (n) => (n <= 2 ? ['red', 'yellow'] : n === 3 ? ['red', 'green', 'yellow'] : ['red', 'green', 'yellow', 'blue']);

class LudoGame {
  constructor(chatId, playerJids, opts = {}) {
    this.chatId = chatId;
    this.rng = opts.rng || (() => crypto.randomInt(1, 7));
    const colors = seatColors(playerJids.length);
    this.players = playerJids.map((jid, i) => ({
      jid, fullJid: jid, color: colors[i],
      pieces: [1, 2, 3, 4].map((id) => ({ id, progress: -1, forfeited: false })),
    }));
    this.currentTurnIndex = 0;
    this.lastRoll = 0;
    this.consecutiveSixes = 0;
    this.awaitingMove = false;       // a live roll exists and has not been played yet
    this.forfeited = new Set();
    this.gameOver = false;
    this.winner = null;
    this.created = Date.now();
    this.lastAction = Date.now();
    this.lastMove = null;            // { color, pieceId, fromProgress, toProgress, captured: [...] } for the board highlight
  }

  // ---- players / turns -------------------------------------------------------------------------------------------
  getCurrentPlayer() { return this.players[this.currentTurnIndex]; }
  getPlayerByJid(jid) { const t = normalizeJid(jid); return this.players.find((p) => normalizeJid(p.jid) === t || normalizeJid(p.fullJid) === t); }
  isForfeited(player) { return this.forfeited.has(normalizeJid(player.jid)); }
  activePlayers() { return this.players.filter((p) => !this.isForfeited(p)); }
  nextTurnSkipForfeited() {
    for (let i = 0; i < this.players.length; i++) {
      this.currentTurnIndex = (this.currentTurnIndex + 1) % this.players.length;
      if (!this.isForfeited(this.players[this.currentTurnIndex])) return true;
    }
    return false;
  }
  /** hand the dice to the next player */
  passTurn() { this.awaitingMove = false; this.consecutiveSixes = 0; this.nextTurnSkipForfeited(); }

  /** Mark a player as forfeited: pieces leave the board, the turn moves on, and the game ends if < 2 players remain. */
  forfeitPlayer(jid) {
    const player = this.getPlayerByJid(jid);
    if (!player || this.isForfeited(player)) return null;
    this.forfeited.add(normalizeJid(player.jid));
    player.pieces.forEach((pc) => { pc.progress = -1; pc.forfeited = true; });
    const active = this.activePlayers();
    const ended = active.length < 2;
    let winner = null;
    if (ended && active.length === 1) { winner = active[0]; this.gameOver = true; this.winner = winner.fullJid; }
    else if (ended) { this.gameOver = true; this.winner = null; }
    if (!ended && this.isForfeited(this.getCurrentPlayer())) { this.passTurn(); }
    return { ended, winner, player };
  }

  // ---- dice ------------------------------------------------------------------------------------------------------
  /** Roll for the current player. Caller must have checked `awaitingMove` (no rerolls). */
  rollDice() {
    const roll = this.rng();
    this.lastRoll = roll;
    this.awaitingMove = true;
    if (roll === 6) {
      this.consecutiveSixes++;
      if (this.consecutiveSixes >= 3) return { roll, burned: true, bonus: false };
      return { roll, burned: false, bonus: true };
    }
    this.consecutiveSixes = 0;
    return { roll, burned: false, bonus: false };
  }

  // ---- moves -----------------------------------------------------------------------------------------------------
  /** pieces of every OTHER colour standing on ring square `ring` -> [{player, piece}] */
  piecesOnRing(ring, exceptPlayer = null) {
    const out = [];
    for (const pl of this.players) {
      if (this.isForfeited(pl) || pl === exceptPlayer) continue;
      for (const pc of pl.pieces) if (!pc.forfeited && B.ringIndex(pl.color, pc.progress) === ring) out.push({ player: pl, piece: pc });
    }
    return out;
  }
  /** a wall = two or more pieces of ONE other colour on the square */
  wallAt(ring, exceptPlayer) {
    const by = {};
    for (const { player } of this.piecesOnRing(ring, exceptPlayer)) by[player.color] = (by[player.color] || 0) + 1;
    return Object.keys(by).find((c) => by[c] >= 2) || null;
  }

  /** Where would this piece go with `roll`? Pure - changes nothing. null when illegal. */
  planMove(player, piece, roll = this.lastRoll) {
    if (!piece || piece.forfeited || this.isForfeited(player) || !(roll >= 1 && roll <= 6)) return null;
    const from = piece.progress;
    if (from === B.FINISH) return null;
    let to;
    if (from === -1) { if (roll !== 6) return null; to = 0; }
    else { to = from + roll; if (to > B.FINISH) return null; }          // exact roll needed to finish
    const steps = [];
    for (let q = from + 1; q <= to; q++) steps.push(q);
    for (const q of steps) {                                             // walls block landing AND passing
      const ring = B.ringIndex(player.color, q);
      if (ring >= 0 && this.wallAt(ring, player)) return { blockedBy: this.wallAt(ring, player) , blocked: true };
    }
    const captures = [];
    const landRing = B.ringIndex(player.color, to);
    if (landRing >= 0 && !B.isSafe(landRing)) captures.push(...this.piecesOnRing(landRing, player));
    return { blocked: false, from, to, steps, captures, entering: from === -1, finishes: to === B.FINISH };
  }

  getMovablePieces(player) {
    if (this.isForfeited(player) || !this.lastRoll) return [];
    return player.pieces.filter((pc) => { const pl = this.planMove(player, pc); return pl && !pl.blocked; }).map((pc) => pc.id);
  }

  /** Play the live roll with one piece. Returns a result the command layer turns into messages/animations. */
  movePiece(player, pieceId) {
    if (this.gameOver) return { success: false, error: 'This game is over.' };
    if (this.isForfeited(player)) return { success: false, error: 'You have forfeited this game!' };
    if (!this.awaitingMove || !this.lastRoll) return { success: false, error: 'Roll the dice first!' };
    const piece = player.pieces.find((p) => p.id === Number(pieceId));
    if (!piece) return { success: false, error: 'Pick a piece number from 1 to 4.' };
    const plan = this.planMove(player, piece);
    if (!plan) return { success: false, error: piece.progress === -1 ? 'That piece is still in base - you need a 6 to bring it out.' : piece.progress === B.FINISH ? 'That piece is already home!' : 'That piece needs an exact roll to get home.' };
    if (plan.blocked) return { success: false, error: `A ${plan.blockedBy.toUpperCase()} wall is in the way!` };

    const roll = this.lastRoll;
    const fromProgress = piece.progress;
    piece.progress = plan.to;
    const captured = [];
    for (const { player: vp, piece: vc } of plan.captures) { vc.progress = -1; captured.push({ jid: vp.fullJid, color: vp.color, pieceId: vc.id }); }
    const won = player.pieces.every((p) => p.progress === B.FINISH);
    if (won) { this.gameOver = true; this.winner = player.fullJid; }

    const rolledSix = roll === 6;                     // a burned third six never reaches here, so this six is a real bonus
    const extraTurn = !won && (rolledSix || captured.length > 0 || plan.finishes);
    this.awaitingMove = false;
    if (!extraTurn && !won) this.passTurn();
    this.lastMove = { color: player.color, jid: player.fullJid, pieceId: piece.id, fromProgress, toProgress: plan.to, steps: plan.steps, captured };
    return { success: true, piece, plan, fromProgress, toProgress: plan.to, captured, reachedHome: plan.finishes, enteredFromBase: plan.entering, won, extraTurn, roll };
  }

  /** after a roll with nothing playable: a 6 rolls again, otherwise the turn passes */
  skipStuckTurn(roll, bonus) {
    this.awaitingMove = false;
    if (bonus) return { extraTurn: true };
    this.passTurn();
    return { extraTurn: false };
  }

  /** third six in a row: the turn is burned */
  burnTurn() { this.passTurn(); }

  /** ring squares holding a wall (for the board shield icons) */
  walls() {
    const out = [];
    for (let ring = 0; ring < 52; ring++) {
      const by = {};
      for (const pl of this.players) { if (this.isForfeited(pl)) continue; for (const pc of pl.pieces) if (!pc.forfeited && B.ringIndex(pl.color, pc.progress) === ring) by[pl.color] = (by[pl.color] || 0) + 1; }
      for (const c of Object.keys(by)) if (by[c] >= 2) out.push({ ring, color: c });
    }
    return out;
  }
}

module.exports = { LudoGame, normalizeJid, seatColors };
