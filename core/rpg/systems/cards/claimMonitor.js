'use strict';

const { SpawnLog, ClaimLog } = require('../../../models/ClaimWatch');

const RECENT_MS = 10 * 60 * 1000;
const MSG_KEEP_MS = 36 * 3600 * 1000;
const DAY = 86400000;

const lastSpawn = new Map();
const recent = new Map();
const byMsg = new Map();
let pruneTimer = null;

function resolver() { return require('../../../utils/lidResolver'); }

function idOf(jid) {
  if (!jid || typeof jid !== 'string') return { lid: null, phone: null, device: null };
  const base = jid.split('@')[0] || '';
  const ci = base.indexOf(':');
  const device = ci > 0 ? Number(base.slice(ci + 1)) : null;
  let m = { lid: null, phone: null };
  try { m = resolver().getMapping(jid); } catch (e) { m = { lid: null, phone: null }; }
  return { lid: m.lid || null, phone: m.phone || null, device: Number.isFinite(device) ? device : null };
}

function digitsOf(jid) {
  if (!jid || typeof jid !== 'string') return '';
  const b = jid.split('@')[0] || '';
  const ci = b.indexOf(':');
  return (ci > 0 ? b.slice(0, ci) : b).replace(/\D/g, '');
}

function prune() {
  const now = Date.now();
  for (const [k, v] of recent) if (now - v.at > RECENT_MS) recent.delete(k);
  for (const [k, v] of byMsg) if (now - v.at > MSG_KEEP_MS) byMsg.delete(k);
}

async function start() {
  if (pruneTimer) return;
  pruneTimer = setInterval(prune, 5 * 60 * 1000);
  if (pruneTimer.unref) pruneTimer.unref();
  try {
    const since = new Date(Date.now() - MSG_KEEP_MS);
    const docs = await SpawnLog.find({ at: { $gte: since }, msgId: { $ne: null } }).select('msgId at').lean();
    for (const d of docs) if (d.msgId) byMsg.set(d.msgId, { at: new Date(d.at).getTime() });
  } catch (e) { /* best effort */ }
}

async function recordSpawn({ botId, groupJid, card, sent }) {
  try {
    start();
    const now = Date.now();
    let prev = lastSpawn.get(groupJid);
    if (prev === undefined) {
      const last = await SpawnLog.findOne({ groupJid }).sort({ at: -1 }).select('at').lean().catch(() => null);
      prev = last ? new Date(last.at).getTime() : 0;
    }
    lastSpawn.set(groupJid, now);
    const msgId = sent && sent.key && sent.key.id ? sent.key.id : null;
    const doc = await SpawnLog.create({
      botId, groupJid, cardId: card.id, tier: String(card.tier), at: new Date(now),
      intervalMs: prev ? now - prev : 0, msgId,
    });
    const ref = String(doc._id);
    recent.set(`${groupJid}|${String(card.id).toLowerCase()}`, { ref, tier: String(card.tier), at: now, winAt: 0, cardId: card.id });
    if (msgId) byMsg.set(msgId, { at: now });
  } catch (e) { console.error('[claimMonitor] recordSpawn:', e.message); }
}

function msgSeconds(m) {
  if (!m) return 0;
  const t = m.messageTimestamp;
  const n = typeof t === 'number' ? t : (t && (t.low !== undefined ? t.low : Number(t)));
  return Number(n) || 0;
}

async function recordClaim({ botId, chatId, senderJid, m, args, spawn, receivedAt }) {
  try {
    start();
    const now = receivedAt || Date.now();
    const raw = (m && m.key && (m.key.participant || m.key.remoteJid)) || senderJid;
    const rawId = idOf(raw);
    const resId = idOf(senderJid);
    const lid = resId.lid || rawId.lid;
    const phone = resId.phone || rawId.phone;
    const typed = (args || []).join('').trim();
    const joined = (args || []).join(' ').trim();
    const mid = m && m.key && m.key.id ? String(m.key.id) : '';
    const idKind = mid.startsWith('3EB0') ? '3EB0' : (/^[0-9A-F]{32}$/.test(mid) ? 'hex32' : (mid ? 'other' : 'none'));
    const ts = msgSeconds(m) * 1000;
    const base = {
      botId, groupJid: chatId, uid: senderJid, lid, phone,
      device: rawId.device, idKind, at: new Date(now),
      lagMs: ts ? now - ts : null, spaced: joined !== typed,
    };
    if (spawn) {
      const rk = `${chatId}|${String(spawn.card.id).toLowerCase()}`;
      const r = recent.get(rk);
      if (r) r.winAt = now;
      await ClaimLog.create({
        ...base, outcome: 'win', cardId: spawn.card.id, tier: String(spawn.card.tier),
        spawnRef: r ? r.ref : null, spawnAt: new Date(spawn.spawnedAt), latencyMs: now - spawn.spawnedAt,
        exactCase: typed === String(spawn.card.id),
      });
      if (r) SpawnLog.updateOne({ _id: r.ref }, { $set: { winnerUid: senderJid, claimedAt: new Date(now) } }).catch(() => {});
      return;
    }
    const r = recent.get(`${chatId}|${typed.toLowerCase()}`);
    if (r) {
      await ClaimLog.create({
        ...base, outcome: 'lost', cardId: r.cardId, tier: r.tier, spawnRef: r.ref, spawnAt: new Date(r.at),
        latencyMs: now - r.at, sinceWinMs: r.winAt ? now - r.winAt : null, exactCase: typed === r.cardId,
      });
    } else {
      await ClaimLog.create({ ...base, outcome: 'invalid', cardId: typed.slice(0, 20) });
    }
  } catch (e) { console.error('[claimMonitor] recordClaim:', e.message); }
}

function onReceipts(updates) {
  try {
    if (!Array.isArray(updates)) return;
    for (const u of updates) {
      const id = u && u.key && u.key.id;
      if (!id || !byMsg.has(id)) continue;
      const rc = u.receipt || {};
      const who = digitsOf(rc.userJid);
      if (!who) continue;
      const set = {};
      if (rc.readTimestamp) set[`receipts.${who}.r`] = Number(rc.readTimestamp.low !== undefined ? rc.readTimestamp.low : rc.readTimestamp) * 1000;
      if (rc.receiptTimestamp) set[`receipts.${who}.d`] = Number(rc.receiptTimestamp.low !== undefined ? rc.receiptTimestamp.low : rc.receiptTimestamp) * 1000;
      if (!Object.keys(set).length) continue;
      SpawnLog.updateOne({ msgId: id }, { $set: set }).catch(() => {});
    }
  } catch (e) { /* ignore */ }
}

function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
function mean(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0; }
function stdev(a) {
  if (a.length < 2) return 0;
  const mu = mean(a);
  return Math.sqrt(a.reduce((x, y) => x + (y - mu) * (y - mu), 0) / a.length);
}
function fmtMs(ms) {
  if (!Number.isFinite(ms)) return '-';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 3600000) return `${(ms / 60000).toFixed(1)}m`;
  return `${(ms / 3600000).toFixed(1)}h`;
}
function pct(a, b) { return b ? `${Math.round((a / b) * 100)}%` : '-'; }

async function lookupIdentity(input) {
  const d = String(input || '').replace(/\D/g, '');
  const out = { digits: d, phones: new Set(), lids: new Set() };
  if (!d) return out;
  out.phones.add(d);
  out.lids.add(d);
  try {
    const m1 = resolver().getMapping(`${d}@s.whatsapp.net`);
    if (m1.lid) out.lids.add(m1.lid);
    const m2 = resolver().getMapping(`${d}@lid`);
    if (m2.phone) out.phones.add(m2.phone);
  } catch (e) { /* ignore */ }
  try {
    const LidMapping = require('../../../models/LidMapping');
    const rows = await LidMapping.find({ $or: [{ phone: d }, { lid: d }] }).lean();
    for (const r of rows) { out.phones.add(r.phone); out.lids.add(r.lid); }
  } catch (e) { /* ignore */ }
  return out;
}

function matchQuery(idn) {
  const phones = [...idn.phones];
  const lids = [...idn.lids];
  const uids = [...phones.map(p => `${p}@s.whatsapp.net`), ...lids.map(l => `${l}@lid`)];
  return { $or: [{ phone: { $in: phones } }, { lid: { $in: lids } }, { uid: { $in: uids } }] };
}

function analyze(claims, spawnMap, idn, hasGapData) {
  const A = {
    n: claims.length, wins: 0, lost: 0, invalid: 0, tiers: {}, lat: [], winLat: [],
    blind: 0, viewed: 0, unknown: 0, preDelivery: 0, exactCase: 0, exactN: 0,
    devices: {}, kinds: {}, groups: {}, hours: new Array(24).fill(0), spaced: 0,
    concurrent: 0, streak: 0, bestStreak: 0, intervals: [], lag: [], lostFast: 0,
  };
  const sorted = [...claims].sort((a, b) => new Date(a.at) - new Date(b.at));
  const mine = new Set([...idn.phones, ...idn.lids]);
  let prev = null;
  let run = 0;
  for (const c of sorted) {
    const t = new Date(c.at).getTime();
    if (c.outcome === 'win') A.wins++; else if (c.outcome === 'lost') A.lost++; else A.invalid++;
    if (c.outcome !== 'invalid') {
      const k = c.tier || '?';
      A.tiers[k] = A.tiers[k] || { win: 0, lost: 0 };
      if (c.outcome === 'win') A.tiers[k].win++; else A.tiers[k].lost++;
      if (Number.isFinite(c.latencyMs)) {
        A.lat.push(c.latencyMs);
        if (c.outcome === 'win') A.winLat.push(c.latencyMs);
      }
      if (c.exactCase !== undefined && c.exactCase !== null) { A.exactN++; if (c.exactCase) A.exactCase++; }
      const sp = c.spawnRef ? spawnMap.get(String(c.spawnRef)) : null;
      if (sp && sp.receipts) {
        let rec = null;
        for (const k of Object.keys(sp.receipts)) if (mine.has(k)) { rec = sp.receipts[k]; break; }
        if (rec && rec.r) { if (t < rec.r) A.blind++; else A.viewed++; }
        else if (rec && rec.d && t < rec.d) A.preDelivery++;
        else A.unknown++;
      } else A.unknown++;
    }
    if (c.device !== null && c.device !== undefined) A.devices[c.device === 0 ? 'phone' : 'linked'] = (A.devices[c.device === 0 ? 'phone' : 'linked'] || 0) + 1;
    A.kinds[c.idKind || 'none'] = (A.kinds[c.idKind || 'none'] || 0) + 1;
    A.groups[c.groupJid] = (A.groups[c.groupJid] || 0) + 1;
    A.hours[new Date(t).getUTCHours()]++;
    if (c.spaced) A.spaced++;
    if (Number.isFinite(c.lagMs)) A.lag.push(c.lagMs);
    if (c.outcome === 'lost' && Number.isFinite(c.sinceWinMs) && c.sinceWinMs < 1500) A.lostFast++;
    if (c.outcome === 'win') { run++; if (run > A.bestStreak) A.bestStreak = run; } else if (c.outcome === 'lost') run = 0;
    if (prev) {
      A.intervals.push(t - prev.t);
      if (prev.g !== c.groupJid && t - prev.t < 1500) A.concurrent++;
    }
    prev = { t, g: c.groupJid };
  }
  A.span = sorted.length ? new Date(sorted[sorted.length - 1].at).getTime() - new Date(sorted[0].at).getTime() : 0;
  A.first = sorted.length ? new Date(sorted[0].at).getTime() : 0;
  A.last = sorted.length ? new Date(sorted[sorted.length - 1].at).getTime() : 0;
  let gap = 0;
  for (let i = 1; i < sorted.length; i++) {
    const g = new Date(sorted[i].at) - new Date(sorted[i - 1].at);
    if (g > gap) gap = g;
  }
  A.longestGap = gap;
  A.activeHours = A.hours.filter(x => x > 0).length;
  const days = new Set(sorted.map(c => Math.floor(new Date(c.at).getTime() / DAY)));
  A.days = days.size;
  A.med = median(A.lat);
  A.mean = mean(A.lat);
  A.cv = A.mean ? stdev(A.lat) / A.mean : 0;
  A.under1 = A.lat.filter(x => x < 1500).length;
  A.under3 = A.lat.filter(x => x < 3000).length;
  A.under6 = A.lat.filter(x => x < 6000).length;
  A.ivCv = A.intervals.length >= 6 && mean(A.intervals) ? stdev(A.intervals) / mean(A.intervals) : null;
  const decided = A.wins + A.lost;
  const flags = [];
  let score = 0;
  const add = (pts, text) => { score += pts; flags.push(`+${pts} ${text}`); };
  if (decided >= 5) {
    const fastShare = A.under1 / Math.max(1, A.lat.length);
    if (fastShare >= 0.5) add(25, `${Math.round(fastShare * 100)}% of claims under 1.5s after spawn`);
    else if (fastShare >= 0.25) add(12, `${Math.round(fastShare * 100)}% of claims under 1.5s after spawn`);
    else if (A.under3 / Math.max(1, A.lat.length) >= 0.6) add(8, `${Math.round((A.under3 / A.lat.length) * 100)}% of claims under 3s`);
    if (A.lat.length >= 8 && A.cv < 0.3) add(15, `reaction time almost constant (spread ${Math.round(A.cv * 100)}%)`);
    const known = A.blind + A.viewed + A.preDelivery;
    if (known >= 4 && (A.blind + A.preDelivery) / known >= 0.3) add(Math.min(25, 10 + Math.round(((A.blind + A.preDelivery) / known) * 15)), `${A.blind + A.preDelivery}/${known} claims came before the message was read`);
    if (A.preDelivery > 0) add(10, `${A.preDelivery} claim(s) before the message was even delivered`);
    if (A.exactN >= 10 && A.exactCase === A.exactN) add(5, 'every claim typed in the exact card-ID case');
    if (A.concurrent >= 3) add(10, `${A.concurrent} claims in different groups within 1.5s of each other`);
    if (A.days >= 3 && A.activeHours >= 20) add(10, `active in ${A.activeHours}/24 hours of the day`);
    if (A.span >= 3 * DAY && A.longestGap < 5 * 3600000) add(8, `no gap longer than ${fmtMs(A.longestGap)} across ${A.days} days`);
    if (A.ivCv !== null && A.ivCv < 0.2) add(8, 'near-identical time between claims');
    if (decided >= 10 && A.wins / decided >= 0.6) add(8, `wins ${Math.round((A.wins / decided) * 100)}% of the races it enters`);
    if (A.lostFast >= 3) add(5, `${A.lostFast} lost races where it was within 1.5s of the winner`);
    const dv = (A.devices.phone || 0) + (A.devices.linked || 0);
    if (dv >= 10 && !A.devices.phone) add(3, 'only ever claims from a linked device');
    if (A.bestStreak >= 8) add(4, `${A.bestStreak} wins in a row`);
  }
  A.score = Math.min(100, score);
  A.flags = flags;
  A.level = decided < 5 ? 'NOT ENOUGH DATA' : (A.score >= 60 ? 'HIGH' : (A.score >= 35 ? 'MEDIUM' : 'LOW'));
  return A;
}

async function loadSpawns(claims) {
  const refs = [...new Set(claims.map(c => c.spawnRef).filter(Boolean))];
  const map = new Map();
  if (!refs.length) return map;
  const docs = await SpawnLog.find({ _id: { $in: refs } }).select('receipts at tier').lean();
  for (const d of docs) map.set(String(d._id), d);
  return map;
}

async function nameOf(jid) {
  try {
    const eco = require('../economy/economy');
    const n = await eco.getDisplayName(jid);
    if (n) return n;
  } catch (e) { /* ignore */ }
  return null;
}

async function groupName(sock, jid) {
  try {
    const md = await sock.groupMetadata(jid);
    return md && md.subject ? md.subject : jid.split('@')[0];
  } catch (e) { return jid.split('@')[0]; }
}

function bar(n, max) {
  const w = max ? Math.round((n / max) * 8) : 0;
  return '█'.repeat(w) + '░'.repeat(8 - w);
}

async function reportFor(input, sock, days) {
  const idn = await lookupIdentity(input);
  if (!idn.digits || idn.digits.length < 5) return '❌ Give a phone number with country code, e.g. `233201234567`.';
  const since = new Date(Date.now() - (days || 30) * DAY);
  const claims = await ClaimLog.find({ ...matchQuery(idn), at: { $gte: since } }).sort({ at: 1 }).lean();
  if (!claims.length) {
    return `🕵️ *CLAIM WATCH*\n\nNo card-claim activity recorded for *${idn.digits}* in the last ${days || 30} days.\n_Monitoring only covers claims since it was deployed. If they use a different number or LID, try that too._`;
  }
  const spawnMap = await loadSpawns(claims);
  const A = analyze(claims, spawnMap, idn);
  const uids = [...new Set(claims.map(c => c.uid).filter(Boolean))];
  let nm = null;
  for (const u of uids) { nm = await nameOf(u); if (nm) break; }
  const lids = [...new Set(claims.map(c => c.lid).filter(Boolean))];
  const phones = [...new Set(claims.map(c => c.phone).filter(Boolean))];
  const lines = [];
  lines.push('🕵️ *CLAIM WATCH REPORT*');
  lines.push(`👤 ${nm || 'Unknown name'} · ${[...phones].join(', ') || idn.digits}`);
  if (lids.length) lines.push(`🆔 LID: ${lids.join(', ')}`);
  lines.push(`📅 ${new Date(A.first).toISOString().slice(0, 16).replace('T', ' ')} → ${new Date(A.last).toISOString().slice(0, 16).replace('T', ' ')} UTC (${A.days} active day${A.days === 1 ? '' : 's'})`);
  const emoji = A.level === 'HIGH' ? '🔴' : (A.level === 'MEDIUM' ? '🟠' : (A.level === 'LOW' ? '🟢' : '⚪'));
  lines.push('');
  lines.push(`${emoji} *Bot likelihood: ${A.level}* (${A.score}/100)`);
  if (A.flags.length) A.flags.forEach(f => lines.push(`  ${f}`)); else lines.push('  no red flags raised');
  lines.push('');
  lines.push('*Claims*');
  lines.push(`• Attempts: ${A.n} → ${A.wins} won, ${A.lost} lost race, ${A.invalid} invalid ID`);
  lines.push(`• Win rate in races entered: ${pct(A.wins, A.wins + A.lost)}`);
  lines.push(`• Longest win streak: ${A.bestStreak}`);
  const tk = Object.keys(A.tiers).sort();
  if (tk.length) {
    lines.push('');
    lines.push('*By tier* (won / lost)');
    tk.forEach(k => lines.push(`• T${k}: ${A.tiers[k].win} / ${A.tiers[k].lost}`));
  }
  if (A.lat.length) {
    lines.push('');
    lines.push('*Reaction time (spawn → claim)*');
    lines.push(`• Median ${fmtMs(A.med)} · mean ${fmtMs(A.mean)} · fastest ${fmtMs(Math.min(...A.lat))}`);
    lines.push(`• Under 1.5s: ${A.under1} (${pct(A.under1, A.lat.length)}) · under 3s: ${A.under3} (${pct(A.under3, A.lat.length)}) · under 6s: ${A.under6} (${pct(A.under6, A.lat.length)})`);
    lines.push(`• Consistency: spread ${Math.round(A.cv * 100)}% of the mean${A.cv < 0.3 ? ' (suspiciously tight)' : ''}`);
    if (A.ivCv !== null) lines.push(`• Gap between claims: spread ${Math.round(A.ivCv * 100)}%`);
  }
  lines.push('');
  lines.push('*Did they look at the card first?*');
  lines.push(`• Claimed AFTER reading it: ${A.viewed}`);
  lines.push(`• Claimed BEFORE reading it (blind): ${A.blind}`);
  lines.push(`• Before it was delivered: ${A.preDelivery}`);
  lines.push(`• No receipt data (read receipts off / not seen): ${A.unknown}`);
  lines.push('');
  lines.push('*Behaviour*');
  lines.push(`• Active in ${A.activeHours}/24 hours of the day (UTC) · longest quiet gap ${fmtMs(A.longestGap)}`);
  lines.push(`• Different groups claimed within 1.5s: ${A.concurrent}`);
  if (A.exactN) lines.push(`• Exact-case card IDs: ${A.exactCase}/${A.exactN}`);
  lines.push(`• Typed with spaces in the ID: ${A.spaced}/${A.n}`);
  if (Object.keys(A.devices).length) lines.push(`• Sent from: ${Object.entries(A.devices).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  lines.push(`• Message ID style: ${Object.entries(A.kinds).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  if (A.lag.length) lines.push(`• Message → bot delay: median ${fmtMs(median(A.lag))}`);
  const mx = Math.max(...A.hours);
  lines.push('');
  lines.push('*Hours (UTC)*');
  for (let h = 0; h < 24; h += 4) {
    const seg = A.hours.slice(h, h + 4).reduce((x, y) => x + y, 0);
    lines.push(`${String(h).padStart(2, '0')}-${String(h + 3).padStart(2, '0')} ${bar(seg, mx * 4)} ${seg}`);
  }
  const gk = Object.entries(A.groups).sort((a, b) => b[1] - a[1]).slice(0, 5);
  lines.push('');
  lines.push('*Groups*');
  for (const [g, n] of gk) lines.push(`• ${await groupName(sock, g)}: ${n}`);
  lines.push('');
  lines.push('*Last 8 attempts*');
  const lastN = claims.slice(-8).reverse();
  for (const c of lastN) {
    const tag = c.outcome === 'win' ? '✅' : (c.outcome === 'lost' ? '❌' : '❓');
    lines.push(`${tag} ${new Date(c.at).toISOString().slice(5, 16).replace('T', ' ')} T${c.tier || '?'} ${c.latencyMs !== null && c.latencyMs !== undefined ? fmtMs(c.latencyMs) : ''}`.trim());
  }
  lines.push('');
  lines.push('_Receipts only exist for people with read receipts on. A high score is a lead, not proof._');
  return lines.join('\n');
}

async function topSuspects(days, limit) {
  const since = new Date(Date.now() - (days || 7) * DAY);
  const claims = await ClaimLog.find({ at: { $gte: since }, outcome: { $in: ['win', 'lost'] } }).lean();
  const by = new Map();
  for (const c of claims) {
    const k = c.lid || c.phone || c.uid;
    if (!k) continue;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(c);
  }
  const spawnMap = await loadSpawns(claims);
  const rows = [];
  for (const [k, list] of by) {
    if (list.length < 5) continue;
    const idn = { phones: new Set(list.map(c => c.phone).filter(Boolean)), lids: new Set(list.map(c => c.lid).filter(Boolean)) };
    const A = analyze(list, spawnMap, idn);
    rows.push({ k, A, phone: [...idn.phones][0] || null, lid: [...idn.lids][0] || null, uid: list[0].uid });
  }
  rows.sort((a, b) => b.A.score - a.A.score);
  const top = rows.slice(0, limit || 10);
  if (!top.length) return `🕵️ *CLAIM WATCH — TOP SUSPECTS*\n\nNot enough claim data yet in the last ${days || 7} days (need 5+ claims per player).`;
  const out = [`🕵️ *CLAIM WATCH — TOP SUSPECTS (${days || 7}d)*`, ''];
  for (const r of top) {
    const nm = await nameOf(r.uid);
    const em = r.A.level === 'HIGH' ? '🔴' : (r.A.level === 'MEDIUM' ? '🟠' : '🟢');
    out.push(`${em} *${r.A.score}* · ${nm || 'Unknown'} · ${r.phone || r.lid || r.k}`);
    out.push(`   ${r.A.n} claims · ${pct(r.A.wins, r.A.wins + r.A.lost)} win · median ${fmtMs(r.A.med)} · blind ${r.A.blind}`);
  }
  out.push('', '_Use the claimwatch command with a number for the full report._');
  return out.join('\n');
}

async function groupsReport(sock, days) {
  const since = new Date(Date.now() - (days || 7) * DAY);
  const spawns = await SpawnLog.find({ at: { $gte: since } }).select('groupJid at intervalMs winnerUid claimedAt tier').lean();
  const by = new Map();
  for (const s of spawns) {
    if (!by.has(s.groupJid)) by.set(s.groupJid, []);
    by.get(s.groupJid).push(s);
  }
  if (!by.size) return `🕵️ *CLAIM WATCH — GROUPS*\n\nNo spawns recorded in the last ${days || 7} days.`;
  const out = [`🕵️ *CLAIM WATCH — GROUPS (${days || 7}d)*`, ''];
  const rows = [...by.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 12);
  for (const [g, list] of rows) {
    const iv = list.map(s => s.intervalMs).filter(x => x > 0);
    const won = list.filter(s => s.winnerUid);
    const lat = won.map(s => new Date(s.claimedAt) - new Date(s.at)).filter(x => x >= 0);
    const winners = {};
    won.forEach(s => { winners[s.winnerUid] = (winners[s.winnerUid] || 0) + 1; });
    const topW = Object.values(winners).sort((a, b) => b - a)[0] || 0;
    out.push(`*${await groupName(sock, g)}*`);
    out.push(`• ${list.length} spawns · ${won.length} claimed (${pct(won.length, list.length)}) · ${Object.keys(winners).length} distinct winners`);
    if (iv.length) out.push(`• Interval: avg ${fmtMs(mean(iv))} · min ${fmtMs(Math.min(...iv))} · max ${fmtMs(Math.max(...iv))}`);
    if (lat.length) out.push(`• Time to claim: median ${fmtMs(median(lat))}`);
    if (won.length >= 5) out.push(`• Top winner took ${pct(topW, won.length)} of claimed cards`);
    out.push('');
  }
  return out.join('\n').trim();
}

start();

module.exports = { recordSpawn, recordClaim, onReceipts, reportFor, topSuspects, groupsReport, start };
