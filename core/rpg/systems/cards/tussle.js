'use strict';
const path = require('path');
const fs = require('fs');
const System = require('../../../models/System');
const { createCanvas } = require('canvas');
const { encode } = require('../../../games/clipEncode');

const KEY = 'tussle_state';
const HOUR = 3600000;
const CHEST_IMG = path.join(__dirname, '../../../../assets/spin/chest/f00.jpg');

const CFG = {
  windowMs: 30000,
  maxJoin: 5,
  minJoin: 2,
  perDay: { omniverse: 10, default: 5 },
  dayStartH: 8,
  dayEndH: 22,
  eventEnd: Date.UTC(2026, 11, 31, 23, 59, 59),
  tokenChests: [
    { cat: 'tavern', from: Date.UTC(2026, 11, 9), to: Date.UTC(2026, 11, 13, 23, 59, 59) },
    { cat: 'omniverse', from: Date.UTC(2026, 11, 27), to: Date.UTC(2026, 11, 31, 23, 59, 59) },
  ],
};

const today = () => new Date().toISOString().slice(0, 10);
const readDoc = async (key) => { const d = await System.findOne({ key }).lean(); return d && d.value; };
const writeDoc = (key, value) => System.updateOne({ key }, { $set: { value } }, { upsert: true });

const active = new Map();
const subjects = new Map();
let busy = false;

async function load() {
  const s = (await readDoc(KEY)) || {};
  if (s.day !== today()) { s.day = today(); s.sched = {}; }
  s.sched = s.sched || {};
  s.tokens = s.tokens || {};
  return s;
}

async function categoryOf(sock, gid) {
  const hit = subjects.get(gid);
  let subject = hit && Date.now() - hit.at < 10 * 60000 ? hit.subject : null;
  if (subject === null) {
    try { subject = String(((await sock.groupMetadata(gid)) || {}).subject || ''); } catch (e) { subject = hit ? hit.subject : ''; }
    subjects.set(gid, { subject, at: Date.now() });
  }
  if (/omni/i.test(subject)) return { cat: 'omniverse', subject };
  if (/tavern/i.test(subject)) return { cat: 'tavern', subject };
  return { cat: 'default', subject };
}

const shuffle = (a) => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };

function daySchedule(n) {
  const base = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
  const lo = base + CFG.dayStartH * HOUR;
  const hi = base + CFG.dayEndH * HOUR;
  return Array.from({ length: n }, () => lo + Math.floor(Math.random() * (hi - lo))).sort((a, b) => a - b);
}

function tokenWindowAt(entry, now) {
  const lo = Math.max(entry.from, now);
  const hi = Math.max(lo + HOUR, entry.to);
  return lo + Math.floor(Math.random() * (hi - lo));
}

const palette = ['#f472b6', '#60a5fa', '#34d399', '#fbbf24', '#a78bfa'];

function clip(names, winnerIdx, order) {
  const S = 560;
  const FPS = 20;
  const n = names.length;
  const CX = S / 2;
  const CY = 300;
  const R = 190;
  const intro = Math.round(1.2 * FPS);
  const per = Math.round(1.1 * FPS);
  const out = order.filter((i) => i !== winnerIdx);
  const total = intro + per * out.length + Math.round(2 * FPS);
  const outAt = {};
  out.forEach((i, k) => { outAt[i] = intro + per * (k + 1) - Math.round(0.35 * FPS); });
  const ph = names.map((_, i) => (i / n) * Math.PI * 2);
  const sp = names.map((_, i) => 0.7 + ((i * 37) % 10) / 14);
  const frames = function* () {
    const cv = createCanvas(S, S);
    const c = cv.getContext('2d');
    for (let f = 0; f < total; f++) {
      const t = f / FPS;
      const g = c.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#0b0620');
      g.addColorStop(1, '#1b0f3a');
      c.fillStyle = g;
      c.fillRect(0, 0, S, S);
      c.textAlign = 'center';
      c.fillStyle = '#e9d5ff';
      c.font = 'bold 38px sans-serif';
      c.fillText('THE REAPING', CX, 52);
      c.fillStyle = '#a78bfa';
      c.font = '20px sans-serif';
      c.fillText(f < intro ? 'the tussle begins...' : (f >= total - Math.round(2 * FPS) ? 'last one standing' : 'pushed out of the ring'), CX, 82);
      const rg = c.createRadialGradient(CX, CY, R * 0.2, CX, CY, R + 20);
      rg.addColorStop(0, 'rgba(124,58,237,0.35)');
      rg.addColorStop(1, 'rgba(124,58,237,0.05)');
      c.fillStyle = rg;
      c.beginPath();
      c.arc(CX, CY, R + 20, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 6;
      c.strokeStyle = '#c084fc';
      c.beginPath();
      c.arc(CX, CY, R + 20, 0, Math.PI * 2);
      c.stroke();
      const alive = names.map((_, i) => (outAt[i] === undefined || f < outAt[i]));
      const aliveN = alive.filter(Boolean).length;
      for (let i = 0; i < n; i++) {
        let x;
        let y;
        let sc = 1;
        let al = 1;
        if (alive[i]) {
          const rad = aliveN === 1 ? 0 : 60 + 70 * Math.abs(Math.sin(t * sp[i] * 2 + i));
          const a = ph[i] + t * sp[i] * 2.2;
          x = CX + Math.cos(a) * rad;
          y = CY + Math.sin(a) * rad * 0.9;
        } else {
          const k = (f - outAt[i]) / (FPS * 0.9);
          const a = ph[i] + outAt[i] / FPS * sp[i] * 2.2;
          const r0 = 60 + 70 * Math.abs(Math.sin(outAt[i] / FPS * sp[i] * 2 + i));
          const rr = r0 + k * 340;
          x = CX + Math.cos(a) * rr;
          y = CY + Math.sin(a) * rr * 0.9 + k * k * 120;
          sc = Math.max(0.2, 1 - k * 0.7);
          al = Math.max(0, 1 - k * 1.1);
          if (al <= 0) continue;
        }
        const win = i === winnerIdx && f >= total - Math.round(2 * FPS);
        if (win) {
          const k = Math.min(1, (f - (total - Math.round(2 * FPS))) / (FPS * 0.5));
          x += (CX - x) * k;
          y += (CY - y) * k;
          sc = 1 + 0.5 * k;
          c.save();
          c.globalCompositeOperation = 'lighter';
          const gl = c.createRadialGradient(x, y, 0, x, y, 120);
          gl.addColorStop(0, 'rgba(253,230,138,0.7)');
          gl.addColorStop(1, 'rgba(253,230,138,0)');
          c.fillStyle = gl;
          c.fillRect(x - 120, y - 120, 240, 240);
          c.restore();
        }
        c.save();
        c.globalAlpha = al;
        const rd = 36 * sc;
        c.fillStyle = palette[i % palette.length];
        c.beginPath();
        c.arc(x, y, rd, 0, Math.PI * 2);
        c.fill();
        c.lineWidth = 4;
        c.strokeStyle = win ? '#fde68a' : 'rgba(255,255,255,0.8)';
        c.stroke();
        c.fillStyle = '#0b0620';
        c.font = `bold ${Math.round(34 * sc)}px sans-serif`;
        c.textBaseline = 'middle';
        c.fillText(String(names[i]).replace(/^@/, '').charAt(0).toUpperCase() || '?', x, y + 2);
        c.textBaseline = 'alphabetic';
        c.fillStyle = '#fff';
        c.font = `bold ${Math.round(18 * sc)}px sans-serif`;
        c.fillText(String(names[i]).slice(0, 12), x, y + rd + 20);
        c.restore();
      }
      if (f >= total - Math.round(2 * FPS)) {
        const k = Math.min(1, (f - (total - Math.round(2 * FPS))) / (FPS * 0.5));
        c.fillStyle = `rgba(253,230,138,${k})`;
        c.font = 'bold 44px sans-serif';
        c.fillText('WINNER', CX, 520);
        c.fillStyle = `rgba(255,255,255,${k})`;
        c.font = 'bold 24px sans-serif';
        c.fillText(String(names[winnerIdx]).slice(0, 20), CX, 550);
      }
      yield cv.toBuffer('raw');
    }
  };
  return encode(frames, { W: S, H: S, FPS, crf: 26, prefix: 'tussle', preset: 'ultrafast', timeoutMs: 120000 });
}

async function send(ctx, gid, payload) {
  try { return await ctx.sock.sendMessage(gid, payload); } catch (e) { console.error('[tussle] send failed:', e && e.message); return null; }
}

async function spawn(ctx, gid, { real = false } = {}) {
  if (active.has(gid)) return { ok: false, reason: 'A tussle is already running there.' };
  const t = { gid, joiners: [], real, timer: null, closed: false };
  active.set(gid, t);
  const text = `🎁 *A CHEST HAS APPEARED!*\n━━━━━━━━━━━━━━━\n_Type_ \`${ctx.prefix} tussle\` _to enter the reaping bowl._\n\n⏳ *30 seconds* · closes at *${CFG.maxJoin}* players\n_One name is drawn. If only one person enters, the chest vanishes._`;
  let sent = null;
  try {
    if (fs.existsSync(CHEST_IMG)) sent = await ctx.sock.sendMessage(gid, { image: fs.readFileSync(CHEST_IMG), caption: text });
  } catch (e) { sent = null; }
  if (!sent) await send(ctx, gid, { text });
  t.timer = setTimeout(() => { resolve(ctx, gid).catch((e) => console.error('[tussle] resolve failed:', e && e.message)); }, CFG.windowMs);
  return { ok: true };
}

async function join(ctx, gid, jid) {
  const t = active.get(gid);
  if (!t || t.closed || t.full) return { ok: false, text: '🕳️ There is no open chest to tussle for right now.' };
  if (t.joiners.includes(jid)) return { ok: false, text: '🪙 You are already in the reaping bowl.' };
  t.joiners.push(jid);
  const left = CFG.maxJoin - t.joiners.length;
  if (left <= 0) {
    t.full = true;
    clearTimeout(t.timer);
    setImmediate(() => resolve(ctx, gid).catch((e) => console.error('[tussle] resolve failed:', e && e.message)));
    return { ok: true, text: `🪙 *${ctx.nameOf(jid)}* enters the bowl!\n🔒 *The bowl is full!*`, mentions: [jid] };
  }
  return { ok: true, text: `🪙 *${ctx.nameOf(jid)}* enters the bowl! (${t.joiners.length}/${CFG.maxJoin})`, mentions: [jid] };
}

async function resolve(ctx, gid) {
  const t = active.get(gid);
  if (!t || t.closed) return;
  t.closed = true;
  clearTimeout(t.timer);
  try {
    if (t.joiners.length < CFG.minJoin) {
      await send(ctx, gid, { text: `💨 *The chest crumbles to dust...*\n_Not enough people entered the bowl._` });
      if (t.real) await rearm(t.cat || null);
      return;
    }
    let pool = t.joiners;
    if (t.real) {
      const flags = await Promise.all(t.joiners.map((j) => ctx.canWin(j)));
      const ok = t.joiners.filter((j, i) => flags[i]);
      if (ok.length) pool = ok;
    }
    const winner = pool[Math.floor(Math.random() * pool.length)];
    const rest = shuffle(t.joiners.filter((j) => j !== winner));
    const order = [...rest, winner];
    const names = t.joiners.map((j) => ctx.nameOf(j));
    const winnerIdx = t.joiners.indexOf(winner);
    const orderIdx = order.map((j) => t.joiners.indexOf(j));
    const eligible = t.real && (await ctx.canWin(winner));
    let mp4 = null;
    try { mp4 = await clip(names, winnerIdx, orderIdx); } catch (e) { console.error('[tussle] clip failed:', e && e.message); }
    const cap = `🎲 *THE REAPING*\n━━━━━━━━━━━━━━━\n${t.joiners.map((j) => `• @${j.split('@')[0]}`).join('\n')}\n\n🏆 *@${winner.split('@')[0]}* is the last one standing!`;
    if (mp4) await send(ctx, gid, { video: mp4, gifPlayback: true, mimetype: 'video/mp4', caption: cap, mentions: t.joiners });
    else await send(ctx, gid, { text: cap, mentions: t.joiners });
    await new Promise((r) => setTimeout(r, 1500));
    if (eligible) {
      await ctx.giveLegendary(winner);
      if (t.cat) await markDone(t.cat);
      let tok = null;
      try { tok = await ctx.tokenClip(); } catch (e) { tok = null; }
      const text = `🌈 *LEGENDARY TOKEN!*\n@${winner.split('@')[0]} opens the chest and a rainbow token floats out.\n_It guarantees a Tier 5 — unlock it with_ \`${ctx.prefix} spin\``;
      if (tok) await send(ctx, gid, { video: tok, gifPlayback: true, mimetype: 'video/mp4', caption: text, mentions: [winner] });
      else await send(ctx, gid, { text, mentions: [winner] });
    } else {
      await send(ctx, gid, { text: `📦 @${winner.split('@')[0]} opens the chest...\n\n💨 *It was a dud.* Nothing inside but dust.\n_Better luck at the next chest._`, mentions: [winner] });
      if (t.real) await rearm(t.cat || null);
    }
  } finally {
    active.delete(gid);
  }
}

async function markDone(cat) {
  const s = await load();
  s.tokens[cat] = { ...(s.tokens[cat] || {}), done: true };
  await writeDoc(KEY, s);
}

async function rearm(cat) {
  if (!cat) return;
  const s = await load();
  const e = CFG.tokenChests.find((x) => x.cat === cat);
  if (!e || (s.tokens[cat] || {}).done) return;
  const now = Date.now();
  s.tokens[cat] = { at: now + 20 * 60000 + Math.floor(Math.random() * 3 * HOUR), done: false };
  await writeDoc(KEY, s);
}

async function tick(ctx) {
  if (busy) return;
  busy = true;
  try {
    const now = Date.now();
    if (now > CFG.eventEnd || !ctx.enabled()) return;
    const s = await load();
    let dirty = false;
    for (const gid of ctx.groups()) {
      const { cat } = await categoryOf(ctx.sock, gid);
      if (s.sched[gid] === undefined) { s.sched[gid] = daySchedule(CFG.perDay[cat] || CFG.perDay.default); dirty = true; }
      const entry = CFG.tokenChests.find((x) => x.cat === cat);
      if (entry && !active.has(gid)) {
        const st = s.tokens[cat] || {};
        if (!st.done && now >= entry.from) {
          if (!st.at) { s.tokens[cat] = { at: tokenWindowAt(entry, now), done: false }; dirty = true; }
          else if (now >= st.at && now <= entry.to + 24 * HOUR) {
            s.tokens[cat] = { at: now + 365 * 24 * HOUR, done: false };
            dirty = true;
            const r = await spawn(ctx, gid, { real: true });
            if (r.ok) { active.get(gid).cat = cat; }
            continue;
          }
        }
      }
      const due = s.sched[gid].filter((x) => x <= now);
      if (due.length && !active.has(gid)) {
        s.sched[gid] = s.sched[gid].filter((x) => x > now);
        dirty = true;
        if (now - Math.max(...due) < 30 * 60000) {
          await spawn(ctx, gid, { real: false });
        }
      }
    }
    if (dirty) await writeDoc(KEY, s);
  } catch (e) {
    console.error('[tussle] tick failed:', e && e.message);
  } finally {
    busy = false;
  }
}

async function listGroups(ctx) {
  const rows = [];
  for (const gid of ctx.groups()) {
    const { cat, subject } = await categoryOf(ctx.sock, gid);
    rows.push({ gid, cat, subject: subject || gid });
  }
  return rows;
}

async function status() {
  const s = await load();
  const f = (cat) => { const t = s.tokens[cat] || {}; return t.done ? 'won' : (t.at && t.at < Date.now() + 300 * 24 * HOUR ? `due ${new Date(t.at).toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'pending'); };
  return `🎁 *TUSSLE CHESTS*\n━━━━━━━━━━━━━━━\n🏛️ Omniverse: ${CFG.perDay.omniverse}/day · duds only\n🌍 Others: ${CFG.perDay.default}/day · duds only\n🌈 Token chests\n   Tavern (Dec 9-13): ${f('tavern')}\n   Omniverse (Dec 27-31): ${f('omniverse')}`;
}

module.exports = { spawn, join, tick, listGroups, status, CFG, categoryOf };
