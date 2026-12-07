const mongoose = require('mongoose');

// 🧾 CARD AUDIT LOG (2026-12-07, owner: "players losing cards magically for months"):
// every UserCard deletion writes one permanent row (no TTL). Deletions were
// previously untraceable (burn / merge / regulation removal), which made card
// loss reports impossible to verify after the fact. Deletions are rare user
// actions, so permanence is cheap. Writes are fire-and-swallow on the
// cardSystem side — an audit failure must never break gameplay.
const CardAuditLogSchema = new mongoose.Schema({
  botId:      { type: String, default: null },
  action:     { type: String, required: true }, // burn | merge_zeni | merge_fodder | merge_ascension | mergeall_zeni | regulation_rc | regulation_erc | super_rc_wipe
  cardId:     { type: String, default: null },
  copyNumber: { type: Number, default: null },
  userId:     { type: String, default: null },  // owner of the deleted card doc
  actorJid:   { type: String, default: null },  // who triggered the deletion
  chatId:     { type: String, default: null },
  note:       { type: String, default: null },  // free-form context (e.g. super-rc summary)
  timestamp:  { type: Date, default: Date.now }
});

CardAuditLogSchema.index({ timestamp: -1 });
CardAuditLogSchema.index({ userId: 1, timestamp: -1 });
CardAuditLogSchema.index({ cardId: 1, timestamp: -1 });

module.exports = mongoose.model('CardAuditLog', CardAuditLogSchema);
