// ============================================
// SHARP CHILD WORKER (2026-09-28) - crash isolation for native sharp/libvips
// ============================================
// WHY THIS EXISTS: sharp (libvips/librsvg) can SIGSEGV the whole Node process
// on certain inputs - malformed webp/png, SVGs that slip past magic-byte
// checks (BOM/comment-prefixed), exotic formats. On the box this killed the
// bot mid-quiz-prep (pm2 log: SIGSEGV at 19:19/19:33/19:37 on 2026-09-27,
// each right after a media job) - "quiz says starting then nothing".
//
// All untrusted-image sharp work now runs HERE instead of in the bot
// process. Worst case: THIS child dies, the parent's job fails gracefully
// (quiz skips the image, antinude fails open), and the parent respawns a
// fresh worker. Never a dead bot.
//
// Protocol (serialization:'advanced', Buffers survive IPC):
//   parent -> { id, op, buf, opts?, timeoutMs? }
//   child  -> { id, ok:true, result, ms } | { id, ok:false, error, ms }
//
// Ops:
//   gate             - imageGate pixel checks (format/dims/alpha/luminance)
//   asticker-frames  - animated sticker -> up to 5 PNG page buffers
//   xmas-frame       - OWNER 2026-12-05 (Mellow): Christmas frame + Santa hat
//                      overlay on static card art (christmas theme). Parent
//                      fails open to the original buffer on any error.
//   card-static-prepare - ROUND 2 (2026-12-05): supersedes xmas-frame. ALWAYS
//                      flattens alpha PNGs to opaque JPEG (WhatsApp Dec-2025
//                      client update renders transparent PNGs on dark
//                      surfaces = "cards look weird"); with opts.xmas it
//                      adds the frame + internet Santa-hat asset on top.
// ============================================
'use strict';

const fs = require('fs');
const path = require('path');

// Christmas hat asset (OWNER 2026-12-05: internet asset, hat ON TOP of the
// frame). Downloaded from pngimg.com (RGBA, 500x408). Lives in the repo so
// both boxes get it via git pull: assets/xmas/santa_hat.png
const HAT_ASSET_PATH = path.join(__dirname, '..', '..', 'assets', 'xmas', 'santa_hat.png');

let sharp = null;
try {
  sharp = require('sharp');
  try { sharp.concurrency(1); } catch { /* older sharp */ }
} catch (e) {
  try { process.send({ id: -1, ok: false, error: 'sharp-load-failed:' + String(e.message).slice(0, 80) }); } catch { /* dying anyway */ }
  process.exit(4);
}

const LIMITS = { limitInputPixels: 268402687 }; // 16384x16384 - well beyond any WA media
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);

// Robust SVG sniff - the OLD check (`head === '<svg'`) let BOM-prefixed and
// comment-prefixed SVGs through into librsvg (GLib GObject crash vector).
function looksLikeSvg(buf) {
  const head = buf.subarray(0, 1024).toString('latin1').replace(/^\uFEFF/, '').trimStart();
  if (/<svg[\s>]/i.test(head)) return true;
  if (/<!DOCTYPE\s+svg/i.test(head)) return true;
  return false;
}

async function opGate(buf, opts = {}) {
  const minW = opts.minW || 200;
  const minH = opts.minH || 200;
  if (!Buffer.isBuffer(buf)) return { ok: false, reason: 'no-buffer' };
  if (buf.length < 1200) return { ok: false, reason: 'too-small(<1.2KB)' };
  const head = buf.subarray(0, 12);
  if (head.subarray(0, 3).toString() === 'GIF') return { ok: false, reason: 'gif-unsupported' };
  if (looksLikeSvg(buf)) return { ok: false, reason: 'svg-unsupported' };

  let meta, flat;
  try {
    meta = await sharp(buf, { failOn: 'error', ...LIMITS }).metadata();
    if (!meta.width || !meta.height) return { ok: false, reason: 'no-dimensions' };
    if (meta.width < minW || meta.height < minH) {
      return { ok: false, reason: `tiny(${meta.width}x${meta.height})` };
    }
    flat = await sharp(buf, { failOn: 'error', ...LIMITS })
      .flatten({ background: '#ffffff' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
  } catch (e) {
    return { ok: false, reason: `undecodable(${String(e.message).slice(0, 40)})` };
  }

  // svgz / mis-typed formats that decode but must never go to WhatsApp
  if (meta.format === 'svg' || !ALLOWED_FORMATS.has(meta.format)) {
    return { ok: false, reason: `format(${meta.format})` };
  }

  // full-image transparency check
  try {
    if (meta.hasAlpha) {
      const raw = await sharp(buf, { failOn: 'error', ...LIMITS }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const ch = raw.info.channels;
      const px = raw.data.length / ch;
      let opaque = 0;
      const step = Math.max(1, Math.floor(px / 60000));
      let sampled = 0;
      for (let i = 0; i < px; i += step) {
        sampled += 1;
        if (raw.data[i * ch + ch - 1] > 24) opaque += 1;
      }
      if (opaque / Math.max(1, sampled) < 0.05) return { ok: false, reason: 'transparent(<5% visible)' };
    }
  } catch { /* alpha probe failed -> continue with flatten stats */ }

  // luminance statistics on flattened RGB pixels
  const { data, info } = flat;
  const px = info.width * info.height;
  const ch = info.channels;
  const step = Math.max(1, Math.floor(px / 80000));
  let n = 0, sum = 0, sumSq = 0, dark = 0, white = 0;
  for (let i = 0; i < px; i += step) {
    const o = i * ch;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    sum += lum; sumSq += lum * lum; n += 1;
    if (lum < 16) dark += 1;
    if (lum > 244) white += 1;
  }
  if (!n) return { ok: false, reason: 'no-pixels' };
  const mean = sum / n;
  const variance = Math.max(0, sumSq / n - mean * mean);
  const stdev = Math.sqrt(variance);
  if (mean < 10) return { ok: false, reason: 'black(mean=' + mean.toFixed(1) + ')' };
  if (mean > 246 && stdev < 8) return { ok: false, reason: 'blank-white(mean=' + mean.toFixed(1) + ')' };
  if (stdev < 2.5) return { ok: false, reason: 'flat(mean=' + mean.toFixed(1) + ',std=' + stdev.toFixed(2) + ')' };
  if (dark / n > 0.985 || white / n > 0.985) return { ok: false, reason: 'monoframe' };

  return { ok: true, width: meta.width, height: meta.height, format: meta.format };
}

// shrink - downscale for vision-verify uploads (a 960px image burns ~13k
// vision tokens on the provider; 384px is plenty for "does this depict X"
// and keeps the provider's per-minute token budget intact).
async function opShrink(buf, opts = {}) {
  const max = Math.max(96, Math.min(1024, opts.max || 384));
  const out = await sharp(Buffer.from(buf), { ...LIMITS })
    .rotate()
    .resize({ width: max, height: max, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();
  return { buf: out, mime: 'image/jpeg' };
}

// normalize (2026-10-01 owner bug report §2/§3): uniform quiz image output.
//   1. decode (gif/svg rejected like gate)
//   2. extreme-aspect center-crop: when W:H > 3:1 or 1:3 the dead flanks get
//      cropped at the 3:1 boundary around the center (wordmark banners keep
//      their wordmark, padding waste is bounded)
//   3. flatten onto WHITE (transparency + any alpha channel gone)
//   4. contain-resize into CANVASxCANVAS without enlargement (no stretch,
//      no distortion, small logos stay sharp, centered on white)
//   5. JPEG q85 output (WhatsApp re-encodes anyway; universally sendable)
// Returns { buf, mime, width, height, flattened, cropped }.
async function opNormalize(buf, opts = {}) {
  const CANVAS = Math.max(320, Math.min(1200, opts.canvas || 800));
  const ASPECT_LIMIT = 3;
  if (!Buffer.isBuffer(buf)) throw new Error('no-buffer');
  if (buf.length < 1200) throw new Error('too-small(<1.2KB)');
  const head = buf.subarray(0, 12);
  if (head.subarray(0, 3).toString() === 'GIF') throw new Error('gif-unsupported');
  if (looksLikeSvg(buf)) throw new Error('svg-unsupported');
  const meta = await sharp(buf, { failOn: 'error', ...LIMITS }).metadata();
  if (!meta.width || !meta.height) throw new Error('no-dimensions');
  if (!ALLOWED_FORMATS.has(meta.format) && meta.format !== 'tiff' && meta.format !== 'avif') {
    throw new Error('format(' + meta.format + ')');
  }
  let img = sharp(buf, { failOn: 'error', ...LIMITS }).rotate();
  const aspect = meta.width / meta.height;
  let cropped = false;
  let w = meta.width, h = meta.height;
  if (aspect > ASPECT_LIMIT || aspect < 1 / ASPECT_LIMIT) {
    // center-crop the long flank to the 3:1 boundary
    let cw = w, chh = h;
    if (aspect > ASPECT_LIMIT) cw = Math.round(h * ASPECT_LIMIT);
    else chh = Math.round(w * ASPECT_LIMIT);
    const left = Math.max(0, Math.round((w - cw) / 2));
    const top = Math.max(0, Math.round((h - chh) / 2));
    img = img.extract({ left, top, width: Math.min(cw, w), height: Math.min(chh, h) });
    cropped = true;
    w = Math.min(cw, w); h = Math.min(chh, h);
  }
  // contain-fit WITHOUT enlargement, then symmetric white pad to CANVAS
  const scale = Math.min(CANVAS / w, CANVAS / h, 1);
  const rw = Math.max(1, Math.round(w * scale));
  const rh = Math.max(1, Math.round(h * scale));
  const padX = Math.floor((CANVAS - rw) / 2);
  const padY = Math.floor((CANVAS - rh) / 2);
  const out = await img
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .resize(rw, rh, { fit: 'fill' }) // uniform-scale only (scale<=1), never stretches
    .extend({ top: padY, bottom: CANVAS - rh - padY, left: padX, right: CANVAS - rw - padX, background: '#ffffff' })
    .jpeg({ quality: 85, chromaSubsampling: '4:4:4' })
    .toBuffer();
  const om = await sharp(out).metadata();
  return { buf: out, mime: 'image/jpeg', width: om.width, height: om.height, flattened: true, cropped, sourceFormat: meta.format };
}

// ── card-static-prepare (OWNER 2026-12-05 Mellow, round 2) ───────────────
// One pipeline for every STATIC card image, applied whether or not the
// Christmas theme is on:
//   1. FLATTEN onto white → opaque JPEG. WHY: WhatsApp's Dec-2025 client
//      update changed how images are presented in chat — alpha PNGs render
//      composited onto dark surfaces and the bubble sizes off the declared
//      dims (cards looked "weird" in both the blurred preview and the full
//      view). Opaque JPEG restores the classic look for thumbnail + image.
//   2. If xmas: draw the stretch-safe SVG band frame (red band + white inner
//      line + corner snow/berries/holly), then composite a REAL Santa-hat
//      asset ON TOP of the frame at the top-right corner (owner asked for
//      internet assets, hat on top of the frame). Hat asset:
//      assets/xmas/santa_hat.png (pngimg.com, RGBA). If the asset is
//      missing the SVG-drawn fallback hat is used instead.
// Output is ALWAYS opaque JPEG q92 — no alpha ever leaves this worker.
// 2026-12-05: padding tall art into a landscape canvas is now OPT-IN (CARD_BUBBLE_MAX_HW=0.8). It shrank every card to ~60% of the
// bubble width and replaced its background with a blurred copy; other bots show the card at native size, so native is the default.
const BUBBLE_MAX_HW = Number(process.env.CARD_BUBBLE_MAX_HW) > 0 ? Number(process.env.CARD_BUBBLE_MAX_HW) : 0;

async function fitBubble(jpegBuf) {
  const m = await sharp(jpegBuf, { failOn: 'error', ...LIMITS }).metadata();
  const w = m.width, h = m.height;
  if (!BUBBLE_MAX_HW || !w || !h || h / w <= BUBBLE_MAX_HW) return jpegBuf;
  const W2 = Math.ceil(h / BUBBLE_MAX_HW);
  const bg = await sharp(jpegBuf, { failOn: 'error', ...LIMITS })
    .resize(W2, h, { fit: 'cover' })
    .blur(28)
    .modulate({ brightness: 0.55 })
    .toBuffer();
  const left = Math.round((W2 - w) / 2);
  return sharp(bg)
    .composite([{ input: jpegBuf, top: 0, left }])
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
    .toBuffer();
}


// 📐 BUBBLE FIT (2026-12-05, measured from owner screenshots on a 1080x2408 Android phone): WhatsApp stretches a chat image to the
// BUBBLE width (bubble width follows the widest caption line, max ~0.73 of screen width) but caps the displayed HEIGHT at ~947px
// (~0.39 of screen height) and centre-CROPS anything taller. So the safe shape is height/width <= cap / maxBubbleWidth ~= 1.19.
// Taller images get side bars (never blur, never shrink to landscape) so the whole picture survives at any caption width.
async function opBubbleFit(buf, opts = {}) {
  const maxHW = Number(opts.maxHW) > 0 ? Number(opts.maxHW) : 1.18;
  const meta = await sharp(buf, { failOn: 'error', ...LIMITS }).metadata();
  const w = meta.width || 0, h = meta.height || 0;
  if (!w || !h || h / w <= maxHW) return { buf: null, changed: false };
  const w2 = Math.ceil(h / maxHW), left = Math.floor((w2 - w) / 2), right = w2 - w - left;
  // bars take the picture's own edge colour when its corners are opaque (RGBA PNGs from the Go renderer usually are), and stay
  // transparent only for genuinely transparent art (card cut-outs)
  const px = [];
  for (const [cx, cy] of [[0, 0], [w - 4, 0], [0, h - 4], [w - 4, h - 4]]) {
    const q = await sharp(buf, { failOn: 'error', ...LIMITS }).extract({ left: Math.max(0, cx), top: Math.max(0, cy), width: Math.min(4, w), height: Math.min(4, h) }).resize(1, 1, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
    px.push(q[0], q[1], q[2], q[3]);
  }
  const opaque = px[3] > 250 && px[7] > 250 && px[11] > 250 && px[15] > 250;
  let bg = { r: 0, g: 0, b: 0, alpha: 0 };
  if (opaque) bg = { r: Math.round((px[0] + px[4] + px[8] + px[12]) / 4), g: Math.round((px[1] + px[5] + px[9] + px[13]) / 4), b: Math.round((px[2] + px[6] + px[10] + px[14]) / 4), alpha: 1 };
  const img = sharp(buf, { failOn: 'error', ...LIMITS }).extend({ top: 0, bottom: 0, left, right, background: bg });
  const out = (meta.format === 'png' || meta.hasAlpha) && !(opaque && meta.format !== 'png') ? await img.png({ compressionLevel: 8 }).toBuffer() : await img.jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
  return { buf: out, changed: true, width: w2, height: h };
}

// 🃏 CARD CANVAS (2026-12-05, owner: the collection grid has "the wide portrait dimensions I wanted for the cards"): a single card is
// presented on the SAME kind of canvas the Go collection grid uses - fixed 1010 px wide, h/w 1.18 (inside WhatsApp's no-crop limit,
// see docs/WHATSAPP_IMAGE_SIZING.md), the grid's dark background - with the card centred and as large as fits. Transparent art
// (cut-outs, capes) sits on the dark canvas instead of the white/blur it used to get. Only portrait art is re-framed; landscape
// images are left alone.
// ── webp-png (2026-12-29, r2: alpha-preserving) ───────────────────────────
// Mirror v3 stores regular cards as webp previews WITH transparency. r1
// flattened alpha onto white, which put a white matte around every card on
// grids and single views. Keep alpha: webp -> PNG, no flatten, so compositing
// shows the dark background through the art again.
async function opWebpToPng(buf) {
  if (!Buffer.isBuffer(buf)) throw new Error('no-buffer');
  const out = await sharp(buf, { failOn: 'error', ...LIMITS })
    .png({ compressionLevel: 9 }).toBuffer();
  return { buf: out, format: 'png' };
}

async function opCardCanvas(buf, opts = {}) {
  const CW = Number(opts.width) > 0 ? Number(opts.width) : 1010;
  const ratio = Number(opts.ratio) > 0 ? Number(opts.ratio) : 1.18;
  const CH = Math.floor(CW * ratio), PAD = Math.round(CW * 0.03);
  const meta = await sharp(buf, { failOn: 'error', ...LIMITS }).metadata();
  const w = meta.width || 0, h = meta.height || 0;
  if (!w || !h || h / w < 1.0) return { buf: null, changed: false };
  const art = await sharp(buf, { failOn: 'error', ...LIMITS })
    .resize({ width: CW - 2 * PAD, height: CH - 2 * PAD, fit: 'inside', kernel: 'lanczos3' })
    .ensureAlpha().png().toBuffer();
  const am = await sharp(art).metadata();
  const out = await sharp({ create: { width: CW, height: CH, channels: 3, background: { r: 15, g: 16, b: 23 } } })
    .composite([{ input: art, left: Math.round((CW - am.width) / 2), top: Math.round((CH - am.height) / 2) }])
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();
  return { buf: out, changed: true, width: CW, height: CH };
}

async function opCardStaticPrepare(buf, opts = {}) {
  if (!Buffer.isBuffer(buf)) throw new Error('no-buffer');
  if (looksLikeSvg(buf)) throw new Error('svg-unsupported');
  const meta = await sharp(buf, { failOn: 'error', ...LIMITS }).metadata();
  if (!meta.width || !meta.height) throw new Error('no-dimensions');
  if (!ALLOWED_FORMATS.has(meta.format)) throw new Error('format(' + meta.format + ')');
  const W = meta.width, H = meta.height;
  const S = Math.min(W, H);
  if (S < 80) throw new Error('too-small'); // decorations would smear

  // keepAlpha: native mode - the card keeps its transparent corners (WhatsApp composites them on the bubble itself, exactly as
  // it does for other bots' cards) and the output stays PNG at the ORIGINAL dimensions.
  const keepAlpha = !!opts.keepAlpha && !!meta.hasAlpha;
  const base = keepAlpha
    ? sharp(buf, { failOn: 'error', ...LIMITS }).ensureAlpha()
    : sharp(buf, { failOn: 'error', ...LIMITS }).flatten({ background: '#ffffff' }).removeAlpha();

  if (!opts.xmas) {
    // Theme off: still flatten (the WhatsApp alpha-render fix applies 24/7).
    const out = await fitBubble(await base.jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer());
    return { buf: out, flattened: true, xmas: false };
  }

  const bw = Math.max(5, Math.round(S * 0.026));            // frame band
  const iw = Math.max(2, Math.round(bw * 0.4));             // inner white line
  const inset = Math.round(bw * 0.7);
  const corner = Math.round(S * 0.05);                      // snow cluster radius zone

  // NOTE: hat is composited from the asset AFTER the svg — keep the svg
  // hat geometry out of this overlay (asset hat replaces the drawn one;
  // the drawn one remains as fallback when the asset file is missing).
  const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <rect x="${inset}" y="${inset}" width="${W - 2 * inset}" height="${H - 2 * inset}" fill="none"
        stroke="#b71c1c" stroke-width="${bw}" rx="${Math.round(S * 0.045)}" opacity="0.92"/>
  <rect x="${inset + bw * 0.75}" y="${inset + bw * 0.75}" width="${W - 2 * inset - bw * 1.5}" height="${H - 2 * inset - bw * 1.5}" fill="none"
        stroke="#ffffff" stroke-width="${iw}" rx="${Math.round(S * 0.038)}" opacity="0.9"/>
  <!-- corner snow clusters -->
  ${[[corner, corner], [W - corner, corner], [corner, H - corner], [W - corner, H - corner]].map(([cx, cy], i) =>
    `<circle cx="${cx}" cy="${cy}" r="${Math.max(3, S * 0.012)}" fill="#ffffff" opacity="0.9"/>
     <circle cx="${cx + (i % 2 ? -1 : 1) * corner * 0.5}" cy="${cy + (i < 2 ? 1 : -1) * corner * 0.5}" r="${Math.max(2, S * 0.007)}" fill="#ffffff" opacity="0.75"/>`
  ).join('\n  ')}
  <!-- small red berries in the bottom-left corner snow -->
  <circle cx="${corner * 1.35}" cy="${H - corner * 1.1}" r="${Math.max(2, S * 0.006)}" fill="#e53935" opacity="0.95"/>
  <circle cx="${corner * 0.9}" cy="${H - corner * 1.45}" r="${Math.max(2, S * 0.005)}" fill="#e53935" opacity="0.95"/>
  <!-- holly leaves near bottom-left -->
  <ellipse cx="${corner * 1.7}" cy="${H - corner * 1.5}" rx="${Math.max(3, S * 0.014)}" ry="${Math.max(2, S * 0.007)}" fill="#2e7d32" opacity="0.95" transform="rotate(-30 ${corner * 1.7} ${H - corner * 1.5})"/>
  <ellipse cx="${corner * 1.2}" cy="${H - corner * 1.85}" rx="${Math.max(3, S * 0.013)}" ry="${Math.max(2, S * 0.006)}" fill="#2e7d32" opacity="0.95" transform="rotate(25 ${corner * 1.2} ${H - corner * 1.85})"/>
</svg>`;

  const composites = [{ input: Buffer.from(svg), top: 0, left: 0 }];

  // ── SANTA HAT (internet asset) — layered ON TOP of the frame ────────────
  let hatBuf = null;
  try { hatBuf = await sharp(HAT_ASSET_PATH, { failOn: 'none' }).png().toBuffer(); } catch { hatBuf = null; }
  if (hatBuf) {
    const hatW = Math.min(Math.round(W * 0.30), Math.round(S * 0.55));
    const hatH = Math.round(hatW * 0.82); // asset is 500x408 → ratio 0.816
    // mirrored so the pom dangles off the OUTER bottom-right and the cap
    // sweeps up-left across the corner, then a light clockwise tilt
    const hatPng = await sharp(hatBuf, { failOn: 'none' })
      .resize(hatW, hatH, { fit: 'fill' })
      .flop()
      .rotate(14, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const hm = await sharp(hatPng).metadata();
    const hx = Math.max(0, W - hm.width - Math.round(W * 0.012));
    const hy = Math.max(0, Math.round(W * 0.012));
    composites.push({ input: hatPng, top: hy, left: hx });
  } else {
    // Fallback: the old drawn hat (asset file missing/corrupt).
    const hatW = Math.min(Math.round(W * 0.34), Math.round(S * 0.62));
    const hatH = Math.round(hatW * 0.6);
    const hatX = W - hatW - Math.round(W * 0.02);
    const hatY = Math.round(bw * 2);
    const hatSvg = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  <path d="M ${hatX + hatW * 0.10} ${hatY + hatH * 0.60}
           C ${hatX + hatW * 0.06} ${hatY + hatH * 0.14}, ${hatX + hatW * 0.42} ${hatY - hatH * 0.12}, ${hatX + hatW * 0.80} ${hatY + hatH * 0.12}
           C ${hatX + hatW * 0.97} ${hatY + hatH * 0.24}, ${hatX + hatW * 0.98} ${hatY + hatH * 0.46}, ${hatX + hatW * 0.93} ${hatY + hatH * 0.60} Z"
        fill="#c62828"/>
  <rect x="${hatX}" y="${hatY + hatH * 0.56}" width="${hatW * 0.98}" height="${hatH * 0.24}" rx="${hatH * 0.12}"
        fill="#fafafa" stroke="#dcdcdc" stroke-width="${Math.max(1, hatW * 0.006)}"/>
  <circle cx="${hatX + hatW * 0.97}" cy="${hatY + hatH * 0.80}" r="${Math.max(3, hatH * 0.16)}"
          fill="#fafafa" stroke="#dcdcdc" stroke-width="${Math.max(1, hatW * 0.006)}"/>
</svg>`);
    composites.push({ input: hatSvg, top: 0, left: 0 });
  }

  const composed = base.composite(composites);
  if (keepAlpha) return { buf: await composed.png({ compressionLevel: 8 }).toBuffer(), flattened: false, xmas: true };
  const out = await fitBubble(await composed.jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer());
  return { buf: out, flattened: true, xmas: true };
}

// ── XMAS PFP: square 640x640 WhatsApp profile picture with a festive ring,
// snow and the santa hat asset top-center. Called via sharpChild.runJob(
// 'pfp-xmas', buf) from utils/xmasPfp.js — never sharp in-process (GLib).
async function opPfpXmas(buf, opts = {}) {
  if (!Buffer.isBuffer(buf)) throw new Error('no-buffer');
  if (looksLikeSvg(buf)) throw new Error('svg-unsupported');
  const meta = await sharp(buf, { failOn: 'error', ...LIMITS }).metadata();
  if (!meta.width || !meta.height) throw new Error('no-dimensions');
  if (!ALLOWED_FORMATS.has(meta.format)) throw new Error('format(' + meta.format + ')');

  const SIZE = 640; // WhatsApp stores profile pictures at 640x640
  const C = SIZE / 2;
  // cover-fit keeps the salient part (face) centered; the top-left square
  // crop inside baileys' updateProfilePicture then becomes a no-op.
  const base = sharp(buf, { failOn: 'error', ...LIMITS })
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .resize(SIZE, SIZE, { fit: 'cover', position: 'attention' });

  // opts.plain -> square/flatten only (used to RESTORE the original pfp:
  // the IQ payload must be a clean square jpeg, no festive layer).
  if (opts.plain) {
    const out = await base.jpeg({ quality: 88, chromaSubsampling: '4:4:4' }).toBuffer();
    return { buf: out, plain: true };
  }

  // Festive ring + snow — kept inside the circle WhatsApp crops to.
  const R1 = Math.round(SIZE * 0.445);
  const R2 = Math.round(SIZE * 0.415);
  const flakes = [
    [0.20, 0.30, 7], [0.78, 0.26, 6], [0.30, 0.72, 6], [0.70, 0.78, 7],
    [0.16, 0.55, 5], [0.84, 0.52, 5], [0.42, 0.20, 5], [0.60, 0.84, 5],
    [0.24, 0.46, 4], [0.74, 0.44, 4], [0.50, 0.62, 5], [0.35, 0.86, 4],
  ].map(([fx, fy, r]) => `<circle cx="${Math.round(fx * SIZE)}" cy="${Math.round(fy * SIZE)}" r="${r}" fill="#ffffff" opacity="0.85"/>`).join('\n  ');
  const svg = `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg">
  <circle cx="${C}" cy="${C}" r="${R1}" fill="none" stroke="#c62828" stroke-width="9" opacity="0.85"/>
  <circle cx="${C}" cy="${C}" r="${R2}" fill="none" stroke="#ffffff" stroke-width="4" opacity="0.9"/>
  ${flakes}
</svg>`;

  const composites = [{ input: Buffer.from(svg), top: 0, left: 0 }];

  // Santa hat asset — top-center over the head area, gentle tilt (asset is
  // 500x408 → ratio 0.816). ON TOP of the ring, same layering as the cards.
  let hatBuf = null;
  try { hatBuf = await sharp(HAT_ASSET_PATH, { failOn: 'none' }).png().toBuffer(); } catch { hatBuf = null; }
  if (hatBuf) {
    const hatW = Math.round(SIZE * 0.46);
    const hatH = Math.round(hatW * 0.82);
    const hatPng = await sharp(hatBuf, { failOn: 'none' })
      .resize(hatW, hatH, { fit: 'fill' })
      .rotate(9, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const hm = await sharp(hatPng).metadata();
    composites.push({ input: hatPng, top: 0, left: Math.max(0, Math.round((SIZE - hm.width) / 2)) });
  }

  const out = await base.composite(composites).jpeg({ quality: 88, chromaSubsampling: '4:4:4' }).toBuffer();
  return { buf: out };
}

async function opAstickerFrames(buf) {
  let pages = 1;
  try { pages = Math.max(1, (await sharp(buf, { pages: -1, ...LIMITS }).metadata()).pages || 1); } catch { /* single */ }
  const FRAMES = 5;
  const positions = pages <= FRAMES
    ? Array.from({ length: pages }, (_, i) => i)
    : [0, 0.25, 0.5, 0.75, 0.9].map((p) => Math.min(pages - 1, Math.floor(pages * p)));
  const frames = [];
  for (const page of positions) {
    try {
      const png = await sharp(Buffer.from(buf), { page, pages: 1, ...LIMITS }).png().toBuffer();
      if (png.length > 500) frames.push({ pos: page, buf: png });
    } catch { /* skip page */ }
  }
  return frames;
}

// 2026-10-11 lifecycle fix (Box2 swap re-inflation 378MB -> 1170MB): this
// worker used to be IMMORTAL (`setInterval(() => {}, 1<<30)` - "the parent
// kills us"). But a SIGKILLed parent (liveness canary / pm2 cap) can't kill
// anything - each parent death orphaned one ~30-100MB worker to ppid=1, and
// 13 of them parked ~750MB in swap overnight. Swap pressure then stalls the
// event loop, which triggers the canary again - a self-feeding loop.
// Now the worker self-recycles: (1) if the IPC channel closes (parent died),
// exit within seconds - an orphan cannot ever receive another job; (2) after
// IDLE_EXIT_MS with zero jobs, exit 0 - the parent re-forks on demand and its
// exit handler treats code 0 as a clean recycle (no poison, no circuit).

const IDLE_EXIT_MS = Math.max(30000, parseInt(process.env.SHARP_WORKER_IDLE_MS || '600000', 10));
let lastActivity = Date.now();

process.on('message', async (msg) => {
  if (!msg || typeof msg.id !== 'number' || typeof msg.op !== 'string') return;
  lastActivity = Date.now();
  const t0 = Date.now();
  // per-op watchdog: a wedged op kills THIS child so the parent respawns a
  // clean one - the parent's own timeout is the outer safety net.
  const watchdog = setTimeout(() => process.exit(9), (msg.timeoutMs || 20000) + 5000);
  try {
    let result;
    if (msg.op === 'gate') result = await opGate(msg.buf, msg.opts || {});
    else if (msg.op === 'shrink') result = await opShrink(msg.buf, msg.opts || {});
    else if (msg.op === 'normalize') result = await opNormalize(msg.buf, msg.opts || {});
    else if (msg.op === 'asticker-frames') result = await opAstickerFrames(msg.buf);
    else if (msg.op === 'card-canvas') result = await opCardCanvas(msg.buf, msg.opts || {});
    else if (msg.op === 'webp-png') result = await opWebpToPng(msg.buf);
    else if (msg.op === 'bubble-fit') result = await opBubbleFit(msg.buf, msg.opts || {});
    else if (msg.op === 'card-static-prepare') result = await opCardStaticPrepare(msg.buf, msg.opts || {});
    else if (msg.op === 'xmas-frame') result = await opCardStaticPrepare(msg.buf, { xmas: true }); // legacy alias
    else if (msg.op === 'pfp-xmas') result = await opPfpXmas(msg.buf, msg.opts || {});
    else throw new Error('unknown-op:' + msg.op);
    clearTimeout(watchdog);
    try { process.send({ id: msg.id, ok: true, result, ms: Date.now() - t0 }); } catch { /* parent gone */ }
  } catch (e) {
    clearTimeout(watchdog);
    try { process.send({ id: msg.id, ok: false, error: String((e && e.message) || e).slice(0, 120), ms: Date.now() - t0 }); } catch { /* parent gone */ }
  }
});

// self-recycling keepalive (see lifecycle note at top):
//   - channel closed (orphaned by a SIGKILLed parent) -> exit within seconds
//   - idle past IDLE_EXIT_MS -> notify the parent (id:-2) then exit 0
setInterval(() => {
  if (!process.connected) {
    try { process.exit(0); } catch (e) {}
    return;
  }
  if (Date.now() - lastActivity > IDLE_EXIT_MS) {
    try { process.send({ id: -2, op: 'idle-exit' }); } catch (e) {}
    // small delay so the detach notice flushes over IPC before we vanish
    setTimeout(() => { try { process.exit(0); } catch (e) {} }, 250);
  }
}, 5000);
