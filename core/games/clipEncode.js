'use strict';
// Shared raw-frame -> H.264 mp4 encoder for the game clips (Mahjong, Scrabble).
// Why this exists: the old per-game encoders produced every frame in one tight
// synchronous loop, which froze the whole bot (Joker AI replies included) for the
// length of the render, and two clips at once stacked. This one:
//   - runs ONE encode at a time (queue), others wait their turn
//   - yields to the event loop after every frame so chat/AI keep flowing
//   - runs ffmpeg single-threaded at low priority (small boxes)
//   - hard-kills a wedged encode (never hangs forever) and always cleans its temp file
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

const TIMEOUT_MS = Number(process.env.GAME_CLIP_TIMEOUT_MS || 45000);
let chain = Promise.resolve();

function run(frames, { W, H, FPS, crf = 22, prefix = 'clip', crop, preset = 'veryfast', timeoutMs = TIMEOUT_MS }) {
  return new Promise((resolve, reject) => {
    const out = path.join(os.tmpdir(), `${prefix}_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 1e6)}.mp4`);
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgra', '-video_size', `${W}x${H}`, '-framerate', String(FPS), '-i', 'pipe:0',
      ...(crop ? ['-vf', `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`] : []),
      '-c:v', 'libx264', '-profile:v', 'baseline', '-level', '3.1', '-pix_fmt', 'yuv420p', '-preset', preset, '-crf', String(crf), '-threads', '1', '-movflags', '+faststart', '-an', out];
    const bin = process.env.FFMPEG_PATH || 'ffmpeg';
    const hasNice = ['/usr/bin/nice', '/bin/nice'].some((x) => fs.existsSync(x));
    const p = hasNice ? spawn('nice', ['-n', '12', bin, ...args], { stdio: ['pipe', 'ignore', 'pipe'] }) : spawn(bin, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let settled = false; let err = '';
    const cleanup = () => { try { fs.unlinkSync(out); } catch (e) { /* ignore */ } };
    const done = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); fn(v); };
    const wire = (proc) => {
      proc.stderr.on('data', (d) => { err = (err + d).slice(-1500); });
      proc.stdin.on('error', () => { /* ffmpeg died; exit handler reports it */ });
      proc.on('exit', (code) => {
        if (code !== 0) { cleanup(); return done(reject, new Error('ffmpeg ' + code + ' ' + err.slice(-200))); }
        try { const b = fs.readFileSync(out); cleanup(); done(resolve, b); } catch (e) { cleanup(); done(reject, e); }
      });
    };
    const kill = () => { try { p.kill('SIGKILL'); } catch (e) { /* ignore */ } };
    const timer = setTimeout(() => { kill(); cleanup(); done(reject, new Error('clip encode timeout')); }, timeoutMs);
    const start = () => {
      wire(p);
      (async () => {
        for (const f of frames()) {
          if (settled) return;
          if (!p.stdin.write(f)) await new Promise((r) => p.stdin.once('drain', r));
          await new Promise((r) => setImmediate(r)); // let chat/AI run between frames
        }
        p.stdin.end();
      })().catch((e) => { kill(); cleanup(); done(reject, e); });
    };
    p.once('error', (e) => { cleanup(); done(reject, e); });
    start();
  });
}

/** queue so only one clip is encoded at a time */
function encode(frames, opts) {
  const job = chain.then(() => run(frames, opts));
  chain = job.catch(() => {});
  return job;
}
module.exports = { encode };
