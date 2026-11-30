'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const system = require('../utils/system');

const MAX_BYTES = 60 * 1024 * 1024;
const TIMEOUT_MS = 120000;
const LIMIT = 2;
const COOLDOWN_MS = 3000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const FX_BASE = () => process.env.FXTWITTER_BASE || 'https://api.fxtwitter.com';
const VX_BASE = () => process.env.VXTWITTER_BASE || 'https://api.vxtwitter.com';
const TIKWM_BASE = () => process.env.TIKWM_BASE || 'https://www.tikwm.com';

const HOSTS = [
  ['tiktok', /(^|\.)tiktok\.com$/],
  ['x', /^(www\.|mobile\.)?(x|twitter)\.com$|^(fxtwitter|vxtwitter|fixupx|fixvx)\.com$|^t\.co$/],
  ['instagram', /(^|\.)instagram\.com$/],
  ['facebook', /(^|\.)(facebook|fb)\.com$|^fb\.watch$/],
  ['reddit', /(^|\.)reddit\.com$|^redd\.it$|^v\.redd\.it$/],
  ['threads', /(^|\.)threads\.(net|com)$/],
  ['pinterest', /(^|\.)pinterest\.[a-z.]+$|^pin\.it$/],
  ['youtube', /(^|\.)youtube\.com$|^youtu\.be$/],
  ['snapchat', /(^|\.)snapchat\.com$/],
  ['twitch', /^clips\.twitch\.tv$|(^|\.)twitch\.tv$/],
  ['vimeo', /(^|\.)vimeo\.com$/],
  ['streamable', /(^|\.)streamable\.com$/],
  ['bluesky', /^bsky\.app$/],
  ['dailymotion', /(^|\.)dailymotion\.com$|^dai\.ly$/],
];

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;
const clean = (u) => u.replace(/[)\].,!?;:]+$/, '');

function classify(url) {
  let u;
  try { u = new URL(url); } catch (e) { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  for (const [name, re] of HOSTS) if (re.test(host)) return { site: name, url: u.toString(), host, u };
  return null;
}

function findLink(text) {
  const all = String(text || '').match(URL_RE) || [];
  for (const raw of all) {
    const c = classify(clean(raw));
    if (c) return c;
  }
  return null;
}

function tweetRef(c) {
  const m = c.u.pathname.match(/^\/([^/]+)\/status(?:es)?\/(\d+)/) || c.u.pathname.match(/^\/i\/(?:web\/)?status\/(\d+)/);
  if (!m) return null;
  return m.length === 3 ? { user: m[1], id: m[2] } : { user: 'i', id: m[1] };
}

const sh = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
  let out = '';
  let err = '';
  const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error(`${path.basename(cmd)} timed out`)); }, opts.timeout || TIMEOUT_MS);
  p.stdout.on('data', (d) => { out += d; if (out.length > 1e6) out = out.slice(-1e6); });
  p.stderr.on('data', (d) => { err += d; if (err.length > 1e5) err = err.slice(-1e5); });
  p.on('error', (e) => { clearTimeout(t); reject(e); });
  p.on('close', (code) => { clearTimeout(t); code === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').pop() || `${path.basename(cmd)} exited ${code}`)); });
});

let ytBin;
async function ytdlp() {
  if (ytBin !== undefined) return ytBin;
  const cands = [process.env.YTDLP_PATH, 'yt-dlp', '/usr/local/bin/yt-dlp', `${os.homedir()}/.local/bin/yt-dlp`].filter(Boolean);
  for (const c of cands) {
    try { await sh(c, ['--version'], { timeout: 8000 }); ytBin = [c]; return ytBin; } catch (e) { /* next */ }
  }
  try { await sh('python3', ['-m', 'yt_dlp', '--version'], { timeout: 8000 }); ytBin = ['python3', '-m', 'yt_dlp']; return ytBin; } catch (e) { ytBin = null; return null; }
}

async function viaYtdlp(c, dir, audioOnly, extra = []) {
  const bin = await ytdlp();
  if (!bin) throw new Error('yt-dlp not installed');
  const out = path.join(dir, '%(id).60B.%(ext)s');
  const args = [
    ...bin.slice(1),
    '--no-playlist', '--no-warnings', '--no-progress', '--socket-timeout', '20', '--retries', '2',
    '--max-filesize', `${Math.round(MAX_BYTES * 4 / 1e6)}M`, '--match-filter', 'duration<=900 | !duration',
    '--user-agent', UA, '--no-simulate',
    '--print', 'before_dl:META\t%(uploader,channel,creator|)s\t%(title|)s',
    '--print', 'after_move:FILE\t%(filepath)s',
    '-o', out,
  ];
  if (audioOnly) args.push('-x', '--audio-format', 'mp3', '--audio-quality', '4');
  else args.push('-S', 'res:720,vcodec:h264,acodec:aac', '-f', 'bv*+ba/b', '--merge-output-format', 'mp4');
  args.push(...extra);
  if (process.env.YTDLP_COOKIES) args.push('--cookies', process.env.YTDLP_COOKIES);
  args.push('--', c.url);
  const stdout = await sh(bin[0], args, { cwd: dir });
  const lines = stdout.split('\n');
  const files = lines.filter((l) => l.startsWith('FILE\t')).map((l) => l.slice(5).trim()).filter((f) => f && fs.existsSync(f));
  const meta = (lines.find((l) => l.startsWith('META\t')) || '').split('\t');
  if (!files.length) throw new Error('nothing downloaded');
  return { files, author: meta[1] || '', title: meta[2] || '' };
}

async function getJson(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function saveUrl(url, dir, name, referer) {
  const headers = { 'user-agent': UA };
  if (referer) headers.referer = referer; // twimg 403s a tiktok referer; tikwm wants it
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`download HTTP ${r.status}`);
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX_BYTES * 4) throw new Error('file too large');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > MAX_BYTES * 4) throw new Error('file too large');
  const f = path.join(dir, name);
  fs.writeFileSync(f, buf);
  return f;
}

const extOf = (url, fallback) => (new URL(url).pathname.match(/\.(mp4|webm|mov|jpe?g|png|webp|gif)$/i) || [null, fallback])[1].toLowerCase();

async function viaTikwm(c, dir) {
  const j = await getJson(`${TIKWM_BASE()}/api/?url=${encodeURIComponent(c.url)}&hd=1`);
  if (!j || j.code !== 0 || !j.data) throw new Error((j && j.msg) || 'tikwm failed');
  const d = j.data;
  const files = [];
  if (Array.isArray(d.images) && d.images.length) {
    for (let i = 0; i < Math.min(d.images.length, 10); i++) files.push(await saveUrl(d.images[i], dir, `img${i}.${extOf(d.images[i], 'jpg')}`));
  } else {
    const src = d.hdplay || d.play;
    if (!src) throw new Error('no video url');
    files.push(await saveUrl(src.startsWith('http') ? src : TIKWM_BASE() + src, dir, 'tt.mp4'));
  }
  return { files, author: (d.author && (d.author.nickname || d.author.unique_id)) || '', title: d.title || '' };
}

async function viaFx(c, dir) {
  const ref = tweetRef(c);
  if (!ref) throw new Error('not a post link');
  const j = await getJson(`${FX_BASE()}/${ref.user}/status/${ref.id}`);
  const t = j && (j.tweet || j.status);
  if (!t) throw new Error('post not found');
  const media = t.media || {};
  let list = Array.isArray(media.all) ? media.all : [...(media.videos || []), ...(media.photos || [])];
  list = list.filter((x) => x && x.url);
  if (!list.length) throw new Error('no media in that post');
  const vids = list.filter((x) => x.type === 'video' || x.type === 'gif' || /\.mp4/i.test(x.url));
  const pick = vids.length ? vids.slice(0, 1) : list.slice(0, 10);
  const files = [];
  for (let i = 0; i < pick.length; i++) files.push(await saveUrl(pick[i].url, dir, `x${i}.${extOf(pick[i].url, vids.length ? 'mp4' : 'jpg')}`, 'https://x.com/'));
  const a = t.author || {};
  return { files, author: a.name || a.screen_name || '', title: t.text || '' };
}

async function viaSyndication(c, dir) {
  const ref = tweetRef(c);
  if (!ref) throw new Error('not a post link');
  const token = ((Number(ref.id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  const r = await fetch(`${process.env.SYND_BASE || 'https://cdn.syndication.twimg.com'}/tweet-result?id=${ref.id}&token=${token}`, { headers: { 'user-agent': 'Googlebot', accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`syndication HTTP ${r.status}`);
  const j = await r.json();
  const details = [...(j.mediaDetails || []), ...((j.quoted_tweet && j.quoted_tweet.mediaDetails) || [])];
  if (!details.length) throw new Error('no media in that post');
  const vid = details.find((d) => d.video_info && Array.isArray(d.video_info.variants));
  const files = [];
  if (vid) {
    const mp4 = vid.video_info.variants.filter((v) => v.content_type === 'video/mp4' && v.url).sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
    if (!mp4.length) throw new Error('no mp4 variant');
    files.push(await saveUrl(mp4[0].url, dir, 'x0.mp4'));
  } else {
    const pics = details.filter((d) => d.media_url_https).slice(0, 10);
    for (let i = 0; i < pics.length; i++) files.push(await saveUrl(pics[i].media_url_https, dir, `x${i}.${extOf(pics[i].media_url_https, 'jpg')}`));
  }
  return { files, author: (j.user && (j.user.name || j.user.screen_name)) || '', title: j.text || '' };
}

async function viaVx(c, dir) {
  const ref = tweetRef(c);
  if (!ref) throw new Error('not a post link');
  const j = await getJson(`${VX_BASE()}/${ref.user}/status/${ref.id}`);
  const list = (j.media_extended || []).filter((x) => x && x.url && (x.type === 'video' || x.type === 'gif' || x.type === 'image'));
  if (!list.length) throw new Error('no media in that post');
  const vids = list.filter((x) => x.type !== 'image');
  const pick = vids.length ? vids.slice(0, 1) : list.slice(0, 10);
  const files = [];
  for (let i = 0; i < pick.length; i++) files.push(await saveUrl(pick[i].url, dir, `x${i}.${extOf(pick[i].url, vids.length ? 'mp4' : 'jpg')}`));
  return { files, author: j.user_name || j.user_screen_name || '', title: j.text || '' };
}

const IMG_RE = /\.(jpe?g|png|webp)$/i;
const AUD_RE = /\.(mp3|m4a|opus|ogg|aac)$/i;

async function probe(file) {
  try {
    const o = await sh('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,pix_fmt,width,height', '-of', 'json', file], { timeout: 15000 });
    return JSON.parse(o).streams || [];
  } catch (e) { return null; }
}

async function normalizeVideo(file, dir) {
  const streams = await probe(file);
  const size = fs.statSync(file).size;
  if (streams) {
    const v = streams.find((s) => s.codec_type === 'video');
    const a = streams.find((s) => s.codec_type === 'audio');
    const okV = v && v.codec_name === 'h264' && v.pix_fmt === 'yuv420p' && v.width % 2 === 0 && v.height % 2 === 0;
    const okA = !a || a.codec_name === 'aac';
    if (okV && okA && size <= MAX_BYTES && /\.mp4$/i.test(file)) return file;
  }
  const out = path.join(dir, `n_${Date.now()}.mp4`);
  const crf = size > MAX_BYTES * 2 ? '30' : '25';
  await sh('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-vf', "scale='min(720,iw)':-2,format=yuv420p", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf, '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-fs', String(MAX_BYTES - 1024 * 1024), out], { timeout: TIMEOUT_MS });
  return out;
}

let active = 0;
const waiters = [];
const acquire = () => new Promise((res) => { const go = () => { active++; res(); }; active < LIMIT ? go() : waiters.push(go); });
const release = () => { active--; const n = waiters.shift(); if (n) n(); };

async function fetchMedia(c, audioOnly) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vdl_'));
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  await acquire();
  try {
    const errs = [];
    const tries = [];
    if (c.site === 'tiktok' && !audioOnly) tries.push(() => viaYtdlp(c, dir, false), () => viaTikwm(c, dir));
    else if (c.site === 'x') tries.push(() => viaYtdlp(c, dir, audioOnly), () => viaYtdlp(c, dir, audioOnly, ['--extractor-args', 'twitter:api=syndication']), () => viaSyndication(c, dir), () => viaFx(c, dir), () => viaVx(c, dir));
    else tries.push(() => viaYtdlp(c, dir, audioOnly));
    let res = null;
    for (const t of tries) {
      try { res = await t(); break; } catch (e) { errs.push(String(e.message || e).slice(0, 160)); }
    }
    if (!res) { const err = new Error(errs.filter(Boolean).pop() || 'could not fetch that link'); err.chain = errs; throw err; }
    const items = [];
    for (const f of res.files) {
      if (IMG_RE.test(f)) items.push({ type: 'image', buffer: fs.readFileSync(f) });
      else if (AUD_RE.test(f)) items.push({ type: 'audio', buffer: fs.readFileSync(f) });
      else {
        const n = await normalizeVideo(f, dir);
        const buf = fs.readFileSync(n);
        if (buf.length > MAX_BYTES) throw new Error('video is too big to send even after compressing');
        items.push({ type: 'video', buffer: buf });
      }
    }
    return { items, author: res.author, title: res.title };
  } finally {
    release();
    cleanup();
  }
}

const SITE_LABEL = { tiktok: 'TikTok', x: 'X', instagram: 'Instagram', facebook: 'Facebook', reddit: 'Reddit', threads: 'Threads', pinterest: 'Pinterest', youtube: 'YouTube', snapchat: 'Snapchat', twitch: 'Twitch', vimeo: 'Vimeo', streamable: 'Streamable', bluesky: 'Bluesky', dailymotion: 'Dailymotion' };

function captionOf(c, r) {
  const head = r.author ? `*${String(r.author).slice(0, 60)}*` : `*${SITE_LABEL[c.site]}*`;
  const body = String(r.title || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  return `${head}${body ? `\n${body}` : ''}\n\n🔗 ${c.url.length > 120 ? c.url.slice(0, 117) + '...' : c.url}`;
}

async function deliver(sock, chatId, m, c, r) {
  const cap = captionOf(c, r);
  const quoted = { quoted: m };
  const imgs = r.items.filter((i) => i.type === 'image');
  if (imgs.length) {
    for (let i = 0; i < imgs.length; i++) await sock.sendMessage(chatId, { image: imgs[i].buffer, caption: i === 0 ? cap : '' }, quoted);
    return;
  }
  const it = r.items[0];
  if (it.type === 'audio') await sock.sendMessage(chatId, { audio: it.buffer, mimetype: 'audio/mpeg', ptt: false }, quoted);
  else await sock.sendMessage(chatId, { video: it.buffer, caption: cap, mimetype: 'video/mp4' }, quoted);
}

const lastRun = new Map();
const react = (sock, chatId, m, emoji) => sock.sendMessage(chatId, { react: { text: emoji, key: m.key } }).catch(() => {});

async function run(ctx, c, audioOnly) {
  const { sock, chatId, m, mark } = ctx;
  const k = `${chatId}`;
  if (Date.now() - (lastRun.get(k) || 0) < COOLDOWN_MS) {
    await sock.sendMessage(chatId, { text: `${mark}⏳ One link at a time, give it a few seconds.` }, { quoted: m });
    return true;
  }
  lastRun.set(k, Date.now());
  await react(sock, chatId, m, '⏳');
  try {
    const r = await fetchMedia(c, audioOnly);
    await deliver(sock, chatId, m, c, r);
    await react(sock, chatId, m, '✅');
  } catch (e) {
    console.error('[videoDl]', c.site, c.url, '|', (e.chain || [e.message]).join(' || '));
    await react(sock, chatId, m, '❌');
    const why = /private|login|sign in|cookies|protected|age/i.test(e.message) ? 'That post looks private, age-gated or needs a login.'
      : /not installed/.test(e.message) ? 'The downloader is not set up on this bot yet.'
      : /too big|too large|filesize/i.test(e.message) ? 'That video is too big to send.'
      : /duration/i.test(e.message) ? 'That video is too long (15 min max).'
      : 'Could not fetch that link. It may be deleted, private, or the site blocked the bot.';
    await sock.sendMessage(chatId, { text: `${mark}❌ ${why}\n_${String(e.message).replace(/\s+/g, ' ').slice(0, 90)}_` }, { quoted: m });
  }
  return true;
}

const CMDS = new Set(['dl', 'download', 'vid', 'video', 'tt', 'tiktok', 'x', 'twt', 'twitter', 'ig', 'reel', 'fb', 'mp3']);
const kvChats = () => new Set(system.get('autodl_chats', []));

function quotedText(m) {
  const ci = m.message && (m.message.extendedTextMessage || {}).contextInfo;
  const q = ci && ci.quotedMessage;
  if (!q) return '';
  return q.conversation || (q.extendedTextMessage && q.extendedTextMessage.text) || (q.imageMessage && q.imageMessage.caption) || (q.videoMessage && q.videoMessage.caption) || '';
}

async function handle(ctx) {
  const { sock, chatId, m, lowerTxt, txt, prefix, mark, isGroupChat, canUseAdminCommands } = ctx;
  const body = String(txt || '').trim();
  const after = body.slice(prefix.length).trim();
  const parts = after.split(/\s+/);
  const cmd = (parts[0] || '').toLowerCase();
  if (cmd === 'autodl') {
    if (!isGroupChat) { await sock.sendMessage(chatId, { text: `${mark}Auto-download is a group setting.` }, { quoted: m }); return true; }
    const arg = (parts[1] || 'status').toLowerCase();
    const on = kvChats();
    if (arg === 'status') { await sock.sendMessage(chatId, { text: `${mark}🎬 Auto-download is *${on.has(chatId) ? 'ON' : 'OFF'}* here.\nAdmins: \`${prefix} autodl on|off\`` }, { quoted: m }); return true; }
    if (!canUseAdminCommands) { await sock.sendMessage(chatId, { text: `${mark}❌ Only group admins can change that.` }, { quoted: m }); return true; }
    if (arg === 'on') on.add(chatId); else if (arg === 'off') on.delete(chatId); else { await sock.sendMessage(chatId, { text: `${mark}Use \`${prefix} autodl on\` or \`off\`.` }, { quoted: m }); return true; }
    system.set('autodl_chats', [...on]);
    await sock.sendMessage(chatId, { text: `${mark}🎬 Auto-download ${arg === 'on' ? 'ON: any TikTok / X / Instagram / Reels / Facebook / Reddit link posted here gets sent as a video.' : 'OFF.'}` }, { quoted: m });
    return true;
  }
  if (!CMDS.has(cmd)) return false;
  const audioOnly = cmd === 'mp3' || /\b(mp3|audio)\b/i.test(parts.slice(1).join(' ').replace(URL_RE, ''));
  const c = findLink(parts.slice(1).join(' ')) || findLink(quotedText(m));
  if (!c) {
    await sock.sendMessage(chatId, { text: `${mark}🎬 *Video downloader*\nSend a link and I post the video: TikTok, X/Twitter, Instagram, Facebook, Reddit, YouTube, and more.\n\n\`${prefix} dl <link>\`\n\`${prefix} mp3 <link>\` audio only\nOr reply to a message with a link and send \`${prefix} dl\`.\nGroup admins: \`${prefix} autodl on\` sends links automatically.` }, { quoted: m });
    return true;
  }
  return run(ctx, c, audioOnly);
}

function wantsPlain(chatId, txt) {
  if (!txt || txt.length > 1500 || !kvChats().has(chatId)) return false;
  return !!findLink(txt);
}

async function handlePlain(ctx) {
  const c = findLink(ctx.txt);
  if (!c) return false;
  if (c.site === 'youtube' || c.site === 'twitch' || c.site === 'vimeo' || c.site === 'dailymotion') return false;
  if (c.site === 'x' && !tweetRef(c)) return false;
  return run(ctx, c, false);
}

module.exports = { handle, handlePlain, wantsPlain, findLink, classify, tweetRef, fetchMedia, _lastRun: lastRun };
