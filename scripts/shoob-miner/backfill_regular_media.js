#!/usr/bin/env node
/* backfill_regular_media.js v2 (2026-12-23)
 * Fills media/regular/ from api.shoob.gg for every regular card that has no
 * local mirror file yet. Two hunters run in PARALLEL (box1 + box2), split by
 * card-id hash so they never download the same card twice:
 *   SHARD=0 -> box1 (default), SHARD=1 -> box2
 * Cloudflare-wall strategy: while api.shoob.gg serves the challenge, restart
 * the WARP wireproxy (new egress IP), re-probe, up to MAX_ROTATIONS times;
 * if no clean window, sleep and retry later.
 * Storage: brotli-compressed on disk (<file>.br) to save space; the serving
 * layer (cardSystem.getCardMedia) decompresses transparently.
 *   media/regular/manifest.json = { updatedAt, totalFiles, totalBytes,
 *                                   files: { "<cardId>": {file,bytes,raw,url,status,br} } }
 * Files: media/regular/<tier>/<cardId>_<slug>.<ext>.br
 * Polite: concurrency 2, jittered pacing, per-URL retries with backoff.
 * Disk-safe: stops at MINER_DISK_FLOOR_MB free. Resumable + idempotent.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execSync } = require('child_process');
const axios = require('axios');

const BOT = '/home/ubuntu/whatsapp-bot';
const MEDIA = path.join(BOT, 'scripts/shoob-miner/media');
const REG = path.join(MEDIA, 'regular');
const MANIFEST = path.join(REG, 'manifest.json');
const STATUS = path.join(REG, 'backfill_status.json');
const DB = path.join(BOT, 'core/data/cards_data.json');

const PROXY = process.env.SHOOB_SOCKS_PROXY || 'socks5h://127.0.0.1:1080';
const SHARD = Number(process.env.SHARD || 0);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const CONC = 2;
const GAP_BASE = 700, GAP_JITTER = 600;        // ms between download starts (polite pacing)
const WALL_SLEEP = 30 * 60 * 1000;             // sleep after all rotations failed
const FLOOR_SLEEP = 60 * 60 * 1000;            // sleep when the disk floor is hit
const IDLE_SLEEP = 6 * 60 * 60 * 1000;         // nothing missing
const DISK_FLOOR_MB = Number(process.env.MINER_DISK_FLOOR_MB || 5120);
const MAX_CONSEC_FAILS = 12;                   // consecutive wall-ish failures -> rotation phase
const MAX_ROTATIONS = 10;                      // warp restarts per clean-window hunt
const ROTATE_GAP = 15000, ROTATE_JITTER = 10000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function shardOf(id) {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 2;
}

let agents = null;
function socksAgents() {
  if (agents !== null) return agents;
  try {
    const { SocksProxyAgent } = require('socks-proxy-agent');
    agents = { httpAgent: new SocksProxyAgent(PROXY), httpsAgent: new SocksProxyAgent(PROXY) };
    console.log('[backfill] shoob fetches routed via', PROXY);
  } catch (e) {
    console.error('[backfill] socks-proxy-agent unavailable, direct only:', e.message);
    agents = {};
  }
  return agents;
}
function baseOpts(extra) {
  return {
    responseType: 'arraybuffer',
    timeout: 20000,
    maxContentLength: 30 * 1024 * 1024,
    headers: { 'User-Agent': UA, 'Accept': 'image/avif,image/webp,image/png,image/*,*/*;q=0.8', 'Referer': 'https://shoob.gg/' },
    ...extra,
  };
}
async function fetchBuf(url) {
  try {
    const a = socksAgents();
    return await axios.get(url, baseOpts(a.httpAgent ? a : {}));
  } catch (e) {
    if (e.response && e.response.status) throw e;   // got a real HTTP answer - keep it
    return await axios.get(url, baseOpts({}));      // proxy itself unreachable -> direct
  }
}
function sniffExt(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'jpg';
  if (buf.length > 12 && buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (buf.length > 3 && buf.slice(0, 3).toString('latin1') === 'GIF') return 'gif';
  return null;
}
function slug(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'card';
}
function loadJson(p, fb) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return fb; } }
function freeDiskMB() {
  const out = execSync('df -Pm /').toString().trim().split('\n').pop();
  return Number(out.trim().split(/\s+/)[3]);
}
function rotateWarp() {
  // new WARP egress = new chance at a CF-clean window; failures must never kill the worker
  try { execSync('pm2 restart warp-proxy >/dev/null 2>&1', { timeout: 30000 }); } catch (e) {}
}

let man = loadJson(MANIFEST, { updatedAt: null, totalFiles: 0, totalBytes: 0, files: {} });
if (!man.files) man.files = {};
function saveManifest() {
  // merge disk first: another writer (recompressor, box2-pull merge) may have
  // renamed or added files since our boot; disk wins where our copy is stale
  try {
    const disk = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    if (disk && disk.files) {
      for (const [id, e] of Object.entries(disk.files)) {
        const cur = man.files[id];
        if (!cur) { man.files[id] = e; continue; }
        if (cur.file !== e.file && !fs.existsSync(cur.file)) man.files[id] = e;
      }
    }
  } catch (e) {}
  man.updatedAt = new Date().toISOString();
  const entries = Object.values(man.files);
  man.totalFiles = entries.length;
  man.totalBytes = entries.reduce((a, e) => a + (e.bytes || 0), 0);
  const tmp = MANIFEST + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(man));
  fs.renameSync(tmp, MANIFEST);
}
let status = loadJson(STATUS, { ok: 0, fail: 0 });
function setStatus(patch) {
  status = { ...status, shard: SHARD, ...patch, updatedAt: new Date().toISOString() };
  try { fs.writeFileSync(STATUS, JSON.stringify(status, null, 1)); } catch (e) {}
}

function buildQueue() {
  const db = JSON.parse(fs.readFileSync(DB, 'utf8'));
  const raw = db.cards || db;
  const list = Array.isArray(raw) ? raw : Object.values(raw);
  const prio = { S: 0, 6: 1, 5: 2, 4: 3, 3: 4, 2: 5, 1: 6 };
  const q = [];
  for (const c of list) {
    const id = String(c.id || '');
    if (!/^\d+-/.test(id)) continue;                        // regular cards only (miner owns events)
    if (shardOf(id) !== SHARD) continue;                    // parallel-hunter shard split
    if (man.files[id] && fs.existsSync(man.files[id].file)) continue;
    if (!c.imageUrl) continue;
    q.push({ id, url: c.imageUrl, tier: String(c.tier || '9'), name: c.name || '' });
  }
  q.sort((a, b) => ((prio[a.tier] ?? 9) - (prio[b.tier] ?? 9)) || a.id.localeCompare(b.id));
  return q;
}

async function storeImage(job, buf, ext) {
  const dir = path.join(REG, job.tier);
  fs.mkdirSync(dir, { recursive: true });
  const stem = `${job.id}_${slug(job.name)}`;
  // PNG card art: WebP q82 re-encode saves 60-90% and WhatsApp renders it
  // natively — store that as the mirror (decode-verified before commit).
  if (ext === 'png') {
    try {
      const sharp = require('sharp');
      const wbuf = await sharp(buf).webp({ quality: 82, effort: 4 }).toBuffer();
      const wmeta = await sharp(wbuf).metadata();
      if (wmeta.format === 'webp' && wbuf.length < buf.length * 0.9) {
        const file = path.join(dir, stem + '.webp');
        fs.writeFileSync(file, wbuf);
        man.files[job.id] = { file, bytes: wbuf.length, raw: buf.length, url: job.url, status: 'ok', fmt: 'webp' };
        return;
      }
    } catch (e) { /* sharp hiccup -> fall through to lossless paths */ }
  }
  // lossless: brotli only when it actually saves
  try {
    const br = zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } });
    if (br.length < buf.length * 0.95) {
      const file = path.join(dir, stem + '.' + ext + '.br');
      fs.writeFileSync(file, br);
      man.files[job.id] = { file, bytes: br.length, raw: buf.length, url: job.url, status: 'ok', br: true };
      return;
    }
  } catch (e) { /* fall through to plain */ }
  const file = path.join(dir, stem + '.' + ext);
  fs.writeFileSync(file, buf);
  man.files[job.id] = { file, bytes: buf.length, raw: buf.length, url: job.url, status: 'ok' };
}

async function downloadOne(job) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetchBuf(job.url);
      const buf = Buffer.from(res.data);
      const ext = sniffExt(buf);
      if (!ext || buf.length < 1000) {
        throw Object.assign(new Error('non-image response (challenge page?)'), { wall: true });
      }
      await storeImage(job, buf, ext);
      return true;
    } catch (e) {
      const st = e.response && e.response.status;
      if (st === 403 || st === 503 || e.wall) {
        throw Object.assign(new Error(`HTTP ${st || 'challenge'} from shoob`), { wall: true });
      }
      if (attempt >= 3) throw e;
      await sleep(2000 * Math.pow(4, attempt - 1));
    }
  }
  return false;
}

let consecutiveFails = 0;
async function main() {
  console.log('[backfill] worker start, pid', process.pid, 'shard', SHARD, 'floor', DISK_FLOOR_MB, 'MB');
  for (;;) {
    let q;
    try { q = buildQueue(); } catch (e) { setStatus({ phase: 'dberror', lastError: e.message }); await sleep(10 * 60000); continue; }
    if (!q.length) {
      setStatus({ phase: 'idle', queue: 0, nextProbeAt: new Date(Date.now() + IDLE_SLEEP).toISOString() });
      await sleep(IDLE_SLEEP);
      continue;
    }
    setStatus({ phase: 'probing', queue: q.length });

    // ── clean-window hunt: probe, rotate warp, repeat ──
    let cleanWindow = false, netAbort = false;
    for (let rot = 0; rot <= MAX_ROTATIONS; rot++) {
      if (rot > 0) {
        setStatus({ phase: 'rotating', rotation: rot, queue: q.length });
        console.log('[backfill] wall - rotating warp', rot, '/', MAX_ROTATIONS, '- queue', q.length);
        rotateWarp();
        await sleep(ROTATE_GAP + Math.random() * ROTATE_JITTER);
      }
      try {
        await downloadOne(q[0]);
        cleanWindow = true;
        break;
      } catch (e) {
        if (e.wall) continue;
        setStatus({ phase: 'probe-net-error', lastError: e.message });
        console.log('[backfill] probe network error:', e.message);
        netAbort = true;
        break;
      }
    }
    if (netAbort) { await sleep(5 * 60000); continue; }
    if (!cleanWindow) {
      setStatus({ phase: 'walled', queue: q.length, nextProbeAt: new Date(Date.now() + WALL_SLEEP).toISOString() });
      console.log('[backfill] no clean window after', MAX_ROTATIONS, 'rotations | sleeping', WALL_SLEEP / 60000, 'min');
      await sleep(WALL_SLEEP);
      continue;
    }
    saveManifest();
    consecutiveFails = 0;
    let idx = 1, ok = (status.ok || 0) + 1, fail = 0, diskFloorHit = false; // ok is cumulative across batches
    let nextStart = Date.now();
    setStatus({ phase: 'downloading', queue: q.length });
    const worker = async () => {
      while (idx < q.length && consecutiveFails < MAX_CONSEC_FAILS && !diskFloorHit) {
        const i = idx++;
        const wait = nextStart - Date.now();
        if (wait > 0) await sleep(wait);
        nextStart = Date.now() + GAP_BASE + Math.random() * GAP_JITTER;
        if (freeDiskMB() < DISK_FLOOR_MB) { diskFloorHit = true; return; }
        const job = q[i];
        try {
          await downloadOne(job);
          ok++; consecutiveFails = 0;
          if (ok % 25 === 0) { saveManifest(); setStatus({ ok, queue: q.length - i, tier: job.tier }); }
        } catch (e) {
          if (e.wall) { consecutiveFails++; console.log('[backfill] wall mid-run at', job.id, '-', e.message); }
          else { fail++; console.log('[backfill] fail', job.id, '-', e.message); }
        }
      }
    };
    await Promise.all([worker(), worker()]);
    saveManifest();
    setStatus({ ok, fail, phase: consecutiveFails >= MAX_CONSEC_FAILS ? 'walled' : diskFloorHit ? 'diskfloor' : 'batch-done', queue: q.length - idx });
    if (diskFloorHit) {
      console.log('[backfill] disk floor reached - sleeping', FLOOR_SLEEP / 60000, 'min');
      await sleep(FLOOR_SLEEP);
    }
    // walled batch-end: loop continues straight into the rotation hunt
  }
}
main().catch((e) => { console.error('[backfill] fatal:', e); process.exit(1); });
