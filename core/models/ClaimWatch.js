'use strict';
const mongoose = require('mongoose');

const SpawnLogSchema = new mongoose.Schema({
  botId: { type: String, index: true },
  groupJid: { type: String, index: true },
  cardId: String,
  tier: String,
  at: { type: Date, default: Date.now, index: true },
  intervalMs: { type: Number, default: 0 },
  msgId: { type: String, index: true },
  winnerUid: String,
  claimedAt: Date,
  receipts: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { collection: 'claimWatchSpawns' });
SpawnLogSchema.index({ at: 1 }, { expireAfterSeconds: 60 * 86400 });

const ClaimLogSchema = new mongoose.Schema({
  botId: String,
  groupJid: { type: String, index: true },
  uid: String,
  lid: { type: String, index: true },
  phone: { type: String, index: true },
  device: Number,
  idKind: String,
  at: { type: Date, default: Date.now, index: true },
  outcome: String,
  cardId: String,
  tier: String,
  spawnRef: String,
  spawnAt: Date,
  latencyMs: Number,
  sinceWinMs: Number,
  lagMs: Number,
  exactCase: Boolean,
  spaced: Boolean,
}, { collection: 'claimWatchClaims' });
ClaimLogSchema.index({ at: 1 }, { expireAfterSeconds: 60 * 86400 });

module.exports = {
  SpawnLog: mongoose.models.ClaimWatchSpawn || mongoose.model('ClaimWatchSpawn', SpawnLogSchema),
  ClaimLog: mongoose.models.ClaimWatchClaim || mongoose.model('ClaimWatchClaim', ClaimLogSchema),
};
