'use strict';
// 🎉 CELEBRATION CLIP for event-card wins (owner 2026-12-06: the cross-GC announcement must be a celebration, not the same spinning
// wheel again). 3 s of: a deep red-to-green burst, rotating gold light rays, the won card popping in with a glow, a gold banner sliding
// down, fireworks, confetti and snow. Pure node-canvas + the repo's GIF encoder + gifToMp4Even - no new dependencies, ~0.6 s to render.
const { createCanvas, loadImage } = require('canvas');
const axios = require('axios');

// SHOOB CF FIX (2026-12-18, Task 61): route shoob card art through the WARP SOCKS proxy
// (same pattern as cardSystem.shoobAxiosGet) - direct datacenter fetches hit the Cloudflare
// challenge and celebration clips rendered without the won card. Graceful direct fallback.
let _winShoobAgents = null;
function shoobAgents(url) {
  if (!/shoob\.gg/i.test(String(url))) return {};
  const proxy = process.env.SHOOB_SOCKS_PROXY;
  if (!proxy) return {};
  if (!_winShoobAgents) {
    try {
      const { SocksProxyAgent } = require('socks-proxy-agent');
      _winShoobAgents = {
        httpAgent: new SocksProxyAgent(proxy),
        httpsAgent: new SocksProxyAgent(proxy),
      };
      console.log(`[winCelebration] shoob art fetches routed via ${proxy} (Cloudflare challenge bypass)`);
    } catch (e) {
      console.error('[winCelebration] SHOOB_SOCKS_PROXY set but socks-proxy-agent failed to load - fetching direct:', e.message);
      _winShoobAgents = {};
    }
  }
  return _winShoobAgents;
}
const { encodeGif } = require('../../../utils/gif89a');
const { gifToMp4Even } = require('../../../utils/mediaConvert');

const W = 480, H = 480, N = 36, TAU = Math.PI * 2;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
function quantize(buf, w, h) {                         // fixed 6x7x6 cube + ordered dither -> palette-true GIF (fast, no banding mush)
  const out = Buffer.allocUnsafe(buf.length), L = [6, 7, 6];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, t = (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5;
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(Math.max(0, Math.min(L[c] - 1, Math.round(buf[i + c] / 255 * (L[c] - 1) + t * 0.9))) * 255 / (L[c] - 1));
    out[i + 3] = 255;
  }
  return out;
}
const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const ease = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const back = (t) => { t = Math.min(1, Math.max(0, t)); const c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

function fitText(ctx, text, maxW, size, weight = 'bold') {
  let s = size; ctx.font = `${weight} ${s}px sans-serif`;
  while (ctx.measureText(text).width > maxW && s > 12) { s -= 2; ctx.font = `${weight} ${s}px sans-serif`; }
  return s;
}

async function loadCardImage(card) {
  try {
    if (!card || !card.imageUrl) return null;
    const r = await require('./cardSystem').getCardMedia(card, { responseType: 'arraybuffer', timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' }, ...shoobAgents(card.imageUrl) }); // 2026-12-23 mirror-first: disk before network
    return await loadImage(Buffer.from(r.data));
  } catch (e) { return null; }
}

function star(ctx, x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = rot + (i * Math.PI) / 5 - Math.PI / 2, rr = i % 2 ? r * 0.45 : r; ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  ctx.closePath();
}

/** card: { cardName, animeName, tier, imageUrl } -> mp4 Buffer */
async function renderWinClip({ card, winnerName, legendary = false, seed = 7 }) {
  const img = await loadCardImage(card);
  const tier6 = String(card && card.tier) === '6';
  const accent = tier6 ? [255, 214, 90] : [255, 120, 90];
  const r = rng(seed + (card && card.cardName ? card.cardName.length : 0));
  const confetti = Array.from({ length: 110 }, () => ({ x: r() * W, y: -r() * 260, vy: 3 + r() * 5, vx: (r() - 0.5) * 3, rot: r() * TAU, vr: (r() - 0.5) * 0.5, w: 5 + r() * 7, h: 3 + r() * 5, c: [[235, 60, 60], [60, 200, 110], [255, 215, 80], [255, 255, 255], [90, 170, 255]][Math.floor(r() * 5)] }));
  const snow = Array.from({ length: 40 }, () => ({ x: r() * W, y: r() * H, s: 1 + r() * 2.4, v: 1 + r() * 2.2, ph: r() * TAU }));
  const bursts = [[110, 150, 10], [370, 135, 17], [240, 95, 24], [90, 300, 29], [395, 310, 32]].map(([x, y, f]) => ({ x, y, f, hue: Math.floor(r() * 360) }));
  const frames = [];
  for (let f = 0; f < N; f++) {
    const T = f / (N - 1);
    const cv = createCanvas(W, H), ctx = cv.getContext('2d');
    const bg = ctx.createRadialGradient(W / 2, H * 0.48, 10, W / 2, H * 0.48, W * 0.75);
    bg.addColorStop(0, '#9b1c2c'); bg.addColorStop(0.55, '#3a0f2a'); bg.addColorStop(1, '#0a2a1c');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // rotating gold rays
    ctx.save(); ctx.translate(W / 2, H * 0.47); ctx.rotate(T * 0.9);
    for (let i = 0; i < 14; i++) { const a = (i / 14) * TAU; ctx.fillStyle = i % 2 ? 'rgba(255,214,120,0.10)' : 'rgba(255,214,120,0.04)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, W, a, a + TAU / 28); ctx.closePath(); ctx.fill(); }
    ctx.restore();
    // snow
    for (const s of snow) { const y = (s.y + f * s.v * 4) % H, x = s.x + Math.sin(f * 0.3 + s.ph) * 6; ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.arc(x, y, s.s, 0, TAU); ctx.fill(); }
    // fireworks
    ctx.globalCompositeOperation = 'lighter';
    for (const b of bursts) {
      const k = (f - b.f) / 9; if (k < 0 || k > 1) continue;
      for (let i = 0; i < 18; i++) { const a = (i / 18) * TAU, d = 10 + ease(k) * 62; ctx.fillStyle = `hsla(${(b.hue + i * 9) % 360},95%,62%,${(1 - k).toFixed(2)})`; ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * d, b.y + Math.sin(a) * d + k * 14, 3.2 * (1 - k * 0.5), 0, TAU); ctx.fill(); }
    }
    ctx.globalCompositeOperation = 'source-over';
    // card pop-in
    const ck = back((f - 3) / 9), ch = 285, cw = img ? (img.width / img.height) * ch : ch * 0.7;
    const sway = Math.sin(f * 0.35) * 0.025;
    ctx.save(); ctx.translate(W / 2, H * 0.52); ctx.rotate(sway); ctx.scale(Math.max(0.01, ck), Math.max(0.01, ck));
    const glow = ctx.createRadialGradient(0, 0, 20, 0, 0, ch * 0.78); glow.addColorStop(0, `rgba(${accent[0]},${accent[1]},${accent[2]},${0.55 + 0.15 * Math.sin(f * 0.6)})`); glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow; ctx.fillRect(-ch, -ch, ch * 2, ch * 2);
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 18;
    if (img) ctx.drawImage(img, -cw / 2, -ch / 2, cw, ch); else { ctx.fillStyle = '#222'; ctx.fillRect(-cw / 2, -ch / 2, cw, ch); }
    ctx.shadowBlur = 0; ctx.lineWidth = 4; ctx.strokeStyle = `rgb(${accent[0]},${accent[1]},${accent[2]})`; ctx.strokeRect(-cw / 2, -ch / 2, cw, ch);
    ctx.restore();
    // banner
    const bk = ease((f - 1) / 8), by = -70 + bk * 92;
    const bgr = ctx.createLinearGradient(0, by, 0, by + 54); bgr.addColorStop(0, '#ffd75a'); bgr.addColorStop(1, '#c98a14');
    ctx.fillStyle = bgr; ctx.fillRect(0, by, W, 54); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, by + 54, W, 3);
    ctx.fillStyle = '#4a0d12'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    fitText(ctx, legendary ? 'LEGENDARY UNLOCKED' : (tier6 ? 'JACKPOT  -  TIER 6' : 'EVENT CARD WON'), W - 90, 30);
    ctx.fillText(legendary ? 'LEGENDARY UNLOCKED' : (tier6 ? 'JACKPOT  -  TIER 6' : 'EVENT CARD WON'), W / 2, by + 28);
    for (const sx of [34, W - 34]) { ctx.fillStyle = '#7a1620'; star(ctx, sx, by + 28, 15 + 2 * Math.sin(f * 0.7), f * 0.15); ctx.fill(); }
    // winner + card name
    const tk = ease((f - 12) / 8);
    ctx.globalAlpha = tk; ctx.fillStyle = '#fff';
    fitText(ctx, String(winnerName || 'Someone'), W - 60, 30); ctx.fillText(String(winnerName || 'Someone'), W / 2, H - 62 + (1 - tk) * 14);
    ctx.fillStyle = `rgb(${accent[0]},${accent[1]},${accent[2]})`;
    const cn = `won ${card && card.cardName ? card.cardName : 'an event card'}`;
    fitText(ctx, cn, W - 60, 24, 'normal'); ctx.fillText(cn, W / 2, H - 28 + (1 - tk) * 14);
    ctx.globalAlpha = 1;
    // confetti
    for (const c of confetti) { const y = c.y + f * c.vy * 2.2; if (y < -10 || y > H + 10) continue; ctx.save(); ctx.translate(c.x + c.vx * f * 2 + Math.sin(f * 0.4 + c.rot) * 8, y); ctx.rotate(c.rot + c.vr * f); ctx.fillStyle = `rgb(${c.c[0]},${c.c[1]},${c.c[2]})`; ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h); ctx.restore(); }
    const raw = ctx.getImageData(0, 0, W, H).data;
    frames.push(quantize(Buffer.from(raw.buffer, raw.byteOffset, raw.length), W, H));
  }
  const gif = encodeGif({ width: W, height: H, frames, delayMs: 85, loop: 0 });
  return await gifToMp4Even(gif);
}

module.exports = { renderWinClip };
