// gcGate.js - master group gate for AUTOMATIC/outbound bot actions.
//
// The engine's master GC gate (`.s bot off` / `.j bot off`) blacklists a
// group by removing it from global.sharedEnabledGcs. Inbound handling is
// gated inside engine.js, but OUTBOUND/automatic systems (card spawns,
// antilink/antibot/antinude moderation, group-status revokes, xmas radio,
// guildwar feeds) used to ignore that state and kept acting in disabled
// groups. Every such system must call isGcEnabled() before acting.
//
// Semantics mirror the engine's master gate exactly:
//   - DMs / non-group jids: never gated (the master gate is GC-only,
//     "DMs are intentionally NOT affected").
//   - Groups: OFF unless present in global.sharedEnabledGcs
//     ("All groups are blacklisted by default" - engine master gate).
//   - Missing/uninitialized set: fail CLOSED for groups (same default).

function isGcEnabled(chatId) {
  const id = String(chatId || '');
  if (!id.endsWith('@g.us')) return true; // DMs are intentionally not affected
  const set = global.sharedEnabledGcs;
  if (!set || typeof set.has !== 'function') return false;
  return set.has(id);
}

module.exports = { isGcEnabled };
