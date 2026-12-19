'use strict';

const PruneConfig = require('../models/PruneConfig');
const ChatActivity = require('../models/ChatActivity');
const ActivityLog = require('../models/ActivityLog');
const botConfig = require('../../botConfig');

const DAY = 86400000;
const HOUR = 3600000;
const TICK_MS = 30 * 60 * 1000;

let env = null;
let timer = null;
const running = new Set();

function bid() { return botConfig.getBotId(); }
function lid() { return require('./lidResolver'); }

function digits(jid) {
  if (!jid || typeof jid !== 'string') return '';
  const b = jid.split('@')[0] || '';
  const ci = b.indexOf(':');
  return (ci > 0 ? b.slice(0, ci) : b).replace(/\D/g, '');
}

function idSet(jid, extra) {
  const s = new Set();
  const add = (j) => { const d = digits(j); if (d) s.add(d); };
  add(jid);
  try { const m = lid().getMapping(jid); if (m.lid) s.add(m.lid); if (m.phone) s.add(m.phone); } catch (e) { /* ignore */ }
  if (extra) for (const x of extra) add(x);
  return s;
}

function partIds(p) {
  return idSet(p.id, [p.lid, p.phoneNumber, p.jid]);
}

async function getCfg(chatId, create) {
  let c = await PruneConfig.findOne({ botId: bid(), chatId });
  if (!c && create) c = await PruneConfig.create({ botId: bid(), chatId });
  return c;
}

async function noteJoin(chatId, participants) {
  try {
    const c = await PruneConfig.findOne({ botId: bid(), chatId }).select('_id').lean();
    if (!c) return;
    const set = {};
    const now = Date.now();
    for (const p of participants || []) {
      const j = typeof p === 'string' ? p : (p && (p.id || p.jid));
      for (const d of idSet(j, p && typeof p === 'object' ? [p.lid, p.phoneNumber] : null)) set[`joins.${d}`] = now;
    }
    if (Object.keys(set).length) await PruneConfig.updateOne({ _id: c._id }, { $set: set });
  } catch (e) { /* best effort */ }
}

function parseDur(v, unit) {
  const m = String(v || '').trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*([smhdw]?)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const u = m[2] || unit;
  const mult = { s: 1 / 86400, m: 1 / 1440, h: 1 / 24, d: 1, w: 7 }[u];
  return n * mult;
}

async function activityMaps(chatId, cfg) {
  const last = new Map();
  const rx = new RegExp('^' + chatId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '_');
  const rows = await ChatActivity.find({ key: { $regex: rx } }).select('key lastMessage').lean();
  for (const r of rows) {
    const d = digits(r.key.replace(rx, ''));
    if (!d) continue;
    if ((last.get(d) || 0) < r.lastMessage) last.set(d, r.lastMessage);
  }
  const msgs = new Map();
  const weeks = new Map();
  if (cfg.minMsgs > 0 || cfg.weeks > 0) {
    const since = new Date(Date.now() - Math.min(30, cfg.window) * DAY);
    const logs = await ActivityLog.aggregate([
      { $match: { chatId, timestamp: { $gte: since }, type: { $in: ['message', 'image', 'video', 'sticker', 'audio', 'document', 'poll', 'contact', 'location'] } } },
      { $group: { _id: { u: '$userId', w: { $floor: { $divide: [{ $subtract: ['$timestamp', since] }, 7 * DAY] } } }, n: { $sum: 1 } } },
    ]);
    for (const l of logs) {
      const d = digits(l._id.u);
      if (!d) continue;
      msgs.set(d, (msgs.get(d) || 0) + l.n);
      if (!weeks.has(d)) weeks.set(d, new Set());
      weeks.get(d).add(l._id.w);
    }
  }
  return { last, msgs, weeks };
}

async function evaluate(chatId, cfg, meta) {
  const now = Date.now();
  const { last, msgs, weeks } = await activityMaps(chatId, cfg);
  let botDigits = new Set();
  try { botDigits = idSet(env.getSock().user.id); } catch (e) { /* ignore */ }
  const exempt = new Set((cfg.exempt || []).map(digits));
  const out = { inactive: [], safe: 0, exempted: 0, newcomers: 0, total: 0 };
  for (const p of meta.participants || []) {
    const ids = partIds(p);
    if ([...ids].some(x => botDigits.has(x))) continue;
    out.total++;
    if (cfg.exemptAdmins && p.admin) { out.exempted++; continue; }
    if ([...ids].some(x => exempt.has(x))) { out.exempted++; continue; }
    let prot = false;
    try { prot = !!env.isProtected(p.id, chatId); } catch (e) { prot = false; }
    if (prot) { out.exempted++; continue; }
    let joined = 0;
    let lastMsg = 0;
    let nMsgs = 0;
    let wk = 0;
    for (const x of ids) {
      if ((cfg.joins[x] || 0) > joined) joined = cfg.joins[x];
      if ((last.get(x) || 0) > lastMsg) lastMsg = last.get(x);
      nMsgs = Math.max(nMsgs, msgs.get(x) || 0);
      wk = Math.max(wk, weeks.has(x) ? weeks.get(x).size : 0);
    }
    if (joined && now - joined < cfg.grace * DAY) { out.newcomers++; continue; }
    const ref = lastMsg || joined || cfg.trackingSince;
    const silentFor = now - ref;
    const reasons = [];
    if (silentFor >= cfg.days * DAY) reasons.push(lastMsg ? `silent ${Math.floor(silentFor / DAY)}d` : `never spoke (${Math.floor(silentFor / DAY)}d)`);
    const histMs = now - Math.max(joined || 0, cfg.trackingSince);
    if (cfg.minMsgs > 0 && histMs >= Math.min(30, cfg.window) * DAY && nMsgs < cfg.minMsgs) reasons.push(`${nMsgs}/${cfg.minMsgs} msgs in ${Math.min(30, cfg.window)}d`);
    if (cfg.weeks > 0 && histMs >= 28 * DAY && wk < cfg.weeks) reasons.push(`${wk}/${cfg.weeks} active weeks`);
    if (!reasons.length) { out.safe++; continue; }
    out.inactive.push({ jid: p.id, ids, lastMsg, reasons });
  }
  out.inactive.sort((a, b) => (a.lastMsg || 0) - (b.lastMsg || 0));
  return out;
}

function nm(jid) {
  try { const n = require('../rpg/systems/economy/economy').getDisplayName(jid); if (typeof n === 'string' && n) return n; } catch (e) { /* ignore */ }
  return digits(jid);
}

function fmtCfg(c) {
  const on = (b) => (b ? 'on' : 'off');
  return [
    `• mode: *${c.mode}* _(off / warn / auto)_`,
    `• days: *${c.days}* _silent this long = inactive_`,
    `• minmsgs: *${c.minMsgs || 'off'}* in last *${Math.min(30, c.window)}*d _(window, max 30)_`,
    `• weeks: *${c.weeks || 'off'}* _active weeks needed in last 4_`,
    `• grace: *${c.grace}*d _new members protected_`,
    `• warnhours: *${c.warnHours}* _notice before removal (auto)_`,
    `• maxperrun: *${c.maxPerRun}* · delay: *${c.delay}*s`,
    `• hour: *${c.hour}:00 UTC* _daily check time_`,
    `• exemptadmins: *${on(c.exemptAdmins)}* · announce: *${on(c.announce)}*`,
    `• exempt list: *${(c.exempt || []).length}* people`,
    `• custom warning: *${c.warnMsg ? 'yes' : 'default'}*`,
  ].join('\n');
}

function usage(p) {
  return `🧹 *INACTIVE PRUNE*\n\n` +
    `\`${p} prune\` - settings & status\n` +
    `\`${p} prune preview\` - who would be removed (dry run)\n` +
    `\`${p} prune warn\` - tag the inactive now\n` +
    `\`${p} prune run confirm\` - remove them now\n` +
    `\`${p} prune set <setting> <value>\`\n` +
    `   mode off|warn|auto · days 30 · minmsgs 4 · window 30\n` +
    `   weeks 2 · grace 7 · warnhours 48 · maxperrun 10 · delay 4\n` +
    `   hour 12 · exemptadmins on|off · announce on|off\n` +
    `   warnmsg <text with {names} {days} {hours}> · warnmsg reset\n` +
    `\`${p} prune exempt add|remove|list <number or @tag>\`\n` +
    `\`${p} prune forgive\` - clear all pending warnings\n` +
    `\`${p} prune reset\` - back to defaults\n\n` +
    `_Auto mode: warns inactive members, waits, then removes the ones who stayed silent._`;
}

function defaultWarn(c, names) {
  return `⚠️ *INACTIVITY NOTICE*\n\n${names}\n\nYou haven't been active in this group for ${c.days}+ days. Send a message in the next *${c.warnHours} hours* to stay, or you'll be removed.`;
}

async function botIsAdmin(meta) {
  try {
    const mine = idSet(env.getSock().user.id);
    const me = (meta.participants || []).find(p => [...partIds(p)].some(x => mine.has(x)));
    return !!(me && me.admin);
  } catch (e) { return false; }
}

function chunks(arr, n) { const r = []; for (let i = 0; i < arr.length; i += n) r.push(arr.slice(i, i + n)); return r; }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function sendWarn(chatId, cfg, list) {
  const sock = env.getSock();
  const now = Date.now();
  const set = {};
  for (const part of chunks(list, 25)) {
    const names = part.map(x => `@${digits(x.jid)}`).join(' ');
    const txt = cfg.warnMsg
      ? cfg.warnMsg.replace(/\{names\}/g, names).replace(/\{days\}/g, String(cfg.days)).replace(/\{hours\}/g, String(cfg.warnHours))
      : defaultWarn(cfg, names);
    await sock.sendMessage(chatId, { text: env.marker + txt, mentions: part.map(x => x.jid) });
    await sleep(1500);
  }
  for (const x of list) for (const d of x.ids) set[`warned.${d}`] = now;
  if (Object.keys(set).length) await PruneConfig.updateOne({ _id: cfg._id }, { $set: set });
}

async function removeList(chatId, cfg, list) {
  const sock = env.getSock();
  const done = [];
  for (const x of list.slice(0, cfg.maxPerRun)) {
    try {
      await sock.groupParticipantsUpdate(chatId, [x.jid], 'remove');
      done.push(x);
    } catch (e) { /* skip */ }
    await sleep(cfg.delay * 1000);
  }
  if (done.length) {
    const unset = {};
    for (const x of done) for (const d of x.ids) { unset[`warned.${d}`] = ''; unset[`joins.${d}`] = ''; }
    await PruneConfig.updateOne({ _id: cfg._id }, { $unset: unset, $set: { lastRun: Date.now(), lastRunRemoved: done.length }, $inc: { totalRemoved: done.length } });
    if (cfg.announce) {
      await sock.sendMessage(chatId, { text: env.marker + `🧹 *Inactive cleanup*\n\nRemoved ${done.length} inactive member${done.length === 1 ? '' : 's'}:\n${done.map(x => `• ${nm(x.jid)}`).join('\n')}` }).catch(() => {});
    }
  }
  return done;
}

function dayKey() { return new Date().toISOString().slice(0, 10); }

async function tickGroup(cfg) {
  const chatId = cfg.chatId;
  if (running.has(chatId)) return;
  running.add(chatId);
  try {
    const meta = await env.getMetadata(chatId);
    if (!meta) return;
    if (!(await botIsAdmin(meta))) return;
    const ev = await evaluate(chatId, cfg, meta);
    const warnedAt = (x) => Math.max(0, ...[...x.ids].map(d => cfg.warned[d] || 0));
    const hasHist = Date.now() - cfg.trackingSince >= Math.min(cfg.days, 30) * DAY || ev.inactive.some(x => x.lastMsg);
    if (!hasHist) return;
    const cleared = {};
    for (const [d, ts] of Object.entries(cfg.warned || {})) {
      const stillInactive = ev.inactive.some(x => x.ids.has(d));
      if (!stillInactive) cleared[`warned.${d}`] = '';
      else if (ts) { /* keep */ }
    }
    if (Object.keys(cleared).length) await PruneConfig.updateOne({ _id: cfg._id }, { $unset: cleared });
    const utcHour = new Date().getUTCHours();
    if (utcHour === cfg.hour && cfg.lastWarnDay !== dayKey()) {
      const fresh = ev.inactive.filter(x => !warnedAt(x)).slice(0, Math.max(cfg.maxPerRun * 3, 30));
      await PruneConfig.updateOne({ _id: cfg._id }, { $set: { lastWarnDay: dayKey() } });
      if (fresh.length) await sendWarn(chatId, cfg, fresh);
    }
    if (cfg.mode === 'auto') {
      const due = ev.inactive.filter(x => { const w = warnedAt(x); return w && Date.now() - w >= cfg.warnHours * HOUR && !(x.lastMsg && x.lastMsg > w); });
      if (due.length) await removeList(chatId, cfg, due);
    }
  } catch (e) {
    console.error('[inactivePrune] tick failed:', e.message);
  } finally { running.delete(chatId); }
}

async function tick() {
  try {
    const cfgs = await PruneConfig.find({ botId: bid(), mode: { $in: ['warn', 'auto'] } });
    for (const c of cfgs) await tickGroup(c);
  } catch (e) { console.error('[inactivePrune] tick:', e.message); }
}

function init(e) {
  env = e;
  if (timer) return;
  timer = setInterval(tick, TICK_MS);
  if (timer.unref) timer.unref();
  setTimeout(tick, 90 * 1000).unref?.();
}

function parseTargets(args, mentioned) {
  const out = new Set();
  for (const a of args) { const d = a.replace(/\D/g, ''); if (d.length >= 7) out.add(d); }
  for (const j of mentioned || []) { const d = digits(j); if (d) out.add(d); }
  return [...out];
}

async function handle(ctx) {
  const { chatId, args, reply, meta, mentioned, p } = ctx;
  const sub = (args[0] || '').toLowerCase();
  const cfg = await getCfg(chatId, true);

  if (!sub || sub === 'status' || sub === 'settings') {
    const ev = await evaluate(chatId, cfg, meta);
    const admin = await botIsAdmin(meta);
    const lines = [`🧹 *INACTIVE PRUNE*${cfg.mode === 'off' ? ' · 🔴 off' : cfg.mode === 'warn' ? ' · 🟡 warn only' : ' · 🟢 auto'}`, '', fmtCfg(cfg), ''];
    lines.push(`👥 ${ev.total} members · ${ev.inactive.length} inactive now · ${ev.exempted} exempt · ${ev.newcomers} in grace`);
    if (!admin) lines.push('⚠️ I am not a group admin, so I cannot remove anyone.');
    const warnedN = Object.keys(cfg.warned || {}).length;
    if (warnedN) lines.push(`📣 ${warnedN} warning id(s) pending`);
    lines.push(`📊 Removed so far: ${cfg.totalRemoved}${cfg.lastRun ? ` · last run ${new Date(cfg.lastRun).toISOString().slice(0, 16).replace('T', ' ')} UTC (${cfg.lastRunRemoved})` : ''}`);
    lines.push('', `_${p} prune help for all options_`);
    return reply(lines.join('\n'));
  }

  if (sub === 'help') return reply(usage(p));

  if (sub === 'set') {
    const key = (args[1] || '').toLowerCase();
    const rest = args.slice(2);
    const val = (rest[0] || '').toLowerCase();
    const num = (min, max, unit) => {
      const d = parseDur(val, unit);
      if (d === null) return null;
      const r = Math.round(d * 100) / 100;
      return r < min || r > max ? null : r;
    };
    const upd = {};
    let msg = null;
    if (key === 'mode') {
      if (!['off', 'warn', 'auto'].includes(val)) return reply('❌ mode must be off, warn or auto.');
      upd.mode = val;
      if (val !== 'off' && cfg.mode === 'off') upd.trackingSince = Date.now();
      msg = `mode → *${val}*`;
    } else if (key === 'days') {
      const v = num(1, 365, 'd'); if (v === null) return reply('❌ days: 1-365 (e.g. 30, 2w).');
      upd.days = Math.round(v); msg = `days → *${upd.days}*`;
    } else if (key === 'minmsgs') {
      const v = val === 'off' ? 0 : Number(val); if (!Number.isInteger(v) || v < 0 || v > 1000) return reply('❌ minmsgs: 0-1000 (0 = off).');
      upd.minMsgs = v; msg = `minmsgs → *${v || 'off'}*`;
    } else if (key === 'window') {
      const v = num(1, 30, 'd'); if (v === null) return reply('❌ window: 1-30 days (chat history is kept 30 days).');
      upd.window = Math.round(v); msg = `window → *${upd.window}d*`;
    } else if (key === 'weeks') {
      const v = val === 'off' ? 0 : Number(val); if (!Number.isInteger(v) || v < 0 || v > 4) return reply('❌ weeks: 0-4 (0 = off).');
      upd.weeks = v; msg = `weeks → *${v || 'off'}*`;
    } else if (key === 'grace') {
      const v = num(0, 90, 'd'); if (v === null) return reply('❌ grace: 0-90 days.');
      upd.grace = Math.round(v); msg = `grace → *${upd.grace}d*`;
    } else if (key === 'warnhours') {
      const d = parseDur(val, 'h'); const v = d === null ? null : Math.round(d * 24);
      if (v === null || v < 1 || v > 720) return reply('❌ warnhours: 1-720 (e.g. 48, 3d).');
      upd.warnHours = v; msg = `warnhours → *${v}*`;
    } else if (key === 'maxperrun') {
      const v = Number(val); if (!Number.isInteger(v) || v < 1 || v > 50) return reply('❌ maxperrun: 1-50.');
      upd.maxPerRun = v; msg = `maxperrun → *${v}*`;
    } else if (key === 'delay') {
      const v = Number(val); if (!Number.isFinite(v) || v < 2 || v > 60) return reply('❌ delay: 2-60 seconds.');
      upd.delay = v; msg = `delay → *${v}s*`;
    } else if (key === 'hour') {
      const v = Number(val); if (!Number.isInteger(v) || v < 0 || v > 23) return reply('❌ hour: 0-23 (UTC).');
      upd.hour = v; msg = `hour → *${v}:00 UTC*`;
    } else if (key === 'exemptadmins' || key === 'announce') {
      if (!['on', 'off'].includes(val)) return reply(`❌ ${key} must be on or off.`);
      upd[key === 'announce' ? 'announce' : 'exemptAdmins'] = val === 'on'; msg = `${key} → *${val}*`;
    } else if (key === 'warnmsg') {
      if (val === 'reset') { upd.warnMsg = ''; msg = 'warning text → *default*'; }
      else {
        const t = rest.join(' ').trim();
        if (t.length < 5 || t.length > 800) return reply('❌ warnmsg: 5-800 characters. Use {names}, {days}, {hours}.');
        upd.warnMsg = t; msg = 'warning text updated';
      }
    } else return reply(`❌ Unknown setting. Options: mode, days, minmsgs, window, weeks, grace, warnhours, maxperrun, delay, hour, exemptadmins, announce, warnmsg.`);
    await PruneConfig.updateOne({ _id: cfg._id }, { $set: upd });
    return reply(`✅ ${msg}`);
  }

  if (sub === 'exempt') {
    const act = (args[1] || '').toLowerCase();
    if (act === 'list') {
      if (!cfg.exempt.length) return reply('📭 No personal exemptions set.');
      return reply(`🛡️ *Exempt from pruning*\n\n${cfg.exempt.map(d => `• ${d}`).join('\n')}`);
    }
    const t = parseTargets(args.slice(2), mentioned);
    if (!['add', 'remove'].includes(act) || !t.length) return reply(`Usage: \`${p} prune exempt add|remove|list <number or @tag>\``);
    const next = new Set(cfg.exempt);
    for (const d of t) { for (const x of idSet(`${d}@s.whatsapp.net`)) act === 'add' ? next.add(x) : next.delete(x); }
    await PruneConfig.updateOne({ _id: cfg._id }, { $set: { exempt: [...next] } });
    return reply(`✅ ${act === 'add' ? 'Exempted' : 'Un-exempted'} ${t.length} number(s).`);
  }

  if (sub === 'forgive') {
    await PruneConfig.updateOne({ _id: cfg._id }, { $set: { warned: {} } });
    return reply('✅ All pending warnings cleared.');
  }

  if (sub === 'reset') {
    await PruneConfig.deleteOne({ _id: cfg._id });
    await PruneConfig.create({ botId: bid(), chatId });
    return reply('✅ Prune settings reset to defaults (mode off).');
  }

  if (['preview', 'dry', 'list', 'warn', 'run'].includes(sub)) {
    const ev = await evaluate(chatId, cfg, meta);
    const histOk = Date.now() - cfg.trackingSince >= Math.min(cfg.days, 30) * DAY || ev.inactive.some(x => x.lastMsg);
    if (sub === 'preview' || sub === 'dry' || sub === 'list') {
      if (!ev.inactive.length) return reply(`✅ Nobody is inactive under the current rules (${cfg.days}d).`);
      const shown = ev.inactive.slice(0, 40);
      const mentions = shown.map(x => x.jid);
      let t = `🧹 *Would remove ${ev.inactive.length}* (rules: ${cfg.days}d${cfg.minMsgs ? ` · ${cfg.minMsgs} msgs/${cfg.window}d` : ''}${cfg.weeks ? ` · ${cfg.weeks} wks` : ''})\n\n`;
      shown.forEach((x, i) => { t += `${i + 1}. @${digits(x.jid)} - ${x.reasons.join(', ')}\n`; });
      if (ev.inactive.length > shown.length) t += `\n...and ${ev.inactive.length - shown.length} more.`;
      if (!histOk) t += `\n\n⚠️ Not enough history yet: members who never spoke are judged from when pruning was set up.`;
      return reply(t, { mentions });
    }
    if (!ev.inactive.length) return reply('✅ Nobody is inactive under the current rules.');
    if (sub === 'warn') {
      const list = ev.inactive.slice(0, 100);
      await sendWarn(chatId, cfg, list);
      return;
    }
    if (!(await botIsAdmin(meta))) return reply('❌ I need to be a group admin to remove people.');
    if ((args[1] || '').toLowerCase() !== 'confirm') {
      const n = Math.min(ev.inactive.length, cfg.maxPerRun);
      return reply(`⚠️ This would remove *${n}* of ${ev.inactive.length} inactive members right now.\nSee them with \`${p} prune preview\`, then run \`${p} prune run confirm\`.`);
    }
    const done = await removeList(chatId, cfg, ev.inactive);
    if (!cfg.announce) return reply(`🧹 Removed ${done.length}.`);
    return;
  }

  return reply(usage(p));
}

module.exports = { init, handle, noteJoin };
