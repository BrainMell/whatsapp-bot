/**
 * QUOTE STICKER RENDERER — `.j s` on a text message
 * (2026-10-13, owner request: "turn a message into a sticker like the
 * WhatsApp quote-sticker style — username + pfp")
 *
 * Renders a replied-to TEXT message as a fake chat bubble sticker:
 *
 *     ┌──────────────────────────────┐
 *  (o)│ Mister E                     │   (o) = round pfp (or initial avatar)
 *     │ I like guys                  │   bubble = WhatsApp light/dark theme
 *     └──────────────────────────────┘
 *
 * on a transparent 512×512 canvas → PNG buffer → wa-sticker-formatter.
 *
 * Design decisions (constrained by the boxes, NOT generic):
 *  - node-canvas, NOT playwright/chromium: bots run under pm2 memory caps
 *    (joker cap-killed at 399MB twice on 2026-10-11). A chromium launch per
 *    sticker is a memory bomb; canvas adds ~0.
 *  - Fonts are BUNDLED (core/assets/fonts/DejaVuSans*.ttf) + registerFont().
 *    Boxes have fontconfig + DejaVu today, but bundling makes rendering
 *    deterministic even on a font-less base image.
 *  - node-canvas 3.2.3 CANNOT rasterize color emoji (verified 2026-10-13:
 *    Noto Color Emoji present, 0 colored pixels drawn — no CBDT support).
 *    So emoji are overlaid as twemoji PNGs from jsDelivr with a two-tier
 *    disk+memory cache and a graceful "skip the glyph" fallback if the CDN
 *    is unreachable. No font on any box can change this outcome.
 *  - The PFP is decorative: fetchPfp() (3s cap) + 6s image download, then
 *    we fall back to the initial-letter avatar. A dead CDN never blocks a
 *    sticker for more than ~9s once; fetchPfp negative-caches for 60s.
 *
 * Exports:
 *   renderQuoteSticker(opts) -> Promise<Buffer> PNG 512×512
 *   parseEmojiRuns(text)     -> tokens (exported for QA)
 *   wrapTokens(lines, maxW, measure) -> wrapped lines (exported for QA)
 */

const fs = require("fs");
const path = require("path");
const axios = require("axios");
const canvasMod = require("canvas"); // resolved from the bot's node_modules
const { createCanvas, registerFont, loadImage } = canvasMod;

// ── Fonts (bundled — deterministic on any box) ──────────────────────────────
const FONT_DIR = path.join(__dirname, "..", "assets", "fonts");
const FACES = {
  dejavu: { family: "QSans", files: { n: "DejaVuSans.ttf", b: "DejaVuSans-Bold.ttf", i: "DejaVuSans-Oblique.ttf", bi: "DejaVuSans-BoldOblique.ttf" } },
  noto: { family: "QNoto", files: { n: "NotoSans-Regular.ttf", b: "NotoSans-Bold.ttf" } },
  math: { family: "QMath", files: { n: "NotoSansMath-Regular.ttf" } },
  sym: { family: "QSym", files: { n: "NotoSansSymbols-Regular.ttf", b: "NotoSansSymbols-Bold.ttf" } },
  sym2: { family: "QSym2", files: { n: "NotoSansSymbols2-Regular.ttf" } },
  arab: { family: "QArab", files: { n: "NotoSansArabic-Regular.ttf", b: "NotoSansArabic-Bold.ttf" } },
  deva: { family: "QDeva", files: { n: "NotoSansDevanagari-Regular.ttf", b: "NotoSansDevanagari-Bold.ttf" } },
  mono: { family: "QMono", files: { n: "DejaVuSansMono.ttf", b: "DejaVuSansMono-Bold.ttf" } },
};
const FACE_ORDER = ["dejavu", "noto", "math", "sym", "sym2", "arab", "deva"];
const FONT_FAMILY = FACES.dejavu.family;
let _fontsRegistered = false;
let _coverage = null;
function ensureFonts() {
  if (_fontsRegistered) return;
  for (const f of Object.values(FACES)) {
    for (const [v, file] of Object.entries(f.files)) {
      try {
        registerFont(path.join(FONT_DIR, file), {
          family: f.family,
          weight: v.includes("b") ? "bold" : "normal",
          style: v.includes("i") ? "italic" : "normal",
        });
      } catch (e) {
        console.error("[quoteSticker] font registration failed:", file, e.message);
      }
    }
  }
  try {
    _coverage = JSON.parse(fs.readFileSync(path.join(FONT_DIR, "coverage.json"), "utf8"));
  } catch (e) {
    _coverage = {};
  }
  try {
    const tc = createCanvas(40, 40).getContext("2d");
    tc.font = `20px "${FONT_FAMILY}", sans-serif`;
    const w1 = tc.measureText("Hello world").width;
    tc.font = `20px "QNoSuchFamily", sans-serif`;
    const w2 = tc.measureText("Hello world").width;
    if (!(w1 > 0) && !(w2 > 0)) _fontBroken = true;
  } catch (e) {
    _fontBroken = true;
  }
  if (!_coverage || !Object.keys(_coverage).length) _coverage = null;
  _fontsRegistered = true;
}
let _fontBroken = false;
let _safeMode = false;
const fontStr = (px, bold, italic, family) => (_fontBroken || _safeMode)
  ? `${italic ? "italic " : ""}${bold ? "bold " : ""}${px}px sans-serif`
  : `${italic ? "italic " : ""}${bold ? "bold " : ""}${px}px "${family || FONT_FAMILY}", "DejaVu Sans", sans-serif`;

function covers(face, cp) {
  if (!_coverage) return face === "dejavu";
  const r = _coverage[face];
  if (!r) return false;
  let lo = 0;
  let hi = r.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < r[mid][0]) hi = mid - 1;
    else if (cp > r[mid][1]) lo = mid + 1;
    else return true;
  }
  return false;
}

function faceFor(cp, st) {
  const order = st && st.m ? ["mono", ...FACE_ORDER] : FACE_ORDER;
  for (const k of order) if (covers(k, cp)) return k;
  return null;
}

function variantFont(faceKey, st, size) {
  const f = FACES[faceKey];
  const wantB = !!(st && (st.b || st.hd));
  const wantI = !!(st && st.i);
  let key = (wantB ? "b" : "") + (wantI ? "i" : "") || "n";
  if (!f.files[key]) key = wantB && f.files.b ? "b" : (wantI && f.files.i ? "i" : "n");
  return fontStr(size, key.includes("b"), key.includes("i"), f.family);
}

const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\uFE0E\uFE0F\u00AD]/g;

function normalizeGlyphs(value) {
  if (_safeMode || !_coverage) return String(value).replace(INVISIBLE_RE, "").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "");
  const out = [];
  for (const ch of Array.from(String(value).replace(INVISIBLE_RE, ""))) {
    const cp = ch.codePointAt(0);
    if (cp < 32 && ch !== "\n" && ch !== "\t") continue;
    if (cp === 0x7f) continue;
    if (/\s/.test(ch) || faceFor(cp, null) || faceFor(cp, { m: true })) { out.push(ch); continue; }
    const n = ch.normalize("NFKC");
    if (n !== ch && Array.from(n).every((c) => /\s/.test(c) || faceFor(c.codePointAt(0), null))) { out.push(n); continue; }
    const d = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (d !== ch && Array.from(d).every((c) => faceFor(c.codePointAt(0), null))) { out.push(d); continue; }
  }
  return out.join("");
}

function runsOf(value, st, size) {
  const runs = [];
  for (const ch of Array.from(value)) {
    const cp = ch.codePointAt(0);
    const face = faceFor(cp, st) || "dejavu";
    const font = variantFont(face, st, size);
    const last = runs[runs.length - 1];
    if (last && last.font === font) last.text += ch;
    else runs.push({ text: ch, font });
  }
  return runs;
}

// ── Layout constants (512×512 sticker canvas) ───────────────────────────────
const CANVAS = 512;
const MARGIN = 34;            // outer padding
const AVATAR_D = 88;          // profile picture diameter
const AVATAR_GAP = 14;        // gap between avatar and bubble
const BUBBLE_MAX_W = CANVAS - MARGIN - AVATAR_D - AVATAR_GAP - MARGIN; // 342
const BUBBLE_PAD_X = 22;
const BUBBLE_PAD_Y = 20;
const NAME_H = 34;            // reserved height of the name row
const NAME_GAP = 6;           // gap between name row and body text
const RADIUS = 28;            // bubble corner radius
const EMOJI_SCALE = 1.18;     // emoji square side = fontSize * EMOJI_SCALE
const EMOJI_BASELINE_DROP = 0.18; // emoji center drop relative to font size

// WhatsApp-ish member name palette (readable on white bubble)
const PALETTE_LIGHT = [
  "#e91e63", "#c2185b", "#9c27b0", "#673ab7", "#3f51b5", "#1e88e5",
  "#0288d1", "#00897b", "#2e7d32", "#558b2f", "#ef6c00", "#d84315",
  "#795548", "#5d4037", "#e53935", "#00acc1", "#7cb342", "#f57f17",
];
// Brighter variants for the dark bubble
const PALETTE_DARK = [
  "#ff8fb1", "#e39df1", "#9fa8ff", "#82b1ff", "#7fdbff", "#69e2c9",
  "#8fe3a0", "#c5e1a5", "#ffd54f", "#ffab6b", "#ff8a80", "#bcaaa4",
  "#a7ffeb", "#80d8ff", "#ea80fc", "#fff59d", "#b39ddb", "#ff9e80",
];
const BUBBLE_LIGHT = "#ffffff";
const TEXT_LIGHT = "#111b21";
const BUBBLE_DARK = "#1f2c34";
const TEXT_DARK = "#e9edef";
const AVATAR_FALLBACK_BG = ["#25d366", "#34b7f1", "#a344c8", "#e56b5d", "#e4a11b", "#6b7f99"];

function nameColor(seed, dark) {
  let h = 0;
  const s = String(seed || "x");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const pal = dark ? PALETTE_DARK : PALETTE_LIGHT;
  return pal[h % pal.length];
}
function fallbackAvatarColor(seed) {
  let h = 0;
  const s = String(seed || "x");
  for (let i = 0; i < s.length; i++) h = (h * 17 + s.charCodeAt(i)) >>> 0;
  return AVATAR_FALLBACK_BG[h % AVATAR_FALLBACK_BG.length];
}

// ── Emoji tokenizer ──────────────────────────────────────────────────────────
// Pragmatic sequence matcher: flags, keycaps, ZWJ chains, skin tones, VS16.
const EMOJI_RE =
  /(?:\p{RI}\p{RI}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F|\uFE0E)*)/gu;

/** Split a text line into [{type:'text'|'emoji', value}] tokens. */
function parseEmojiRuns(line) {
  const tokens = [];
  let last = 0;
  for (const m of String(line).matchAll(EMOJI_RE)) {
    const idx = m.index;
    if (idx > last) tokens.push({ type: "text", value: line.slice(last, idx) });
    tokens.push({ type: "emoji", value: m[0] });
    last = idx + m[0].length;
  }
  if (last < line.length) tokens.push({ type: "text", value: line.slice(last) });
  return tokens;
}

// ── twemoji fetch + cache ────────────────────────────────────────────────────
const TWEMOJI_SOURCES = [
  (cp) => `https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/72x72/${cp}.png`,
  (cp) => `https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/72x72/${cp}.png`,
];
const _emojiMem = new Map(); // codepoint -> Image | null (null = known-missing)
const EMOJI_DISK_DIR = path.resolve(process.cwd(), "temp", "twemoji");
const NEG_TTL_MS = 30 * 60 * 1000;

function emojiCodepoints(seq) {
  const codes = Array.from(seq).map((c) => c.codePointAt(0).toString(16));
  const full = codes.join("-");
  const stripped = codes.filter((c) => c !== "fe0f").join("-");
  return [full, stripped];
}

async function fetchEmojiImage(seq) {
  const [full, stripped] = emojiCodepoints(seq);
  const memKey = full;
  const hit = _emojiMem.get(memKey);
  if (hit !== undefined) {
    if (hit === null || hit === "neg") return null;
    if (typeof hit === "object") return hit;
    if (typeof hit === "number" && Date.now() < hit) return null; // negative TTL
  }
  // disk cache (both codepoint variants)
  if (!fs.existsSync(EMOJI_DISK_DIR)) fs.mkdirSync(EMOJI_DISK_DIR, { recursive: true });
  for (const cp of [stripped, full]) {
    const p = path.join(EMOJI_DISK_DIR, `${cp}.png`);
    if (fs.existsSync(p) && fs.statSync(p).size > 100) {
      try {
        const img = await loadImage(p);
        _emojiMem.set(memKey, img);
        return img;
      } catch {}
    }
  }
  // network (jdecked 15.1.0 first, then twitter 14.0.2; fe0f-stripped variant too)
  for (const src of TWEMOJI_SOURCES) {
    for (const cp of [stripped, full]) {
      try {
        const res = await axios.get(src(cp), {
          responseType: "arraybuffer",
          timeout: 6000,
          headers: { "User-Agent": "wa-bot-quote-sticker/1.0" },
        });
        if (!res.data || res.data.length < 100) continue;
        const buf = Buffer.from(res.data);
        try { fs.writeFileSync(path.join(EMOJI_DISK_DIR, `${cp}.png`), buf); } catch {}
        const img = await loadImage(buf);
        _emojiMem.set(memKey, img);
        return img;
      } catch {}
    }
  }
  // negative-cache in memory only
  _emojiMem.set(memKey, Date.now() + NEG_TTL_MS);
  return null;
}

// ── styled text model ──────────────────────────────────────────────────────
const NOSTYLE = Object.freeze({});
const MENTION_LIGHT = "#027eb5";
const MENTION_DARK = "#53bdeb";

function isWordChar(ch) {
  return !!ch && /[\p{L}\p{N}]/u.test(ch);
}

function parseStyled(text, st) {
  const out = [];
  const s = String(text);
  let i = 0;
  let buf = "";
  const flush = () => { if (buf) { out.push({ text: buf, st }); buf = ""; } };
  while (i < s.length) {
    if (s.startsWith("```", i)) {
      const end = s.indexOf("```", i + 3);
      if (end > i + 3) {
        flush();
        out.push({ text: s.slice(i + 3, end).replace(/^\n/, ""), st: { ...st, m: true } });
        i = end + 3;
        continue;
      }
    }
    const ch = s[i];
    if (ch === "`" || ch === "*" || ch === "_" || ch === "~") {
      const prev = i ? s[i - 1] : "";
      const next = s[i + 1];
      if (!isWordChar(prev) && next && !/\s/.test(next) && next !== ch) {
        let j = i + 1;
        let found = -1;
        while (j < s.length) {
          if (s[j] === "\n") break;
          if (s[j] === ch && !/\s/.test(s[j - 1]) && !isWordChar(s[j + 1])) { found = j; break; }
          j++;
        }
        if (found > i + 1) {
          flush();
          const inner = s.slice(i + 1, found);
          const key = { "*": "b", _: "i", "~": "s", "`": "m" }[ch];
          const ns = { ...st, [key]: true };
          if (ch === "`") out.push({ text: inner, st: ns });
          else out.push(...parseStyled(inner, ns));
          i = found + 1;
          continue;
        }
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

function applyMentions(text, mentions) {
  if (!mentions || !Object.keys(mentions).length) return text;
  return String(text).replace(/@(\d{5,20})/g, (all, d) => (mentions[d] ? `@${mentions[d]}` : all));
}

function toStyledLines(text, mentions, mentionColor) {
  const segs = parseStyled(applyMentions(text, mentions), NOSTYLE);
  const names = Object.values(mentions || {}).filter(Boolean).map((n) => `@${n}`).sort((x, y) => y.length - x.length);
  const lines = [[]];
  const push = (value, st) => { if (value) lines[lines.length - 1].push(...parseEmojiRuns(value).map((t) => (t.type === "text" ? { type: "text", value: normalizeGlyphs(t.value), st } : t))); };
  for (const seg of segs) {
    const parts = seg.text.split("\n");
    parts.forEach((part, idx) => {
      if (idx > 0) lines.push([]);
      if (!names.length) { push(part, seg.st); return; }
      let rest = part;
      while (rest) {
        let hit = -1;
        let hitName = null;
        for (const n of names) {
          const at = rest.indexOf(n);
          if (at >= 0 && (hit < 0 || at < hit)) { hit = at; hitName = n; }
        }
        if (hit < 0) { push(rest, seg.st); break; }
        push(rest.slice(0, hit), seg.st);
        push(hitName, { ...seg.st, c: mentionColor });
        rest = rest.slice(hit + hitName.length);
      }
    });
  }
  return lines;
}

// ── measuring / wrapping ──────────────────────────────────────────────
function measureToken(ctx, t, size, bold) {
  if (t.type === "emoji") return size * EMOJI_SCALE;
  const st = bold ? { ...(t.st || {}), hd: true } : t.st;
  let w = 0;
  for (const r of runsOf(t.value, st, size)) {
    ctx.font = r.font;
    w += ctx.measureText(r.text).width;
  }
  return w;
}

function makeMeasurer(ctx, fontSize, bold) {
  return function measure(tokens) {
    let w = 0;
    for (const t of tokens) w += measureToken(ctx, t, fontSize, bold);
    return w;
  };
}

function lineTokens(line) {
  return typeof line === "string" ? parseEmojiRuns(line) : line;
}

/**
 * Greedy wrap of pre-tokenized lines into wrapped lines.
 * Accepts plain strings or arrays of styled tokens.
 * Hard-splits over-long words by grapheme clusters.
 * @returns {Array<Array<token>>}
 */
function wrapTokens(rawLines, maxW, measure) {
  const out = [];
  const pushLine = (ln) => {
    while (ln.length && ln[ln.length - 1].type === "text" && /^\s+$/.test(ln[ln.length - 1].value)) ln.pop();
    if (ln.length) out.push(ln);
  };
  for (const raw of rawLines) {
    const tokens = lineTokens(raw);
    const atoms = [];
    for (const t of tokens) {
      if (t.type === "emoji") atoms.push(t);
      else {
        const parts = t.value.split(/(\s+)/).filter((p) => p !== "");
        for (const p of parts) atoms.push({ type: "text", value: p, st: t.st });
      }
    }
    let line = [];
    let lineW = 0;
    for (const atom of atoms) {
      const w = measure([atom]);
      const isSpace = atom.type === "text" && /^\s+$/.test(atom.value);
      if (isSpace) {
        if (line.length) {
          line.push(atom);
          lineW += w;
        }
        continue;
      }
      if (line.length && lineW + w > maxW) {
        pushLine(line);
        line = [];
        lineW = 0;
      }
      if (w > maxW) {
        for (const ch of Array.from(atom.value)) {
          const piece = { type: "text", value: ch, st: atom.st };
          const cw = measure([piece]);
          if (line.length && lineW + cw > maxW) {
            pushLine(line);
            line = [];
            lineW = 0;
          }
          line.push(piece);
          lineW += cw;
        }
      } else {
        line.push(atom);
        lineW += w;
      }
    }
    pushLine(line);
  }
  return out;
}

/** Collapse internal whitespace of a text token (WhatsApp collapses runs). */
function collapseSpaces(value, st) {
  return st && st.m ? value : value.replace(/\s+/g, " ");
}

// ── avatar ───────────────────────────────────────────────────────────────────
async function loadAvatarImage(sock, jid) {
  try {
    const { fetchPfp } = require("./pfpCache");
    const url = await fetchPfp(sock, jid);
    if (!url) return null;
    const res = await axios.get(url, { responseType: "arraybuffer", timeout: 6000 });
    if (!res.data) return null;
    return await loadImage(Buffer.from(res.data));
  } catch {
    return null;
  }
}

function drawCoverCircle(ctx, img, cx, cy, d) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  const iw = img.width || img.naturalWidth;
  const ih = img.height || img.naturalHeight;
  const scale = Math.max(d / iw, d / ih);
  const w = iw * scale;
  const h = ih * scale;
  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  ctx.restore();
}

// ── line painter (used for the name row AND body lines) ─────────────────────
async function paintLine(ctx, tokens, x, yBaseline, fontSize, bold, color) {
  const emojiS = fontSize * EMOJI_SCALE;
  let cx = x;
  for (const t of tokens) {
    if (t.type === "emoji") {
      const img = await fetchEmojiImage(t.value);
      if (img) {
        const dy = yBaseline - fontSize * 0.92;
        ctx.drawImage(img, Math.round(cx), Math.round(dy), emojiS, emojiS);
      }
      cx += emojiS;
    } else {
      const st = bold ? { ...(t.st || {}), hd: true } : t.st;
      const v = collapseSpaces(t.value, t.st);
      const startX = cx;
      for (const r of runsOf(v, st, fontSize)) {
        ctx.font = r.font;
        ctx.fillStyle = (t.st && t.st.c) || color;
        ctx.fillText(r.text, cx, yBaseline);
        cx += ctx.measureText(r.text).width;
      }
      if (t.st && t.st.s && cx > startX) {
        ctx.save();
        ctx.strokeStyle = (t.st && t.st.c) || color;
        ctx.lineWidth = Math.max(1.5, fontSize / 14);
        ctx.beginPath();
        ctx.moveTo(startX, yBaseline - fontSize * 0.3);
        ctx.lineTo(cx, yBaseline - fontSize * 0.3);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
  return cx;
}

// ── main render ─────────────────────────────────────────────────�
/**
 * @param {object} opts
 * @param {string} opts.text    quoted message text (already extracted)
 * @param {string} opts.name    author display name
 * @param {string|null} opts.jid quoted author JID (name-color + pfp seed)
 * @param {object|null} opts.sock  Baileys socket (for pfp fetch; null OK)
 * @param {boolean} [opts.dark] dark bubble variant
 * @param {object} [opts.mentions] map of digits -> display name for @tags
 * @param {boolean} [opts.viewOnce] draw the view-once badge
 * @param {number} [opts.time] message time (ms) for the bubble footer
 * @returns {Promise<Buffer>} PNG buffer 512×512 (transparent bg)
 */
async function renderQuoteSticker(opts) {
  _safeMode = false;
  try {
    const buf = await renderQuoteStickerInner(opts);
    if (buf && buf.length > 2000) return buf;
    throw new Error("empty render");
  } catch (e) {
    console.error("[quoteSticker] full render failed, retrying in safe mode:", e && e.message);
    _safeMode = true;
    try {
      return await renderQuoteStickerInner({ ...(opts || {}), mentions: null, reply: null });
    } finally {
      _safeMode = false;
    }
  }
}

async function renderQuoteStickerInner(opts) {
  const { text, name, jid, sock, dark = false, mentions = null, viewOnce = false, time = 0, background = null, reply = null } = opts || {};
  ensureFonts();

  const canvas = createCanvas(CANVAS, CANVAS);
  const ctx = canvas.getContext("2d");
  ctx.textBaseline = "alphabetic";
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, CANVAS, CANVAS);
  }

  const bubbleBg = dark ? BUBBLE_DARK : BUBBLE_LIGHT;
  const bodyColor = dark ? TEXT_DARK : TEXT_LIGHT;
  const nColor = nameColor(jid || name, dark);
  const footerColor = dark ? "#8696a0" : "#667781";
  const footer = !!(viewOnce || time);
  const FOOTER_H = footer ? 26 : 0;
  const replyMaxW = BUBBLE_MAX_W - BUBBLE_PAD_X * 2 - 16;
  let RS = 19;
  let REPLY_BLOCK = 0;
  let REPLY_EXTRA = 0;
  let replyNameTok = null;
  let replyLines = [];
  let replyColor = null;
  let replyInnerW = 0;
  let RLH = 0;
  if (reply) {
    const rName = normalizeGlyphs(String(reply.name || "User")).trim() || "User";
    const rTextRaw = applyMentions(String(reply.text || ""), reply.mentions || mentions) || "Message";
    replyColor = nameColor(reply.jid || rName, dark);
    const budget = Math.floor((CANVAS - MARGIN * 2 - BUBBLE_PAD_Y * 2 - NAME_H - NAME_GAP - FOOTER_H) * 0.5);
    for (const sz of [19, 17, 15, 13]) {
      RS = sz;
      RLH = Math.round(sz * 1.3);
      const m1 = makeMeasurer(ctx, sz, false);
      const all = wrapTokens(toStyledLines(rTextRaw.replace(/\r/g, ""), null, null), replyMaxW, m1);
      const maxL = Math.max(1, Math.floor((budget - 14 - RLH - 10) / RLH));
      replyLines = all.slice(0, maxL);
      if (all.length > maxL) replyLines[replyLines.length - 1] = [...replyLines[replyLines.length - 1], { type: "text", value: "…", st: NOSTYLE }];
      if (all.length <= maxL) break;
    }
    const mb = makeMeasurer(ctx, RS, true);
    const nameTokR = parseEmojiRuns(rName).map((t) => (t.type === "text" ? { ...t, st: NOSTYLE } : t));
    replyNameTok = mb(nameTokR) > replyMaxW ? nameTokR.slice(0, 1) : nameTokR;
    const mt = makeMeasurer(ctx, RS, false);
    replyInnerW = Math.max(mb(replyNameTok), ...replyLines.map((l) => mt(l))) + 18;
    REPLY_BLOCK = 12 + RLH + 4 + replyLines.length * RLH + 6;
    REPLY_EXTRA = REPLY_BLOCK + 10;
  }

  const H_BUDGET = CANVAS - MARGIN * 2 - BUBBLE_PAD_Y * 2 - NAME_H - NAME_GAP - FOOTER_H - REPLY_EXTRA;
  const STEPS = [28, 24, 21, 18, 15];
  let fontSize = STEPS[STEPS.length - 1];
  let lines = [];
  let truncated = false;

  const rawLines = toStyledLines(String(text || "").replace(/\r/g, ""), mentions, dark ? MENTION_DARK : MENTION_LIGHT).slice(0, 60);
  for (const size of STEPS) {
    fontSize = size;
    const lh = Math.round(size * 1.36);
    const maxLines = Math.max(1, Math.floor(H_BUDGET / lh));
    const measurer = makeMeasurer(ctx, size, false);
    const wrapped = wrapTokens(rawLines, BUBBLE_MAX_W - BUBBLE_PAD_X * 2, measurer);
    if (wrapped.length <= maxLines) {
      lines = wrapped;
      truncated = false;
      break;
    }
    lines = wrapped.slice(0, maxLines);
    truncated = true;
  }
  const lh = Math.round(fontSize * 1.36);
  if (truncated) {
    const last = lines[lines.length - 1];
    if (last) last.push({ type: "text", value: "…", st: NOSTYLE });
  }

  const nameSize = Math.max(20, Math.min(fontSize, 26));
  const nameText = normalizeGlyphs(String(name || "User")).trim() || "User";
  const nameTokens = parseEmojiRuns(nameText).map((t) => (t.type === "text" ? { ...t, st: NOSTYLE } : t));
  const nameMeasure = makeMeasurer(ctx, nameSize, true);
  const maxNameW = BUBBLE_MAX_W - BUBBLE_PAD_X * 2;
  let nameDisplay = nameTokens;
  if (nameMeasure(nameTokens) > maxNameW) {
    const disp = [];
    let w = 0;
    const ell = nameMeasure([{ type: "text", value: "…", st: NOSTYLE }]);
    for (const ch of Array.from(nameText)) {
      const piece = parseEmojiRuns(ch).map((t) => (t.type === "text" ? { ...t, st: NOSTYLE } : t));
      const cw = nameMeasure(piece);
      if (w + cw > maxNameW - ell) { disp.push({ type: "text", value: "…", st: NOSTYLE }); break; }
      disp.push(...piece);
      w += cw;
    }
    nameDisplay = disp;
  }
  const nameRowW = nameMeasure(nameDisplay);

  let footerText = "";
  if (time) {
    const d = new Date(time);
    footerText = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  }
  const FOOT_SIZE = 17;
  ctx.font = fontStr(FOOT_SIZE, false);
  const footTimeW = footerText ? ctx.measureText(footerText).width : 0;
  const BADGE_D = 18;
  const footW = footer ? (viewOnce ? BADGE_D + 8 : 0) + footTimeW : 0;

  const measureBody = makeMeasurer(ctx, fontSize, false);
  let contentW = 0;
  for (const ln of lines) contentW = Math.max(contentW, measureBody(ln));
  const innerW = Math.max(contentW, nameRowW, nameSize * 3, footW + 40, replyInnerW);
  const bubbleW = Math.min(BUBBLE_MAX_W, Math.round(innerW + BUBBLE_PAD_X * 2));
  const bubbleH = Math.round(BUBBLE_PAD_Y * 2 + NAME_H + NAME_GAP + lines.length * lh + FOOTER_H + REPLY_EXTRA);

  const totalH = bubbleH;
  const top = Math.max(MARGIN, Math.round((CANVAS - totalH) / 2));
  const bubbleX = MARGIN + AVATAR_D + AVATAR_GAP;
  const bubbleY = top;

  const avCx = MARGIN + AVATAR_D / 2;
  const avCy = top + 8 + AVATAR_D / 2;
  const avatarImg = jid ? await loadAvatarImage(sock, jid) : null;
  if (avatarImg) {
    drawCoverCircle(ctx, avatarImg, avCx, avCy, AVATAR_D);
  } else {
    ctx.save();
    ctx.beginPath();
    ctx.arc(avCx, avCy, AVATAR_D / 2, 0, Math.PI * 2);
    ctx.fillStyle = fallbackAvatarColor(jid || name);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = fontStr(Math.round(AVATAR_D * 0.42), true);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const initial = Array.from(nameText.trim())[0] || "?";
    ctx.fillText(initial.toUpperCase(), avCx, avCy + 2);
    ctx.restore();
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(bubbleX + RADIUS, bubbleY);
  ctx.arcTo(bubbleX + bubbleW, bubbleY, bubbleX + bubbleW, bubbleY + bubbleH, RADIUS);
  ctx.arcTo(bubbleX + bubbleW, bubbleY + bubbleH, bubbleX, bubbleY + bubbleH, RADIUS);
  ctx.arcTo(bubbleX, bubbleY + bubbleH, bubbleX, bubbleY, RADIUS);
  ctx.arcTo(bubbleX, bubbleY, bubbleX + bubbleW, bubbleY, RADIUS);
  ctx.closePath();
  ctx.fillStyle = bubbleBg;
  if (!dark) {
    ctx.shadowColor = "rgba(0,0,0,0.18)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
  }
  ctx.fill();
  ctx.restore();

  const nameBaseline = bubbleY + BUBBLE_PAD_Y + nameSize * 0.86;
  await paintLine(ctx, nameDisplay, bubbleX + BUBBLE_PAD_X, nameBaseline, nameSize, true, nColor);

  if (reply) {
    const rx = bubbleX + BUBBLE_PAD_X;
    const ry = bubbleY + BUBBLE_PAD_Y + NAME_H + NAME_GAP - 4;
    const rw = bubbleW - BUBBLE_PAD_X * 2;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(rx + 8, ry);
    ctx.arcTo(rx + rw, ry, rx + rw, ry + REPLY_BLOCK, 8);
    ctx.arcTo(rx + rw, ry + REPLY_BLOCK, rx, ry + REPLY_BLOCK, 8);
    ctx.arcTo(rx, ry + REPLY_BLOCK, rx, ry, 8);
    ctx.arcTo(rx, ry, rx + rw, ry, 8);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = dark ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(rx, ry, rw, REPLY_BLOCK);
    ctx.fillStyle = replyColor;
    ctx.fillRect(rx, ry, 5, REPLY_BLOCK);
    ctx.restore();
    await paintLine(ctx, replyNameTok, rx + 15, ry + 12 + RS * 0.86, RS, true, replyColor);
    let ly = ry + 12 + RLH + 4 + RS * 0.86;
    for (const ln of replyLines) {
      await paintLine(ctx, ln, rx + 15, ly, RS, false, dark ? "#c8d1d6" : "#3b4a54");
      ly += RLH;
    }
  }

  let y = bubbleY + BUBBLE_PAD_Y + NAME_H + NAME_GAP + REPLY_EXTRA + fontSize * 0.86;
  for (const ln of lines) {
    await paintLine(ctx, ln, bubbleX + BUBBLE_PAD_X, y, fontSize, false, bodyColor);
    y += lh;
  }

  if (footer) {
    const fy = bubbleY + bubbleH - BUBBLE_PAD_Y * 0.6;
    const rightX = bubbleX + bubbleW - BUBBLE_PAD_X * 0.8;
    ctx.fillStyle = footerColor;
    ctx.font = fontStr(FOOT_SIZE, false);
    if (footerText) ctx.fillText(footerText, rightX - footTimeW, fy);
    if (viewOnce) {
      const bx = rightX - (footerText ? footTimeW + 8 : 0) - BADGE_D / 2;
      const by = fy - FOOT_SIZE * 0.36;
      ctx.save();
      ctx.strokeStyle = footerColor;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([3, 2.2]);
      ctx.beginPath();
      ctx.arc(bx, by, BADGE_D / 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = footerColor;
      ctx.font = fontStr(13, true);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("1", bx, by + 1);
      ctx.restore();
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
    }
  }

  return canvas.toBuffer("image/png");
}

module.exports = { renderQuoteSticker, parseEmojiRuns, wrapTokens, emojiCodepoints, parseStyled, normalizeGlyphs, ensureFonts, fetchEmojiImage, runsOf };
