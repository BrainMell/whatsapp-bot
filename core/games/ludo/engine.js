'use strict';
// Ludo rules engine. Pure state machine (no I/O, no timers) so it can be tested without WhatsApp.
//
// Rules:
//  * roll a 6 to leave the yard; a 6, a capture or a piece reaching home each give an extra turn
//  * three 6s in a row = BURNED (that roll is void and the turn is lost)
//  * landing on a lone enemy piece sends it back to its yard (not on safe squares: starts and stars,
//    except that entering from the yard captures on your own start square)
//  * two or more pieces of one colour on a square form a WALL: enemies can neither land on nor pass it
//  * exact roll needed to reach the centre; no re-rolls: a rolled die must be played if any piece can move
const B = require('./board');

const normalizeJid = (jid) => (jid ? String(jid).split('@')[0].split(':')[0] : '');
const defaultRng = () => 1 + Math.floor(Math.random() * 6);

class LudoGame {
  /** opts.rng: () => 1..6 (tests inject a fixed die) */
  constructor(chatId, playerJids, opts = {}) {
    this.chatId = chatId;
    this.rng = opts.rng || defaultRng;
    const colors = B.seating(playerJids.length);
    this.players = playerJids.map((jid, i) => ({
      jid, fullJid: jid, color: colors[i],
      pieces: [1, 2, 3, 4].map((id) => ({ id, progress: -1, forfeited: false })),
    }));
    this.currentTurnIndex = 0;
    this.lastRoll = 0;
    this.consecutiveSixes = 0;
    this.awaitingMove = false;     // a live roll exists that must be played (never true with zero legal moves)
    this.forfeited = new Set();
    this.diceHistory = [];
    this.lastMove = null;
    this.gameOver = false;
    this.winner = null;
    this.created = Date.now();
    this.lastAction = Date.now();
    this.timeout = null;           // owned by index.js
  }

  getCurrentPlayer() { return this.players[this.currentTurnIndex]; }
  getPlayerByJid(jid) { const t = normalizeJid(jid); return this.players.find((p) => normalizeJid(p.jid) === t || normalizeJid(p.fullJid) === t); }
  isForfeited(player) { return this.forfeited.has(normalizeJid(player.jid)); }
  activePlayers() { return this.players.filter((p) => !this.isForfeited(p)); }

  /** move the turn to the next player who has not forfeited */
  passTurn() {
    this.awaitingMove = false;
    this.consecutiveSixes = 0;
    for (let i = 0; i < this.players.length; i++) {
      this.currentTurnIndex = (this.currentTurnIndex + 1) % this.players.length;
      if (!this.isForfeited(this.players[this.currentTurnIndex])) return true;
    }
    return false;
  }

  // ---- board queries ---------------------------------------------------------------------------------------------
  /** pieces (with owner) standing on a ring square */
  piecesOnRing(ring) {
    const out = [];
    for (const pl of this.players) {
      if (this.isForfeited(pl)) continue;
      for (const pc of pl.pieces) if (!pc.forfeited && B.ringIndex(pl.color, pc.progress) === ring) out.push({ player: pl, piece: pc });
    }
    return out;
  }
  /** colour of an enemy wall (2+ pieces of one colour) on a ring square, or null */
  wallAt(ring, exceptColor) {
    const count = {};
    for (const { player } of this.piecesOnRing(ring)) if (player.color !== exceptColor) count[player.color] = (count[player.color] || 0) + 1;
    return Object.keys(count).find((c) => count[c] >= 2) || null;
  }
  /** every wall on the board, for the renderer: [{ ring, color }] */
  walls() {
    const out = [];
    for (let ring = 0; ring < 52; ring++) {
      const count = {};
      for (const { player } of this.piecesOnRing(ring)) count[player.color] = (count[player.color] || 0) + 1;
      for (const color of Object.keys(count)) if (count[color] >= 2) out.push({ ring, color });
    }
    return out;
  }

  // ---- move planning (no mutation) -------------------------------------------------------------------------------
  planMove(player, piece, roll = this.lastRoll) {
    if (!piece || piece.forfeited) return { ok: false, error: 'That piece is not in play.' };
    if (piece.progress === B.FINISH) return { ok: false, error: `Piece ${piece.id} is already home.` };
    if (piece.progress === -1) {
      if (roll !== 6) return { ok: false, error: `Piece ${piece.id} is in the yard - you need a 6 to bring it out.` };
      const wall = this.wallAt(B.START[player.color], player.color);
      if (wall) return { ok: false, error: `Your start square is blocked by a ${wall.toUpperCase()} wall!` };
      return { ok: true, fromBase: true, steps: [0], to: 0 };
    }
    const to = piece.progress + roll;
    if (to > B.FINISH) return { ok: false, error: `Piece ${piece.id} needs an exact roll to reach home (${B.FINISH - piece.progress} to go).` };
    const steps = [];
    for (let p = piece.progress + 1; p <= to; p++) {
      if (p <= B.LAST_RING) {
        const wall = this.wallAt(B.ringIndex(player.color, p), player.color);
        if (wall) return { ok: false, error: `🛡️ A ${wall.toUpperCase()} wall blocks piece ${piece.id}!` };
      }
      steps.push(p);
    }
    return { ok: true, fromBase: false, steps, to };
  }
  getMovablePieces(player) {
    if (this.isForfeited(player) || !this.lastRoll) return [];
    return player.pieces.filter((pc) => this.planMove(player, pc).ok).map((pc) => pc.id);
  }

  // ---- turn actions ----------------------------------------------------------------------------------------------
  /** roll for the current player. Resolves every roll that has nothing to play (burn / no legal move). */
  rollDice() {
    const player = this.getCurrentPlayer();
    const roll = this.rng();
    this.lastRoll = roll;
    this.lastMove = null;
    this.lastAction = Date.now();
    this.diceHistory.push({ player: player.fullJid, roll, time: this.lastAction });
    this.consecutiveSixes = roll === 6 ? this.consecutiveSixes + 1 : 0;
    if (this.consecutiveSixes >= 3) {
      this.passTurn();
      return { roll, burned: true, movable: [], extraTurn: false, noMoves: false };
    }
    const movable = this.getMovablePieces(player);
    if (!movable.length) {
      this.awaitingMove = false;
      if (roll !== 6) this.passTurn();          // a 6 with nothing to play still earns another roll
      return { roll, burned: false, movable: [], extraTurn: roll === 6, noMoves: true };
    }
    this.awaitingMove = true;
    return { roll, burned: false, movable, extraTurn: roll === 6, noMoves: false };
  }

  movePiece(player, pieceId) {
    if (this.gameOver) return { success: false, error: 'The game is over.' };
    if (this.isForfeited(player)) return { success: false, error: 'You have forfeited this game!' };
    if (!this.awaitingMove || !this.lastRoll) return { success: false, error: 'Roll the dice first!' };
    const piece = player.pieces.find((p) => p.id === pieceId);
    const plan = this.planMove(player, piece);
    if (!plan.ok) return { success: false, error: plan.error };

    const roll = this.lastRoll, fromProgress = piece.progress, captured = [];
    piece.progress = plan.to;
    const ring = B.ringIndex(player.color, plan.to);
    if (ring >= 0 && (plan.fromBase || !B.isSafe(ring))) {
      for (const { player: opp, piece: oc } of this.piecesOnRing(ring)) {
        if (opp === player) continue;
        oc.progress = -1;
        captured.push({ color: opp.color, pieceId: oc.id, jid: opp.fullJid });
      }
    }
    const reachedHome = plan.to === B.FINISH;
    const won = reachedHome && player.pieces.every((p) => p.progress === B.FINISH);
    this.lastMove = { color: player.color, pieceId, fromProgress, toProgress: plan.to, steps: plan.steps, captured, roll };
    this.lastAction = Date.now();
    this.awaitingMove = false;
    let extraTurn = false;
    if (won) { this.gameOver = true; this.winner = player.fullJid; }
    else if (roll === 6 || captured.length || reachedHome) extraTurn = true;
    else this.passTurn();
    return { success: true, fromBase: plan.fromBase, captured, reachedHome, won, extraTurn, move: this.lastMove };
  }

  // ---- forfeits --------------------------------------------------------------------------------------------------
  /** mark a player as gone: pieces leave the board; resolves the game if <2 remain. Returns { ended, winner, player } or null */
  forfeitPlayer(jid) {
    const player = this.getPlayerByJid(jid);
    if (!player || this.isForfeited(player)) return null;
    this.forfeited.add(normalizeJid(player.jid));
    player.pieces.forEach((pc) => { pc.progress = -1; pc.forfeited = true; });
    const active = this.activePlayers();
    const ended = active.length < 2;
    let winner = null;
    if (ended) { this.gameOver = true; if (active.length === 1) { winner = active[0]; this.winner = winner.fullJid; } }
    else if (this.isForfeited(this.getCurrentPlayer())) this.passTurn();
    return { ended, winner, player };
  }
}

module.exports = { LudoGame, normalizeJid };
