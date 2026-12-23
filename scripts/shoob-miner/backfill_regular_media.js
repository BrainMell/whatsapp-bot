#!/usr/bin/env node
/* backfill_regular_media.js (2026-12-23)
 * Fills media/regular/ from api.shoob.gg for every regular card that has no
 * local mirror file yet. Cloudflare-wall aware: while api.shoob.gg serves the
 * challenge, sleeps and re-probes later (WARP exit IPs rotate, so a clean
 * window gets used automatically).
 * Polite: concurrency 2, jittered pacing, per-URL retries with backoff.
 * Disk-safe: stops at MINER_DISK_FLOOR_MB (default 5120MB) free.
 * Resumable + idempotent; manifest contract matches the miner exactly:
 *   media/regular/manifest.json = { updatedAt, totalFiles, totalBytes,
 *                                   files: { "<cardId>": {file,bytes,url,status} } }
 * Files: media/regular/<tier>/<cardId>_<slug>.<ext>
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const axios = require('axios');

const BOT = '/home/ubuntu/whatsapp-bot';
const MEDIA = path.join(BOT, 'scripts/shoob-miner/media');
const REG = path.join(MEDIA, 'regular');
const MANIFEST = path.join(REG, 'manifest.json');
const STATUS = path.join(REG, 'backfill_status.json');
const DB = path.join(BOT, 'core/data/cards_data.json');

const PROXY = process.env.SHOOB_SOCKS_PROXY || 'socks5h://127.0.0.1:1080';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const CONC = 2;
const GAP_BASE = 700, GAP_JITTER = 600;        // ms between download starts (polite pacing)
const WALL_SLEEP = 30 * 60 * 1000;             // re-probe interval while the CF wall is up
const FLOOR_SLEEP = 60 * 60 * 1000;            // sleep when the disk floor is hit
const IDLE_SLEEP = 6 * 60 * 60 * 1000;         // nothing missing
const DISK_FLOOR_MB = Number(process.env.MINER_DISK_FLOOR_MB || 5120);
const MAX_CONSEC_FAILS = 12;                   // consecutive wall-ish failures -> back to probe mode

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

let man = loadJson(MANIFEST, { updatedAt: null, totalFiles: 0, totalBytes: 0, files: {} });
if (!man.files) man.files = {};
let manDirty = false;
function saveManifest() {
  man.updatedAt = new Date().toISOString();
  const entries = Object.values(man.files);
  man.totalFiles = entries.length;
  man.totalBytes = entries.reduce((a, e) => a + (e.bytes || 0), 0);
  const tmp = MANIFEST + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(man));
  fs.renameSync(tmp, MANIFEST);
  manDirty = false;
}
let status = loadJson(STATUS, { ok: 0, fail: 0 });
function setStatus(patch) {
  status = { ...status, ...patch, updatedAt: new Date().toISOString() };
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
    if (man.files[id] && fs.existsSync(man.files[id].file)) continue;
    if (!c.imageUrl) continue;
    q.push({ id, url: c.imageUrl, tier: String(c.tier || '9'), name: c.name || '' });
  }
  q.sort((a, b) => ((prio[a.tier] ?? 9) - (prio[b.tier] ?? 9)) || a.id.localeCompare(b.id));
  return q;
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
      const dir = path.join(REG, job.tier);
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${job.id}_${slug(job.name)}.${ext}`);
      fs.writeFileSync(file, buf);
      man.files[job.id] = { file, bytes: buf.length, url: job.url, status: 'ok' };
      manDirty = true;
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
  console.log('[backfill] worker start, pid', process.pid, 'floor', DISK_FLOOR_MB, 'MB');
  for (;;) {
    let q;
    try { q = buildQueue(); } catch (e) { setStatus({ phase: 'dberror', lastError: e.message }); await sleep(10 * 60000); continue; }
    if (!q.length) {
      setStatus({ phase: 'idle', queue: 0, nextProbeAt: new Date(Date.now() + IDLE_SLEEP).toISOString() });
      await sleep(IDLE_SLEEP);
      continue;
    }
    setStatus({ phase: 'probing', queue: q.length });
    try {
      await downloadOne(q[0]);
      saveManifest();
    } catch (e) {
      if (e.wall) {
        setStatus({ phase: 'walled', queue: q.length, lastError: e.message, nextProbeAt: new Date(Date.now() + WALL_SLEEP).toISOString() });
        console.log('[backfill] CF wall still up -', e.message, '| sleeping', WALL_SLEEP / 60000, 'min');
        await sleep(WALL_SLEEP);
        continue;
      }
      setStatus({ phase: 'probe-net-error', lastError: e.message });
      console.log('[backfill] probe network error:', e.message);
      await sleep(5 * 60000);
      continue;
    }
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
    if (consecutiveFails >= MAX_CONSEC_FAILS) {
      setStatus({ nextProbeAt: new Date(Date.now() + WALL_SLEEP).toISOString() });
      await sleep(WALL_SLEEP);
    } else if (diskFloorHit) {
      console.log('[backfill] disk floor reached - sleeping', FLOOR_SLEEP / 60000, 'min');
      await sleep(FLOOR_SLEEP);
    } else {
      await sleep(IDLE_SLEEP);
    }
  }
}
main().catch((e) => { console.error('[backfill] fatal:', e); process.exit(1); });
