'use strict';

const System = require('../models/System');

const KEY = 'dm_access_grants';
const REFRESH_MS = 30 * 1000;
const MAX_MS = 30 * 24 * 3600 * 1000;

let grants = new Map();
let loadedAt = 0;
let loading = null;

function idOf(jid) {
  const s = String(jid || '');
  const user = s.split('@')[0].split(':')[0];
  return user.replace(/\D/g, '') || user;
}

function parseDuration(text) {
  const m = /^(\d+(?:\.\d+)?)\s*(s|sec|m|min|h|hr|d|day|days|w)$/i.exec(String(text || '').trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  const u = m[2].toLowerCase();
  const mult = u.startsWith('s') ? 1000 : u === 'm' || u === 'min' ? 60000 : u === 'h' || u === 'hr' ? 3600000 : u === 'w' ? 604800000 : 86400000;
  const ms = Math.round(n * mult);
  if (!(ms >= 1000)) return null;
  return Math.min(ms, MAX_MS);
}

function fmt(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s}s`;
  if (s < 5400) return `${Math.round(s / 60)}m`;
  if (s < 129600) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

async function load(force) {
  if (!force && Date.now() - loadedAt < REFRESH_MS) return;
  if (loading) return loading;
  loading = (async () => {
    try {
      const d = await System.findOne({ key: KEY }).lean();
      const now = Date.now();
      const next = new Map();
      for (const [k, v] of Object.entries((d && d.value) || {})) if (v && v.until > now) next.set(k, v);
      grants = next;
    } catch (e) { /* keep cache */ }
    loadedAt = Date.now();
    loading = null;
  })();
  return loading;
}

async function save() {
  const obj = {};
  for (const [k, v] of grants) obj[k] = v;
  await System.updateOne({ key: KEY }, { $set: { value: obj } }, { upsert: true });
}

async function has(jid) {
  await load();
  const g = grants.get(idOf(jid));
  return !!g && g.until > Date.now();
}

async function grant(jid, ms, by) {
  await load(true);
  const until = Date.now() + ms;
  grants.set(idOf(jid), { until, by: idOf(by), at: Date.now() });
  await save();
  return until;
}

async function revoke(jid) {
  await load(true);
  const had = grants.delete(idOf(jid));
  if (had) await save();
  return had;
}

async function list() {
  await load(true);
  const now = Date.now();
  return [...grants.entries()].filter(([, v]) => v.until > now).map(([id, v]) => ({ id, left: v.until - now, by: v.by }));
}

module.exports = { parseDuration, fmt, has, grant, revoke, list, idOf };
