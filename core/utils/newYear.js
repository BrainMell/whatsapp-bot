'use strict';

const fs = require('fs');
const path = require('path');
const { createCanvas } = require('canvas');

const FILE = path.resolve(process.cwd(), 'temp', 'newyear.json');
const YEAR = new Date().getUTCFullYear() + 1;
const GH_MID = Date.UTC(YEAR, 0, 1, 0, 0, 0);
const NG_MID = GH_MID - 3600000;
const SLOT_MS = 5 * 60000;
const LAST_MS = 20 * 60000;
const WINDOW_MS = 2 * 60000;
const W = 480;
const H = 480;
const FPS = 10;
const SECS = 5;
const FAMILY = '"QSans", "DejaVu Sans", sans-serif';

let env = null;
let timer = null;
let busy = false;
let state = null;

function load() {
  if (state) return state;
  state = { groups: [], sent: {} };
  try {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    state.groups = Array.isArray(j.groups) ? j.groups : [];
    state.sent = j.sent && typeof j.sent === 'object' ? j.sent : {};
  } catch (e) { /* first run */ }
  return state;
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(state));
  } catch (e) { /* ignore */ }
}

function slots() {
  const out = [];
  const lastStretch = GH_MID - LAST_MS;
  for (let t = NG_MID - 12 * SLOT_MS; t < lastStretch; t += SLOT_MS) {
    if (t === NG_MID) out.push({ id: 'ng-final', at: t, kind: 'ng' });
    else out.push({ id: 'cd-' + t, at: t, kind: 'count', window: WINDOW_MS });
  }
  for (let t = lastStretch; t < GH_MID; t += 60000) {
    out.push({ id: 'cd-' + t, at: t, kind: 'count', window: 45000, tag: t === lastStretch });
  }
  out.push({ id: 'gh-final', at: GH_MID, kind: 'gh' });
  return out;
}

function parts(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
}

const pad = (n) => String(n).padStart(2, '0');

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const PALETTE = ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f72585', '#b5179e', '#fee440', '#ffffff'];

function makeBursts(seed, count, spanSec) {
  const r = rng(seed);
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push({
      t0: (i / count) * spanSec + r() * 0.4,
      x: 70 + r() * (W - 140),
      y: 60 + r() * 190,
      color: PALETTE[Math.floor(r() * PALETTE.length)],
      n: 26 + Math.floor(r() * 14),
      speed: 70 + r() * 60,
      rot: r() * 6.28,
    });
  }
  return out;
}

function drawSky(ctx, t, stars) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#050816');
  g.addColorStop(0.6, '#150b3a');
  g.addColorStop(1, '#2d1457');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (const s of stars) {
    const a = 0.35 + 0.65 * Math.abs(Math.sin(t * s.sp + s.ph));
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, 6.283);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawBursts(ctx, t, bursts) {
  for (const b of bursts) {
    const age = (t - b.t0 + 40) % 2.2;
    if (age < 0 || age > 1.6) continue;
    const k = age / 1.6;
    ctx.strokeStyle = b.color;
    ctx.fillStyle = b.color;
    for (let i = 0; i < b.n; i++) {
      const ang = b.rot + (i / b.n) * 6.283;
      const d = b.speed * (1 - Math.pow(1 - k, 2));
      const px = b.x + Math.cos(ang) * d;
      const py = b.y + Math.sin(ang) * d + 40 * k * k;
      const d2 = b.speed * (1 - Math.pow(1 - Math.max(0, k - 0.08), 2));
      const qx = b.x + Math.cos(ang) * d2;
      const qy = b.y + Math.sin(ang) * d2 + 40 * Math.max(0, k - 0.08) * Math.max(0, k - 0.08);
      ctx.globalAlpha = Math.max(0, 1 - k);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(qx, qy);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px, py, 2.2 * (1 - k * 0.5), 0, 6.283);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function center(ctx, text, x, y, size, color, weight) {
  ctx.font = `${weight || 'bold'} ${size}px ${FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function digitsRow(ctx, str, cx, cy, size, color) {
  const cell = size * 0.62;
  const total = str.length * cell;
  let x = cx - total / 2 + cell / 2;
  for (const ch of str) {
    if (ch === ':') {
      center(ctx, ch, x, cy - size * 0.06, size, color);
    } else {
      center(ctx, ch, x, cy, size, color);
    }
    x += cell;
  }
}

function clockCard(ctx, label, y, remainMs, accent, done) {
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  const x = 40;
  const w = W - 80;
  const h = 136;
  ctx.beginPath();
  ctx.moveTo(x + 22, y);
  ctx.arcTo(x + w, y, x + w, y + h, 22);
  ctx.arcTo(x + w, y + h, x, y + h, 22);
  ctx.arcTo(x, y + h, x, y, 22);
  ctx.arcTo(x, y, x + w, y, 22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  center(ctx, label, W / 2, y + 26, 20, accent);
  if (done) {
    center(ctx, `${YEAR} IS HERE`, W / 2, y + 84, 44, '#ffd166');
    return;
  }
  const [hh, mm, ss] = parts(remainMs);
  digitsRow(ctx, `${pad(hh)}:${pad(mm)}:${pad(ss)}`, W / 2, y + 84, 62, '#ffffff');
  const frac = (remainMs % 1000) / 1000;
  ctx.fillStyle = accent;
  ctx.fillRect(x + 28, y + h - 18, (w - 56) * (1 - frac), 4);
}

function* countFrames(startAt, kind) {
  const stars = [];
  const r = rng(7);
  for (let i = 0; i < 70; i++) stars.push({ x: r() * W, y: r() * H, r: 0.6 + r() * 1.4, sp: 1 + r() * 3, ph: r() * 6.28 });
  const bursts = makeBursts(startAt % 100000, 5, SECS);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const total = FPS * SECS;
  for (let i = 0; i < total; i++) {
    const t = i / FPS;
    const now = startAt + t * 1000;
    drawSky(ctx, t, stars);
    drawBursts(ctx, t, bursts);
    center(ctx, `${YEAR}`, W / 2, 62, 58, '#ffd166');
    center(ctx, 'COUNTDOWN', W / 2, 108, 20, '#c9b8ff');
    const ngDone = now >= NG_MID;
    clockCard(ctx, 'NIGERIA  ·  WAT', 140, NG_MID - now, '#4cc9f0', ngDone);
    clockCard(ctx, 'GHANA  ·  GMT', 292, GH_MID - now, '#ef476f', false);
    center(ctx, 'Ghana is 1 hour behind Nigeria', W / 2, 452, 16, '#9d8fd0', 'normal');
    yield canvas.toBuffer('raw');
  }
}

function* finalFrames(kind) {
  const stars = [];
  const r = rng(kind === 'ng' ? 11 : 23);
  for (let i = 0; i < 70; i++) stars.push({ x: r() * W, y: r() * H, r: 0.6 + r() * 1.4, sp: 1 + r() * 3, ph: r() * 6.28 });
  const bursts = makeBursts(kind === 'ng' ? 5 : 9, 11, SECS);
  const confetti = [];
  for (let i = 0; i < 70; i++) confetti.push({ x: r() * W, v: 60 + r() * 120, ph: r() * 6.28, c: PALETTE[Math.floor(r() * PALETTE.length)], s: 4 + r() * 5, o: r() * H });
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const total = FPS * SECS;
  const accent = kind === 'ng' ? '#4cc9f0' : '#ef476f';
  for (let i = 0; i < total; i++) {
    const t = i / FPS;
    drawSky(ctx, t, stars);
    drawBursts(ctx, t, bursts);
    for (const c of confetti) {
      const y = (c.o + c.v * t) % (H + 20) - 10;
      ctx.fillStyle = c.c;
      ctx.globalAlpha = 0.9;
      ctx.save();
      ctx.translate(c.x + Math.sin(t * 2 + c.ph) * 14, y);
      ctx.rotate(t * 3 + c.ph);
      ctx.fillRect(-c.s / 2, -c.s / 4, c.s, c.s / 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    const pop = Math.min(1, t / 0.5);
    const sc = 0.6 + 0.4 * (1 - Math.pow(1 - pop, 3)) + 0.015 * Math.sin(t * 6);
    ctx.save();
    ctx.translate(W / 2, 205);
    ctx.scale(sc, sc);
    center(ctx, 'HAPPY', 0, -78, 58, '#ffffff');
    center(ctx, 'NEW YEAR', 0, -18, 58, '#ffffff');
    ctx.restore();
    ctx.save();
    ctx.translate(W / 2, 310);
    ctx.scale(sc, sc);
    ctx.shadowColor = '#ffd166';
    ctx.shadowBlur = 26;
    center(ctx, `${YEAR}`, 0, 0, 120, '#ffd166');
    ctx.restore();
    center(ctx, kind === 'ng' ? 'NIGERIA, IT IS MIDNIGHT' : 'GHANA, IT IS MIDNIGHT', W / 2, 400, 24, accent);
    center(ctx, kind === 'ng' ? 'Ghana joins in one hour' : 'Same year, second midnight', W / 2, 434, 17, '#c9b8ff', 'normal');
    yield canvas.toBuffer('raw');
  }
}

async function render(kind, startAt) {
  try { await require('./quoteSticker').ensureFonts(); } catch (e) { /* fonts optional */ }
  const { encode } = require('../games/clipEncode');
  const gen = kind === 'count' ? () => countFrames(startAt) : () => finalFrames(kind);
  return encode(gen, { W, H, FPS, crf: 24, prefix: 'ny', timeoutMs: 60000 });
}

function span(ms) {
  const [h, m] = parts(ms);
  if (h <= 0 && m <= 0) return 'under a minute';
  return (h ? `${h}h ` : '') + `${m}m`;
}

function captionFor(kind, now) {
  if (kind === 'ng') {
    return `🎆 *HAPPY NEW YEAR, NIGERIA!* 🇳🇬\nIt's midnight on the Nigerian clock, ${YEAR} has arrived! 🥳\nGhana is one hour behind, so we celebrate again in *${span(GH_MID - now)}*.`;
  }
  if (kind === 'gh') {
    return `🎇 *HAPPY NEW YEAR... AGAIN!* 🇬🇭\nWhy twice? Ghana runs on GMT and Nigeria on WAT, one hour ahead. Nigerians welcomed ${YEAR} an hour ago, and now it's finally midnight in Ghana.\nSame year, two midnights. 🥂\nHere's to health, wealth, peace and a stellar ${YEAR}! 🇳🇬🤝🇬🇭`;
  }
  const lines = [`⏳ *${YEAR} IS ALMOST HERE!*`];
  if (now < NG_MID) lines.push(`🇳🇬 Nigeria: *${span(NG_MID - now)}* to midnight`);
  else lines.push(`🇳🇬 Nigeria: already in ${YEAR} 🎉`);
  lines.push(`🇬🇭 Ghana: *${span(GH_MID - now)}* to midnight`);
  lines.push('_Ghana is 1 hour behind Nigeria_');
  return lines.join('\n');
}

async function everyone(sock, chatId) {
  try {
    const meta = await sock.groupMetadata(chatId);
    return (meta.participants || []).map((p) => p.id).filter(Boolean);
  } catch (e) {
    return [];
  }
}

async function sendVid(sock, jid, content) {
  let last;
  for (let i = 0; i < 3; i++) {
    try { return await sock.sendMessage(jid, content); } catch (e) {
      last = e;
      console.error('[newYear] video send attempt', i + 1, 'failed:', e.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw last;
}

async function sendSlot(slot) {
  const st = load();
  const groups = st.groups.slice();
  if (!groups.length || !env) return;
  const sock = env.getSock();
  if (!sock) return;
  const startAt = Date.now() + 2500;
  const buf = await render(slot.kind, startAt);
  const caption = (env.marker || '') + captionFor(slot.kind, slot.kind === 'count' ? startAt : Math.max(slot.at, Date.now()));
  for (const g of groups) {
    try {
      await sendVid(sock, g, { video: buf, mimetype: 'video/mp4', gifPlayback: true, caption, ...(slot.tag === false ? {} : { mentions: await everyone(sock, g) }) });
    } catch (e) {
      console.error('[newYear] send failed for', g, e.message);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  if (slot.kind === 'gh' || slot.kind === 'ng') {
    let sticker = null;
    try { sticker = fs.readFileSync(path.resolve(__dirname, '..', 'assets', 'newyear', 'howl.webp')); } catch (e) { console.error('[newYear] sticker missing:', e.message); }
    let ogg = null;
    try { ogg = fs.readFileSync(path.resolve(__dirname, '..', 'assets', 'newyear', 'howl.ogg')); } catch (e) {}
    if (sticker) {
      for (const g of groups) {
        for (let i = 0; i < 20; i++) {
          try {
            if (ogg) {
              try { await require('./soundSticker').send(sock, g, sticker, ogg, {}); }
              catch (e) { await sock.sendMessage(g, { sticker }); }
            } else {
              await sock.sendMessage(g, { sticker });
            }
          } catch (e) { console.error('[newYear] sticker failed:', e.message); break; }
          await new Promise((r) => setTimeout(r, 900));
        }
      }
    }
  }
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const st = load();
    const now = Date.now();
    for (const slot of slots()) {
      if (st.sent[slot.id]) continue;
      if (now < slot.at || now >= slot.at + (slot.window || WINDOW_MS)) continue;
      st.sent[slot.id] = true;
      save();
      console.log('🎆 [newYear] firing', slot.id);
      await sendSlot(slot);
    }
  } catch (e) {
    console.error('[newYear] tick error:', e.message);
  } finally {
    busy = false;
  }
}

function init(e) {
  env = e;
  load();
  if (timer) clearInterval(timer);
  timer = setInterval(tick, 15000);
  if (timer.unref) timer.unref();
}

async function handle({ chatId, args, reply, sock, marker }) {
  const st = load();
  const a = (args[0] || 'status').toLowerCase();
  if (a === 'on') {
    if (!st.groups.includes(chatId)) st.groups.push(chatId);
    save();
    await reply(`🎆 New Year countdown is *ON* for this group.\nA countdown GIF every 5 minutes until midnight, then happy-new-year messages for Nigeria (${new Date(NG_MID).toISOString().slice(11, 16)} UTC) and Ghana (00:00 UTC).`);
    if (Date.now() < GH_MID) {
      const startAt = Date.now() + 2500;
      const buf = await render('count', startAt);
      console.log('[newYear] rendered', buf.length, 'bytes');
      await sendVid(sock, chatId, { video: buf, mimetype: 'video/mp4', gifPlayback: true, caption: marker + captionFor('count', startAt), mentions: await everyone(sock, chatId) });
    }
    return;
  }
  if (a === 'off') {
    st.groups = st.groups.filter((g) => g !== chatId);
    save();
    return reply('🛑 New Year countdown is *OFF* for this group.');
  }
  if (a === 'test') {
    const kind = ['ng', 'gh'].includes((args[1] || '').toLowerCase()) ? args[1].toLowerCase() : 'count';
    await reply('🎬 rendering a preview...');
    const startAt = Date.now() + 2500;
    const buf = await render(kind, startAt);
    return sendVid(sock, chatId, { video: buf, mimetype: 'video/mp4', gifPlayback: true, caption: marker + captionFor(kind, kind === 'count' ? startAt : Date.now()), mentions: await everyone(sock, chatId) });
  }
  const next = slots().find((s) => s.at + WINDOW_MS > Date.now() && !st.sent[s.id]);
  return reply([
    `🎆 *New Year countdown*: ${st.groups.includes(chatId) ? '*ON*' : 'off'} for this group`,
    `Nigeria midnight: ${new Date(NG_MID).toISOString().replace('T', ' ').slice(0, 16)} UTC`,
    `Ghana midnight: ${new Date(GH_MID).toISOString().replace('T', ' ').slice(0, 16)} UTC`,
    next ? `Next post: ${new Date(next.at).toISOString().slice(11, 16)} UTC (${next.kind === 'count' ? 'countdown' : next.kind === 'ng' ? 'Nigeria new year' : 'Ghana new year'})` : 'All posts are done.',
    '',
    '`newyear on` · `newyear off` · `newyear test` · `newyear test ng` · `newyear test gh`',
  ].join('\n'));
}

module.exports = { init, handle, slots };
