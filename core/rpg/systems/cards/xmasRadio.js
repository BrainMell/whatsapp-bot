'use strict';
// 🎄 CHRISTMAS RADIO (owner 2026-12-06): from the moment the server boots, every hour each card-active group gets a Christmas song as a
// circular VIDEO NOTE. The song comes from the same audio lookup `.s audio` uses (random Christmas query); the picture is a looping
// animation - twinkling tree pulsing on the beat, orbiting baubles, an equalizer ring, falling snow - rendered with node-canvas and
// muxed with ffmpeg (30 s clip, fade in/out). Fail-silent: any problem just skips this hour.  XMAS_RADIO=0 off, XMAS_RADIO_MIN=<minutes>.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { createCanvas } = require('canvas');
const axios = require('axios');

const SONGS = [
  'Last Christmas Wham', 'All I Want for Christmas Is You Mariah Carey', 'Jingle Bell Rock Bobby Helms', 'Rockin Around the Christmas Tree Brenda Lee',
  'Santa Tell Me Ariana Grande', 'Its Beginning to Look a Lot Like Christmas Michael Buble', 'Feliz Navidad Jose Feliciano', 'Merry Christmas Everyone Shakin Stevens',
  'Do They Know Its Christmas Band Aid', 'Fairytale of New York Pogues', 'Underneath the Tree Kelly Clarkson', 'Santa Baby Eartha Kitt', 'White Christmas Bing Crosby',
  'Let It Snow Dean Martin', 'Winter Wonderland Ella Fitzgerald', 'Silver Bells Bing Crosby', 'Jingle Bells Frank Sinatra', 'Mistletoe Justin Bieber',
  'Wonderful Christmastime Paul McCartney', 'A Holly Jolly Christmas Burl Ives', 'Sleigh Ride Ella Fitzgerald', 'Christmas Tree Farm Taylor Swift',
  'Santa Claus Is Comin to Town Michael Jackson', 'Little Saint Nick Beach Boys', 'Carol of the Bells', 'Silent Night Christmas carol', 'O Holy Night', 'Deck the Halls',
  'Hark the Herald Angels Sing', 'Step Into Christmas Elton John', 'Driving Home for Christmas Chris Rea', 'I Wish It Could Be Christmas Everyday Wizzard',
  'Christmas Lights Coldplay', 'Blue Christmas Elvis Presley', 'Have Yourself a Merry Little Christmas Judy Garland', 'Its the Most Wonderful Time of the Year Andy Williams',
  'Frosty the Snowman', 'Rudolph the Red Nosed Reindeer Gene Autry', 'The Christmas Song Nat King Cole', 'Run Rudolph Run Chuck Berry', 'Mele Kalikimaka Bing Crosby',
  'Christmas Eve Sarajevo Trans-Siberian Orchestra', 'Santa Claus Is Back in Town Elvis Presley', 'Last Christmas Taylor Swift', 'Man With the Bag Kay Starr',
];
const W = 480, H = 480, FRAMES = 48, FPS = 12, TAU = Math.PI * 2;
const recent = [];
let timer = null;
let busy = false;

const inWindow = (now = Date.now()) => now >= Date.UTC(2026, 11, 1) && now < Date.UTC(2027, 0, 2);

function run(bin, args, timeout = 120000) {
  return new Promise((resolve, reject) => execFile(bin, args, { timeout, maxBuffer: 1 << 24 }, (e, so, se) => (e ? reject(new Error((se || e.message || '').slice(0, 200))) : resolve(so))));
}

function renderLoop(title) {
  const bufs = [];
  const bulbs = Array.from({ length: 26 }, (_, i) => { const row = 1 + Math.floor(i / 5), x = ((i % 5) - 2) * (22 + row * 9) * 0.5 + (row % 2 ? 8 : -8); return { x, y: -70 + row * 44 + ((i * 37) % 11), hue: (i * 47) % 360 }; });
  const snow = Array.from({ length: 70 }, (_, i) => ({ x: (i * 97) % W, y0: (i * 53) % H, s: 1 + (i % 4) * 0.7, v: 1 + (i % 3), ph: i }));
  for (let f = 0; f < FRAMES; f++) {
    const t = f / FRAMES, beat = (Math.sin(TAU * t * 2 - 1.2) + 1) / 2;              // 8 beats per 4 s loop = 120 bpm
    const cv = createCanvas(W, H), c = cv.getContext('2d');
    const bg = c.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.72); bg.addColorStop(0, '#12382a'); bg.addColorStop(0.6, '#0a1f2e'); bg.addColorStop(1, '#050a14');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    // snow (integer fall cycles -> seamless loop)
    for (const s of snow) { const y = (s.y0 + t * H * s.v) % H, x = s.x + Math.sin(TAU * t + s.ph) * 7; c.fillStyle = `rgba(255,255,255,${0.35 + s.s * 0.15})`; c.beginPath(); c.arc(x, y, s.s, 0, TAU); c.fill(); }
    // equalizer ring
    c.save(); c.translate(W / 2, H / 2);
    for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU, h = 8 + 30 * (0.5 + 0.5 * Math.sin(TAU * (2 * t) + i * 0.9)) * (0.55 + 0.45 * beat) * (0.6 + 0.4 * Math.sin(i * 1.7)); c.strokeStyle = `hsl(${(i * 7 + t * 360) % 360},85%,${55 + beat * 12}%)`; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(Math.cos(a) * 188, Math.sin(a) * 188); c.lineTo(Math.cos(a) * (188 - h), Math.sin(a) * (188 - h)); c.stroke(); }
    // tree
    const sway = Math.sin(TAU * t) * 0.012;
    c.save(); c.translate(0, 18); c.rotate(sway);
    c.fillStyle = '#5a3a1e'; c.fillRect(-12, 88, 24, 30);
    for (let k = 0; k < 4; k++) { const y = -78 + k * 44, w = 44 + k * 24; const g = c.createLinearGradient(0, y - 40, 0, y + 30); g.addColorStop(0, '#2d8f4e'); g.addColorStop(1, '#14602e'); c.fillStyle = g; c.beginPath(); c.moveTo(0, y - 44); c.lineTo(w, y + 30); c.lineTo(-w, y + 30); c.closePath(); c.fill(); }
    for (const b of bulbs) { const tw = 0.5 + 0.5 * Math.sin(TAU * (t * 2) + b.hue * 0.1); c.fillStyle = `hsla(${b.hue},95%,${55 + tw * 25}%,${0.55 + 0.45 * Math.max(tw, beat * 0.8)})`; c.beginPath(); c.arc(b.x * 1.25, b.y, 4 + tw * 2.2 + beat * 1.5, 0, TAU); c.fill(); }
    // star
    const sr = 20 + beat * 5; c.fillStyle = '#ffe27a'; c.shadowColor = '#ffd23a'; c.shadowBlur = 20 + beat * 22;
    c.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2 + t * TAU * 0.5, r = i % 2 ? sr * 0.45 : sr; c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, -128 + Math.sin(a) * r); } c.closePath(); c.fill(); c.shadowBlur = 0;
    c.restore();
    // orbiting baubles
    for (let i = 0; i < 6; i++) { const a = t * TAU + (i / 6) * TAU, x = Math.cos(a) * 140, y = Math.sin(a) * 52 + 10, z = Math.sin(a); c.fillStyle = ['#e23a3a', '#ffd23a', '#3ad27a', '#4aa8ff', '#e07bff', '#ffffff'][i]; c.beginPath(); c.arc(x, y, 9 + z * 3, 0, TAU); c.fill(); c.fillStyle = 'rgba(255,255,255,0.55)'; c.beginPath(); c.arc(x - 3, y - 3, 2.6, 0, TAU); c.fill(); }
    c.restore();
    // text
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#ffd75a'; c.font = 'bold 30px sans-serif'; c.fillText('MERRY CHRISTMAS', W / 2, 52);
    let sz = 22; c.font = `bold ${sz}px sans-serif`; const label = String(title || 'Christmas Radio').slice(0, 60);
    while (c.measureText(label).width > 300 && sz > 12) { sz -= 1; c.font = `bold ${sz}px sans-serif`; }
    c.fillStyle = '#ffffff'; c.fillText(label, W / 2, H - 52);
    const raw = c.getImageData(0, 0, W, H).data; bufs.push(Buffer.from(raw.buffer, raw.byteOffset, raw.length));
  }
  return Buffer.concat(bufs);
}

/** audioBuf: mp3/m4a bytes -> mp4 (H.264 + AAC) Buffer, 480x480, <= 30 s */
async function buildVideoNote(audioBuf, title) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xmasradio_'));
  const aud = path.join(dir, 'a.bin'), raw = path.join(dir, 'f.raw'), out = path.join(dir, 'o.mp4');
  try {
    fs.writeFileSync(aud, audioBuf);
    fs.writeFileSync(raw, renderLoop(title));
    let dur = 0;
    try { dur = parseFloat((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', aud], 20000)).trim()) || 0; } catch (e) { dur = 0; }
    const start = dur > 75 ? 18 : 0, clip = Math.max(8, Math.min(30, (dur || 30) - start));
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-stream_loop', '-1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', raw,
      '-ss', String(start), '-i', aud, '-t', String(clip), '-af', `afade=t=in:st=0:d=1,afade=t=out:st=${Math.max(0, clip - 2)}:d=2`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '27', '-pix_fmt', 'yuv420p', '-profile:v', 'baseline', '-level', '3.0',
      '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-shortest', out]);
    return fs.readFileSync(out);
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* tmp */ } }
}

async function fetchSong() {
  const goService = require('../../../utils/goImageService');
  for (let attempt = 0; attempt < 3; attempt++) {
    let q; do { q = SONGS[Math.floor(Math.random() * SONGS.length)]; } while (recent.includes(q) && recent.length < SONGS.length - 1);
    try {
      const data = await goService.getAudioInfo(q);
      if (!data || data.error || !data.audioURL) continue;
      const r = await axios.get(data.audioURL, { responseType: 'arraybuffer', timeout: 60000, maxContentLength: 40 * 1024 * 1024 });
      const buf = Buffer.from(r.data);
      if (buf.length < 20000) continue;
      recent.push(q); if (recent.length > 12) recent.shift();
      return { buf, title: (data.metadata && data.metadata.title) || q };
    } catch (e) { /* try another song */ }
  }
  return null;
}

async function tick() {
  if (busy || process.env.XMAS_RADIO === '0' || !inWindow()) return;
  busy = true;
  try {
    const cs = require('./cardSystem');
    const sock = cs.getBoundSock && cs.getBoundSock();
    const groups = cs.getActiveGroupIds ? cs.getActiveGroupIds() : [];
    if (!sock || !groups.length) return;
    const song = await fetchSong();
    if (!song) { console.log('[xmasRadio] no song this hour'); return; }
    const mp4 = await buildVideoNote(song.buf, song.title);
    for (const gid of groups) {
      try {
        await sock.sendMessage(gid, { text: `🎄 *Christmas Radio* — ${song.title}` });
        await sock.sendMessage(gid, { video: mp4, ptv: true, mimetype: 'video/mp4' });
        console.log(`[xmasRadio] sent "${song.title}" -> ${gid} (${mp4.length}B)`);
      } catch (e) { console.error(`[xmasRadio] send failed for ${gid}:`, e && e.message); }
      await new Promise((r) => setTimeout(r, 1500));
    }
  } catch (e) { console.error('[xmasRadio] tick failed:', e && e.message); } finally { busy = false; }
}

function start() {
  if (timer || process.env.XMAS_RADIO === '0') return;
  const min = Math.max(5, Number(process.env.XMAS_RADIO_MIN) || 60);
  timer = setInterval(() => { tick().catch(() => {}); }, min * 60000);   // counts from server boot: first song one interval after start
  if (timer.unref) timer.unref();
  console.log(`[xmasRadio] armed: a Christmas song video note every ${min} min while the server is up`);
}

module.exports = { start, tick, buildVideoNote, renderLoop, SONGS };
