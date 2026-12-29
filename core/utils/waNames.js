'use strict';

function digitsOf(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

function candidates(jid) {
  const cands = [];
  const push = (v) => { if (v && typeof v === 'string' && !cands.includes(v)) cands.push(v); };
  push(jid);
  try {
    const lr = require('./lidResolver');
    const { lid, phone } = lr.getMapping(jid);
    if (lid) push(`${lid}@lid`);
    if (phone) push(`${phone}@s.whatsapp.net`);
    push(lr.resolveJid(jid));
  } catch (e) { /* ignore */ }
  for (const c of [...cands]) {
    const at = c.indexOf('@');
    const colon = c.indexOf(':');
    if (at > 0 && colon > 0 && colon < at) push(`${c.slice(0, colon)}${c.slice(at)}`);
  }
  return cands;
}

function clean(v) {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

function resolveName(jid, deps) {
  if (!jid) return null;
  const { economy, getUserProfile } = deps || {};
  const cands = candidates(jid);
  const found = [];
  for (const c of cands) {
    try { const u = economy && economy.economyData && economy.economyData.get(c); if (u) found.push(u); } catch (e) { /* ignore */ }
  }
  for (const u of found) { const n = clean(u && u.profile && u.profile.whatsappName); if (n) return n; }
  for (const c of cands) {
    try { const p = getUserProfile && getUserProfile(c); const n = clean(p && p.whatsappName); if (n) return n; } catch (e) { /* ignore */ }
  }
  for (const u of found) { const n = clean(u && u.nickname); if (n && n !== 'Adventurer') return n; }
  return null;
}

function fallbackLabel(jid) {
  try {
    const { phone } = require('./lidResolver').getMapping(jid);
    if (phone) return `+${phone}`;
  } catch (e) { /* ignore */ }
  const d = digitsOf(jid);
  return d.length <= 11 ? `+${d}` : 'user';
}

function mentionMap(jids, deps, texts) {
  const out = {};
  const list = new Set(jids || []);
  for (const j of list) {
    const name = resolveName(j, deps) || fallbackLabel(j);
    const keys = new Set([digitsOf(j)]);
    try {
      const { lid, phone } = require('./lidResolver').getMapping(j);
      if (lid) keys.add(String(lid).replace(/\D/g, ''));
      if (phone) keys.add(String(phone).replace(/\D/g, ''));
    } catch (e) { /* ignore */ }
    for (const k of keys) if (k) out[k] = name;
  }
  if (texts) {
    const re = /@(\d{5,20})/g;
    for (const t of texts) {
      for (const mm of String(t || '').matchAll(re)) {
        if (out[mm[1]]) continue;
        const name = resolveName(`${mm[1]}@s.whatsapp.net`, deps) || resolveName(`${mm[1]}@lid`, deps);
        if (name) out[mm[1]] = name;
      }
    }
  }
  return out;
}

module.exports = { resolveName, mentionMap, digitsOf };
