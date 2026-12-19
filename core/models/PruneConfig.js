'use strict';
const mongoose = require('mongoose');

const PruneConfigSchema = new mongoose.Schema({
  botId: { type: String, required: true },
  chatId: { type: String, required: true },
  mode: { type: String, default: 'off' },
  days: { type: Number, default: 30 },
  minMsgs: { type: Number, default: 0 },
  window: { type: Number, default: 30 },
  weeks: { type: Number, default: 0 },
  grace: { type: Number, default: 7 },
  warnHours: { type: Number, default: 48 },
  maxPerRun: { type: Number, default: 10 },
  delay: { type: Number, default: 4 },
  hour: { type: Number, default: 12 },
  exemptAdmins: { type: Boolean, default: true },
  announce: { type: Boolean, default: true },
  warnMsg: { type: String, default: '' },
  exempt: { type: [String], default: [] },
  joins: { type: mongoose.Schema.Types.Mixed, default: {} },
  warned: { type: mongoose.Schema.Types.Mixed, default: {} },
  trackingSince: { type: Number, default: Date.now },
  lastWarnDay: { type: String, default: '' },
  lastRun: { type: Number, default: 0 },
  lastRunRemoved: { type: Number, default: 0 },
  totalRemoved: { type: Number, default: 0 },
}, { collection: 'pruneConfigs', minimize: false });
PruneConfigSchema.index({ botId: 1, chatId: 1 }, { unique: true });

module.exports = mongoose.models.PruneConfig || mongoose.model('PruneConfig', PruneConfigSchema);
