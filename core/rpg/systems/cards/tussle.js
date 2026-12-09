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

const S = 560;
const FPS = 20;
const CX = S / 2;
const CY = 300;
const R = 190;
const ENC = { W: S, H: S, FPS, crf: 26, prefix: 'tussle', preset: 'ultrafast', timeoutMs: 120000 };

function bg(c, sub) {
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
  c.fillText(sub, CX, 82);
}

function ring(c) {
  const rg = c.createRadialGradient(CX, CY, R * 0.2, CX, CY, R + 20);
  rg.addColorStop(0, 'rgba(124,58,237,0.35)');
  rg.addColorStop(1, 'rgba(124,58,237,0.05)');
  c.fillStyle = rg;
  c.beginPath();
  c.arc(CX, CY, R + 20, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 6;
  c.strokeStyle = '#c084fc';
  c.stroke();
}

function disc(c, x, y, sc, al, color, name, label, gold) {
  c.save();
  c.globalAlpha = al;
  const rd = 36 * sc;
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, rd, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = gold ? '#fde68a' : 'rgba(255,255,255,0.8)';
  c.stroke();
  c.fillStyle = '#0b0620';
  c.font = `bold ${Math.round(34 * sc)}px sans-serif`;
  c.textBaseline = 'middle';
  c.fillText(String(name).replace(/^@/, '').charAt(0).toUpperCase() || '?', x, y + 2);
  c.textBaseline = 'alphabetic';
  c.fillStyle = '#fff';
  c.font = `bold ${Math.round(18 * sc)}px sans-serif`;
  c.fillText(String(label).slice(0, 12), x, y + rd + 20);
  c.restore();
}

function roundClip(names, aliveIdx, outIdx, round, total) {
  const n = aliveIdx.length;
  const intro = Math.round(1.2 * FPS);
  const shove = Math.round(1.1 * FPS);
  const hold = Math.round(0.9 * FPS);
  const frameN = intro + shove + hold;
  const outAt = intro + shove - Math.round(0.35 * FPS);
  const ph = aliveIdx.map((_, k) => (k / n) * Math.PI * 2);
  const sp = aliveIdx.map((i) => 0.7 + ((i * 37) % 10) / 14);
  const frames = function* () {
    const cv = createCanvas(S, S);
    const c = cv.getContext('2d');
    for (let f = 0; f < frameN; f++) {
      const t = f / FPS;
      bg(c, `round ${round} of ${total} · ${n} left`);
      ring(c);
      for (let k = 0; k < n; k++) {
        const i = aliveIdx[k];
        const isOut = i === outIdx;
        const stillIn = !isOut || f < outAt;
        let x;
        let y;
        let sc = 1;
        let al = 1;
        if (stillIn) {
          const rad = 60 + 70 * Math.abs(Math.sin(t * sp[k] * 2 + k));
          const a = ph[k] + t * sp[k] * 2.2;
          x = CX + Math.cos(a) * rad;
          y = CY + Math.sin(a) * rad * 0.9;
        } else {
          const kk = (f - outAt) / (FPS * 0.9);
          const a = ph[k] + (outAt / FPS) * sp[k] * 2.2;
          const r0 = 60 + 70 * Math.abs(Math.sin((outAt / FPS) * sp[k] * 2 + k));
          const rr = r0 + kk * 340;
          x = CX + Math.cos(a) * rr;
          y = CY + Math.sin(a) * rr * 0.9 + kk * kk * 120;
          sc = Math.max(0.2, 1 - kk * 0.7);
          al = Math.max(0, 1 - kk * 1.1);
          if (al <= 0) continue;
        }
        disc(c, x, y, sc, al, palette[i % palette.length], names[i], names[i], false);
      }
      if (f >= outAt) {
        const k = Math.min(1, (f - outAt) / (FPS * 0.3));
        c.fillStyle = `rgba(248,113,113,${k})`;
        c.font = 'bold 30px sans-serif';
        c.fillText(`${String(names[outIdx]).slice(0, 14)} is out!`, CX, 535);
      }
      yield cv.toBuffer('raw');
    }
  };
  return encode(frames, ENC);
}

function winClip(name, idx) {
  const frameN = Math.round(3.6 * FPS);
  const rnd = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  const conf = Array.from({ length: 70 }, (_, i) => ({ x: rnd(i) * S, v: 90 + rnd(i + 99) * 160, ph: rnd(i + 7) * 6, col: ['#f472b6', '#60a5fa', '#34d399', '#fbbf24', '#a78bfa', '#fde68a'][i % 6], w: 6 + rnd(i + 3) * 6 }));
  const frames = function* () {
    const cv = createCanvas(S, S);
    const c = cv.getContext('2d');
    for (let f = 0; f < frameN; f++) {
      const t = f / FPS;
      bg(c, 'the last one standing');
      c.save();
      c.globalCompositeOperation = 'lighter';
      const gl = c.createRadialGradient(CX, CY, 0, CX, CY, 220);
      gl.addColorStop(0, `rgba(253,230,138,${0.55 + 0.15 * Math.sin(t * 6)})`);
      gl.addColorStop(1, 'rgba(253,230,138,0)');
      c.fillStyle = gl;
      c.fillRect(0, 0, S, S);
      for (let b = 0; b < 3; b++) {
        const bt = t - b * 0.9;
        if (bt < 0 || bt > 1.2) continue;
        const bx = CX + (b - 1) * 150;
        const by = 190 + (b % 2) * 40;
        for (let p = 0; p < 24; p++) {
          const a = (p / 24) * Math.PI * 2;
          const d = 110 * bt;
          c.fillStyle = `rgba(253,230,138,${1 - bt / 1.2})`;
          c.beginPath();
          c.arc(bx + Math.cos(a) * d, by + Math.sin(a) * d + bt * bt * 40, 4, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();
      const k = Math.min(1, t / 0.5);
      const sc = 1 + 0.9 * (1 - Math.pow(1 - k, 3)) + 0.05 * Math.sin(t * 8);
      disc(c, CX, CY, sc, 1, palette[idx % palette.length], name, name, true);
      for (const p of conf) {
        const y = ((t * p.v + p.ph * 80) % (S + 40)) - 20;
        c.save();
        c.translate(p.x + Math.sin(t * 3 + p.ph) * 14, y);
        c.rotate(t * 4 + p.ph);
        c.fillStyle = p.col;
        c.fillRect(-p.w / 2, -2, p.w, 4);
        c.restore();
      }
      const tk = Math.min(1, Math.max(0, (t - 0.3) / 0.4));
      c.fillStyle = `rgba(253,230,138,${tk})`;
      c.font = 'bold 54px sans-serif';
      c.fillText('WINNER', CX, 500 + (1 - tk) * 20);
      c.fillStyle = `rgba(255,255,255,${tk})`;
      c.font = 'bold 26px sans-serif';
      c.fillText(String(name).slice(0, 20), CX, 540);
      yield cv.toBuffer('raw');
    }
  };
  return encode(frames, ENC);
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
    const tag = (j) => `@${j.split('@')[0]}`;
    await send(ctx, gid, { text: `🎲 *THE REAPING BEGINS*\n━━━━━━━━━━━━━━━\n${t.joiners.map((j) => `• ${tag(j)}`).join('\n')}\n\n_${t.joiners.length - 1} will be pushed out. One remains._`, mentions: t.joiners });
    let alive = t.joiners.map((_, i) => i);
    const total = orderIdx.length - 1;
    for (let r = 0; r < total; r++) {
      const outI = orderIdx[r];
      let mp4 = null;
      try { mp4 = await roundClip(names, alive, outI, r + 1, total); } catch (e) { console.error('[tussle] round clip failed:', e && e.message); }
      const cap = `💥 *Round ${r + 1}/${total}* — ${tag(t.joiners[outI])} is pushed out!\n_${alive.length - 1} left in the ring_`;
      if (mp4) await send(ctx, gid, { video: mp4, gifPlayback: true, mimetype: 'video/mp4', caption: cap, mentions: [t.joiners[outI]] });
      else await send(ctx, gid, { text: cap, mentions: [t.joiners[outI]] });
      alive = alive.filter((i) => i !== outI);
    }
    let wm = null;
    try { wm = await winClip(names[winnerIdx], winnerIdx); } catch (e) { console.error('[tussle] win clip failed:', e && e.message); }
    const wcap = `🏆 *${tag(winner)} IS THE LAST ONE STANDING!*`;
    if (wm) await send(ctx, gid, { video: wm, gifPlayback: true, mimetype: 'video/mp4', caption: wcap, mentions: [winner] });
    else await send(ctx, gid, { text: wcap, mentions: [winner] });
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
