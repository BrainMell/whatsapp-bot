'use strict';
// ── structure backdrops: the owner's generated art as the MAIN background of the base cards ─────────────
// shop · medbay (hospital) · alchemy (brewing) · blacksmith (forging + repairs) · hunting grounds.
// The art is painted once in daylight (alchemy is painted at night); the game's day/night cycle is worn on
// top of it per phase: windows/sky are repainted (dawn peach → day blue → golden → dusk violet → night stars + moon),
// the scene gets shared/dayNight.grade(), and the lamps/forge/cauldron/campfire bloom through the dark.
// Cards then draw their own ledger / banner / panel on top, exactly as before.
//
//   paint(ctx, W, H, type, { phase, activity }) → Promise
//   hasBackdrop(type)

const path = require('path');
const { createCanvas, loadImage } = require('canvas');
const dn = require('../shared/dayNight');

const DIR = path.join(__dirname, '..', '..', '..', 'rpgasset', 'structure_bg');

// Phase sky gradients (top → bottom) and foliage multipliers for what is seen through windows
const SKY = {
    day:    { top: [110, 180, 230], bot: [190, 225, 245], cloud: [255, 255, 255], ca: 0.55, fol: [1, 1, 1] },
    dawn:   { top: [140, 170, 215], bot: [250, 200, 170], cloud: [255, 226, 205], ca: 0.55, fol: [0.78, 0.80, 0.92] },
    golden: { top: [120, 165, 215], bot: [255, 196, 120], cloud: [255, 214, 160], ca: 0.50, fol: [1.0, 0.85, 0.62] },
    dusk:   { top: [52, 52, 110],   bot: [236, 128, 92],  cloud: [255, 170, 140], ca: 0.40, fol: [0.42, 0.38, 0.52] },
    night:  { top: [8, 14, 40],     bot: [30, 44, 96],    cloud: [70, 84, 140],   ca: 0.50, fol: [0.12, 0.17, 0.32] },
};

// glow strength per phase for lamps (always-on sources use `base` instead)
const LAMP = { day: 0, dawn: 0.25, golden: 0.2, dusk: 0.75, night: 1 };

const SPEC = {
    shop: {
        file: 'shop.jpg', base: 'day',
        windows: [{ x: 58, y: 84, w: 180, h: 222 }],
        moon: { x: 190, y: 124, r: 17 },
        lights: [
            { x: 118, y: 78, r: 100, c: '#9be8b0', a: 0.34 }, { x: 181, y: 76, r: 100, c: '#ffe27a', a: 0.36 },
            { x: 243, y: 78, r: 100, c: '#9be8b0', a: 0.34 }, { x: 306, y: 76, r: 100, c: '#9be8b0', a: 0.34 },
            { x: 368, y: 78, r: 100, c: '#ffe27a', a: 0.36 },
            { x: 585, y: 440, r: 230, c: '#ffcf7a', a: 0.16, core: false },
            { x: 946, y: 418, r: 46, c: '#ff7a6a', a: 0.26 }, { x: 980, y: 428, r: 40, c: '#7ab8ff', a: 0.24 }, { x: 1012, y: 418, r: 40, c: '#7aff9a', a: 0.24 },
        ],
    },
    medbay: {
        file: 'medbay.jpg', base: 'day',
        windows: [{ x: 476, y: 80, w: 208, h: 220 }],
        moon: { x: 640, y: 138, r: 18 },
        lights: [
            { x: 396, y: 432, r: 46, c: '#ff7a6a', a: 0.26 }, { x: 439, y: 432, r: 44, c: '#7aff9a', a: 0.26 }, { x: 480, y: 432, r: 46, c: '#7ab8ff', a: 0.26 },
            { x: 590, y: 470, r: 260, c: '#ffd9a0', a: 0.14, core: false },
            { x: 578, y: 330, r: 270, c: '#9bb8ff', a: 0.20, core: false, moonOnly: true },
            { x: 580, y: 560, r: 250, c: '#9bb8ff', a: 0.12, core: false, moonOnly: true },
            { x: 810, y: 160, r: 90, c: '#7aff9a', a: 0.14, core: false },
        ],
    },
    alchemy: {
        // painted at NIGHT: daylight is lifted on, the moon window becomes a day sky
        file: 'alchemy.jpg', base: 'night',
        circleWindow: { x: 947, y: 152, r: 77 },
        lift: { day: 0.24, dawn: 0.16, golden: 0.15, dusk: 0.05, night: 0 },
        lights: [
            { x: 761, y: 352, r: 85, c: '#ffd27a', a: 0.42, lamp: true },
            { x: 795, y: 405, r: 115, c: '#7dff8a', a: 0.34, base: 0.24, hole: 0.2 },
            { x: 583, y: 515, r: 200, c: '#6dff6a', a: 0.36, base: 0.24, hole: 0.16 },
            { x: 738, y: 285, r: 95, c: '#52e8ff', a: 0.34, base: 0.22 },
            { x: 947, y: 152, r: 160, c: '#8fa8ff', a: 0.22, moonOnly: true },
            { x: 320, y: 300, r: 210, c: '#b080ff', a: 0.09, base: 0.06, core: false },
        ],
    },
    blacksmith: {
        // the forge lights this room whatever the hour: the grade only half-applies, the fire stays hot
        file: 'blacksmith.jpg', base: 'day', gradeMix: 0.5, cropTop: 215,
        lights: [
            { x: 512, y: 372, r: 310, c: '#ff8a2e', a: 0.55, base: 0.36, hole: 0.12 },
            { x: 512, y: 520, r: 350, c: '#ff6a1a', a: 0.22, base: 0.12, core: false },
            { x: 505, y: 548, r: 130, c: '#ffb35a', a: 0.22, base: 0.10, core: false },
            { x: 860, y: 370, r: 160, c: '#ff9a4a', a: 0.12, base: 0.05, core: false },
        ],
    },
    hunting: {
        file: 'hunting.jpg', base: 'day', cropTop: 75, gradeMix: 0.72,
        sky: { x: 0, y: 0, w: 1024, h: 210 },
        moon: { x: 520, y: 150, r: 24 },
        fireflies: true,
        lights: [
            { x: 762, y: 536, r: 170, c: '#ff9a3a', a: 0.62, base: 0.14, hole: 0.10 },
            { x: 764, y: 540, r: 70, c: '#ffd27a', a: 0.40, base: 0.08, hole: 0.2 },
            { x: 872, y: 452, r: 150, c: '#ffb060', a: 0.18, hole: 0.22 },
        ],
    },
};

// ── pixel classification (done once per type) ──
const lumOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
function classify(r, g, b, mode) {
    const L = lumOf(r, g, b);
    if (mode === 'circle') return (b > r + 18 || (r > 165 && g > 165 && b > 140)) ? 1 : 0;        // blue glass or the cream moon
    if (mode === 'sky') return (b > r + 25 && b > 150 && g > 140) ? 1 : 0;
    if (L > 115 && b >= r - 6 && g <= b + 20) return L > 205 ? 3 : 1;                            // sky (3 = cloud)
    if (g > r + 6 && g > b + 6 && L > 60) return 2;                                              // foliage
    return 0;
}

const _cache = new Map();
async function load(type) {
    if (_cache.has(type)) return _cache.get(type);
    const spec = SPEC[type];
    const img = await loadImage(path.join(DIR, spec.file));
    const w = img.width, h = img.height;
    const base = createCanvas(w, h); base.getContext('2d').drawImage(img, 0, 0);
    const px = base.getContext('2d').getImageData(0, 0, w, h).data;
    // per-window pixel classes (Uint8 per region pixel)
    const regions = [];
    const add = (rg, mode, inside) => {
        const cls = new Uint8Array(rg.w * rg.h);
        for (let y = 0; y < rg.h; y++) for (let x = 0; x < rg.w; x++) {
            const gx = rg.x + x, gy = rg.y + y;
            if (gx < 0 || gy < 0 || gx >= w || gy >= h) continue;
            if (inside && !inside(gx, gy)) continue;
            const p = (gy * w + gx) * 4;
            cls[y * rg.w + x] = classify(px[p], px[p + 1], px[p + 2], mode);
        }
        regions.push({ ...rg, cls, mode, px: null });
    };
    for (const wd of spec.windows || []) add(wd, 'win');
    if (spec.sky) add(spec.sky, 'sky');
    if (spec.circleWindow) {
        const c = spec.circleWindow;
        add({ x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 }, 'circle', (gx, gy) => (gx - c.x) ** 2 + (gy - c.y) ** 2 <= c.r * c.r);
    }
    const rec = { img: base, w, h, regions, px };
    _cache.set(type, rec);
    return rec;
}

function hasBackdrop(type) { return !!SPEC[type]; }

function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const lerp = (a, b, t) => a + (b - a) * t;

// repaint the glass / sky for a phase on a transparent layer the size of the art
function skyLayer(rec, spec, phase) {
    const S = SKY[phase] || SKY.day;
    const layer = createCanvas(rec.w, rec.h), lc = layer.getContext('2d');
    const out = lc.getImageData(0, 0, rec.w, rec.h), d = out.data;
    const maskPts = [];
    for (const rg of rec.regions) {
        for (let y = 0; y < rg.h; y++) for (let x = 0; x < rg.w; x++) {
            const c = rg.cls[y * rg.w + x]; if (!c) continue;
            const gx = rg.x + x, gy = rg.y + y, p = (gy * rec.w + gx) * 4;
            const t = rg.h > 1 ? y / (rg.h - 1) : 0;
            const sr = lerp(S.top[0], S.bot[0], t), sg = lerp(S.top[1], S.bot[1], t), sb = lerp(S.top[2], S.bot[2], t);
            let r, g, b;
            if (c === 2) {                                   // foliage seen through a window
                r = rec.px[p] * S.fol[0]; g = rec.px[p + 1] * S.fol[1]; b = rec.px[p + 2] * S.fol[2];
            } else if (c === 3) {                            // cloud
                r = lerp(sr, S.cloud[0], S.ca); g = lerp(sg, S.cloud[1], S.ca); b = lerp(sb, S.cloud[2], S.ca);
            } else { r = sr; g = sg; b = sb; maskPts.push(gx, gy); }
            d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255;
        }
    }
    lc.putImageData(out, 0, 0);
    // stars + moon, clipped to the painted glass (source-atop only draws where the layer already has alpha)
    if ((phase === 'night' || phase === 'dusk') && maskPts.length) {
        const rnd = mulberry(1337 + rec.w);
        lc.save(); lc.globalCompositeOperation = 'source-atop';
        const n = phase === 'night' ? Math.min(160, Math.round(maskPts.length / 520)) : Math.min(40, Math.round(maskPts.length / 1800));
        for (let i = 0; i < n; i++) {
            const k = Math.floor(rnd() * (maskPts.length / 2)) * 2;
            lc.globalAlpha = 0.55 + rnd() * 0.45; lc.fillStyle = '#e8eeff';
            const s = rnd() < 0.2 ? 2 : 1; lc.fillRect(maskPts[k], maskPts[k + 1], s, s);
        }
        if (spec.moon && phase === 'night') {
            const m = spec.moon;
            lc.globalAlpha = 0.5; const gl = lc.createRadialGradient(m.x, m.y, m.r * 0.3, m.x, m.y, m.r * 2.6);
            gl.addColorStop(0, 'rgba(210,225,255,0.7)'); gl.addColorStop(1, 'rgba(210,225,255,0)');
            lc.fillStyle = gl; lc.fillRect(m.x - m.r * 3, m.y - m.r * 3, m.r * 6, m.r * 6);
            const mc = createCanvas(Math.ceil(m.r * 3), Math.ceil(m.r * 3)), mx = mc.getContext('2d');
            mx.fillStyle = '#f2efd9'; mx.beginPath(); mx.arc(m.r * 1.5, m.r * 1.5, m.r, 0, Math.PI * 2); mx.fill();
            mx.globalCompositeOperation = 'destination-out';
            mx.beginPath(); mx.arc(m.r * 1.5 + m.r * 0.5, m.r * 1.5 - m.r * 0.18, m.r * 0.86, 0, Math.PI * 2); mx.fill();
            lc.globalAlpha = 1; lc.drawImage(mc, m.x - m.r * 1.5, m.y - m.r * 1.5);
        }
        lc.restore();
    }
    return layer;
}

// glow that leaves the source's own centre alone (a flame is already bright - adding light there bleaches it to a white disc)
function bloom(c, x, y, r, color, a, hole) {
    const m = /^#?([0-9a-f]{6})$/i.exec(color), n = m ? parseInt(m[1], 16) : 0xffcf7a;
    const rgb = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    c.save(); c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(hole, `rgba(${rgb},0)`);
    g.addColorStop(Math.min(0.9, hole + 0.28), `rgba(${rgb},${Math.min(1, a)})`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.restore();
}

function lightAlpha(L, phase, hasMoon) {
    if (L.moonOnly) return phase === 'night' ? L.a : phase === 'dusk' ? L.a * 0.35 : 0;
    const lamp = LAMP[phase] || 0;
    const base = L.base != null ? L.base : 0;
    return Math.max(base, L.a * lamp);
}

async function paint(ctx, W, H, type, o = {}) {
    const spec = SPEC[type]; if (!spec) return false;
    const phase = SKY[o.phase] ? o.phase : 'day';
    const rec = await load(type);
    const sc = createCanvas(rec.w, rec.h), c = sc.getContext('2d');
    c.drawImage(rec.img, 0, 0);

    // 1) day-lift for art painted at night (alchemy)
    if (spec.lift) {
        const k = spec.lift[phase] || 0;
        if (k > 0) {
            c.save(); c.globalCompositeOperation = 'screen'; c.globalAlpha = k;
            c.fillStyle = phase === 'golden' ? '#ffd9a0' : phase === 'dawn' ? '#ffe3cf' : '#fff1d6'; c.fillRect(0, 0, rec.w, rec.h);
            c.globalCompositeOperation = 'overlay'; c.globalAlpha = k * 0.8; c.fillStyle = '#d8e8ff'; c.fillRect(0, 0, rec.w, rec.h);
            c.restore();
        }
    }
    // 2) the day/night grade (day-painted art only). gradeMix < 1 keeps rooms lit by their own fire from going dark.
    if (spec.base === 'day' && phase !== 'day') {
        if (spec.gradeMix != null && spec.gradeMix < 1) {
            const g = createCanvas(rec.w, rec.h), gc = g.getContext('2d');
            gc.drawImage(sc, 0, 0); dn.grade(gc, rec.w, rec.h, phase);
            c.save(); c.globalAlpha = spec.gradeMix; c.drawImage(g, 0, 0); c.restore();
        } else dn.grade(c, rec.w, rec.h, phase);
    }
    // 3) windows / sky for the hour
    const needSky = rec.regions.length && (spec.base === 'day' ? phase !== 'day' : phase !== 'night');
    if (needSky) c.drawImage(skyLayer(rec, spec, spec.base === 'night' && phase === 'day' ? 'day' : phase), 0, 0);
    // 4) light sources
    for (const L of spec.lights || []) {
        const a = lightAlpha(L, phase);
        if (a > 0.01 && L.hole != null) bloom(c, L.x, L.y, L.r, L.c, a, L.hole);
        else if (a > 0.01) dn.light(c, L.x, L.y, L.r, L.c, a, L.core !== false && a > (L.base || 0) + 0.06 && !L.noCore);
    }
    if (spec.fireflies && (phase === 'night' || phase === 'dusk')) {
        try { dn.fireflies(c, rec.w, rec.h, 0.37, 11, phase === 'night' ? 12 : 6, { x: 0, y: rec.h * 0.35, w: rec.w, h: rec.h * 0.55 }); } catch (e) { /* cosmetic */ }
    }
    // 5) what is happening here right now
    activityFx(c, rec, type, o.activity || '', phase);

    // 6) cover-fit onto the card (the bottom ~250px is the info panel, so cropTop keeps the action above it)
    const s = Math.max(W / rec.w, H / rec.h), dw = rec.w * s, dh = rec.h * s;
    const ox = (W - dw) / 2, oy = Math.max(H - dh, Math.min(0, -(spec.cropTop || 0) * s));
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(sc, ox, oy, dw, dh); ctx.restore();
    return true;
}

function activityFx(c, rec, type, activity, phase) {
    const rnd = mulberry(7 + type.length * 131);
    c.save(); c.globalCompositeOperation = 'lighter';
    if (type === 'blacksmith' && (activity === 'forging' || activity === 'repair')) {
        dn.light(c, 505, 540, 150, '#ffa040', 0.40, false);
        for (let i = 0; i < 46; i++) {                       // sparks flying off the anvil
            const a = -Math.PI / 2 + (rnd() - 0.5) * 2.4, d = 20 + rnd() * 150;
            const x = 505 + Math.cos(a) * d * 0.9, y = 535 + Math.sin(a) * d;
            c.globalAlpha = 0.35 + rnd() * 0.6; c.fillStyle = rnd() < 0.5 ? '#ffd24a' : '#ff8a2e';
            const s = rnd() < 0.25 ? 3 : 2; c.fillRect(x, y, s, s);
        }
    } else if (type === 'alchemy' && activity === 'brewing') {
        dn.light(c, 583, 505, 170, '#7dff6a', 0.30, false);
        for (let i = 0; i < 16; i++) {                       // bubbles + steam over the cauldron
            const x = 520 + rnd() * 130, y = 440 + rnd() * 70, r = 3 + rnd() * 6;
            c.globalAlpha = 0.25 + rnd() * 0.4; c.fillStyle = '#b8ffb0'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
        }
    } else if (type === 'medbay' && activity === 'healing') {
        dn.light(c, 590, 420, 170, '#b8ffd8', 0.26, false);
        for (let i = 0; i < 14; i++) {                       // healing sparkles
            const x = 470 + rnd() * 240, y = 300 + rnd() * 140, s = 4 + rnd() * 5;
            c.globalAlpha = 0.4 + rnd() * 0.5; c.fillStyle = '#e8fff0';
            c.fillRect(x - s / 2, y - 1, s, 2); c.fillRect(x - 1, y - s / 2, 2, s);
        }
    }
    c.restore();
}

module.exports = { paint, hasBackdrop, SPEC };
