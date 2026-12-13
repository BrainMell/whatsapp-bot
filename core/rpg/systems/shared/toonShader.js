'use strict';
// ── shared cartoon (toon) shader ─────────────────────────────────────────
// Post-process for a baked canvas: flat colour bands (partial posterize so
// sprite detail survives), a saturation lift, optional warm tint, thin ink on
// strong edges (Sobel on luminance), optional halftone in the shadows, and
// - for maps - a heavy ink coast line with a pale foam line on the water side.
// Pure function of the canvas: toonShade(srcCanvas, createCanvas, opts) → canvas.
//
// Pick a look with PRESETS (name → opts) or set TOON_STYLE in the env /
// instance config; `resolve()` is the one place that reads the choice.

const PRESETS = {
    // the look shipped in the first world-atlas pass
    classic: { levels: 12, mix: 0.55, sat: 1.12, edge: 70, edgeMax: 0.42, edgeSpan: 260 },
    // thick comic outlines, fewer bands
    bold: { levels: 8, mix: 0.72, sat: 1.22, edge: 52, edgeMax: 0.62, edgeSpan: 190, ink: [14, 20, 34] },
    // hard 4-5 tone cel shading, minimal outline
    cel: { levels: 5, mix: 0.92, sat: 1.25, edge: 90, edgeMax: 0.3, edgeSpan: 300 },
    // soft picture-book: many bands, warm tint, whisper-light lines
    storybook: { levels: 16, mix: 0.42, sat: 1.08, edge: 84, edgeMax: 0.22, edgeSpan: 320, tint: [255, 236, 206, 0.09] },
    // comic-book: strong black ink + halftone dots in the shadows
    comic: { levels: 6, mix: 0.8, sat: 1.3, edge: 48, edgeMax: 0.78, edgeSpan: 170, ink: [8, 8, 14], halftone: 0.30 },
    // comic ink + cel bands: hard 5-tone cel shading, heavy black outlines, light halftone in the shadows
    comiccel: { levels: 5, mix: 0.9, sat: 1.28, edge: 52, edgeMax: 0.7, edgeSpan: 180, ink: [8, 8, 14], halftone: 0.2 },
    // pastel wash: lifted, slightly desaturated, light lines
    pastel: { levels: 10, mix: 0.5, sat: 0.92, edge: 80, edgeMax: 0.2, edgeSpan: 300, lift: 22, tint: [255, 245, 238, 0.06] },
};
const DEFAULT_STYLE = 'comiccel';   // owner pick (comic + cel); TOON_STYLE=<name> still overrides

function resolve(name) {
    const key = String(name || process.env.TOON_STYLE || DEFAULT_STYLE).toLowerCase();
    return { name: PRESETS[key] ? key : DEFAULT_STYLE, opts: PRESETS[key] || PRESETS[DEFAULT_STYLE] };
}

function toonShade(src, createCanvas, opts = {}) {
    const o = Object.assign({}, PRESETS[DEFAULT_STYLE], opts);
    const w = src.width, h = src.height;
    const img = src.getContext('2d').getImageData(0, 0, w, h);
    const d = img.data, N = w * h;
    const lum = new Float32Array(N);
    for (let i = 0, p = 0; i < N; i++, p += 4) lum[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    // edgeLum: what the Sobel pass reads. With o.edgeBlur > 0 it is a box-blurred copy, so 1-3px seams
    // (hex-tile joins, grass specks) stop registering as edges while sprite silhouettes still do.
    let edgeLum = lum;
    if (o.edgeBlur > 0) {
        const R = o.edgeBlur, tmp = new Float32Array(N); edgeLum = new Float32Array(N);
        for (let y = 0; y < h; y++) {
            let acc = 0; const row = y * w;
            for (let x = -R; x <= R; x++) acc += lum[row + Math.min(w - 1, Math.max(0, x))];
            for (let x = 0; x < w; x++) {
                tmp[row + x] = acc / (2 * R + 1);
                acc += lum[row + Math.min(w - 1, x + R + 1)] - lum[row + Math.max(0, x - R)];
            }
        }
        for (let x = 0; x < w; x++) {
            let acc = 0;
            for (let y = -R; y <= R; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
            for (let y = 0; y < h; y++) {
                edgeLum[y * w + x] = acc / (2 * R + 1);
                acc += tmp[Math.min(h - 1, y + R + 1) * w + x] - tmp[Math.max(0, y - R) * w + x];
            }
        }
    }

    // coast ink + water-side foam (maps only; scenes pass coast:false)
    let ink = null, foam = null;
    if (o.coast) {
        const sea = new Uint8Array(N);
        for (let i = 0, p = 0; i < N; i++, p += 4) sea[i] = (d[p + 2] > d[p] + 38 && d[p + 2] > 110) ? 1 : 0;
        ink = new Uint8Array(N); foam = new Uint8Array(N);
        const T = 2, F = 7;
        for (let y = F; y < h - F; y++) {
            for (let x = F; x < w - F; x++) {
                const i = y * w + x, s0 = sea[i];
                if (s0 !== sea[i + T] || s0 !== sea[i + T * w]) { ink[i] = 1; ink[i + 1] = 1; ink[i + w] = 1; ink[i + w + 1] = 1; }
                if (s0 && (!sea[i + F] || !sea[i - F] || !sea[i + F * w] || !sea[i - F * w])) foam[i] = 1;
            }
        }
    }
    const inkC = o.ink || [16, 28, 44];
    const q = (o.levels - 1) / 255, mix = o.mix, sat = o.sat, lift = o.lift || 0, tint = o.tint || null;
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const i = y * w + x, p = i * 4;
            let r = d[p], g = d[p + 1], b = d[p + 2];
            r = r * (1 - mix) + Math.round(r * q) / q * mix;
            g = g * (1 - mix) + Math.round(g * q) / q * mix;
            b = b * (1 - mix) + Math.round(b * q) / q * mix;
            const L = 0.299 * r + 0.587 * g + 0.114 * b;
            r = L + (r - L) * sat; g = L + (g - L) * sat; b = L + (b - L) * sat;
            if (lift) { r += lift; g += lift; b += lift; }
            if (tint) { const a = tint[3]; r += (tint[0] - r) * a; g += (tint[1] - g) * a; b += (tint[2] - b) * a; }
            // halftone dots in the darker areas
            if (o.halftone && L < 120) {
                const cx = (x % 6) - 3, cy = (y % 6) - 3;
                if (cx * cx + cy * cy < (1 - L / 120) * 7) { const k = o.halftone; r *= 1 - k; g *= 1 - k; b *= 1 - k; }
            }
            // ink on strong edges (Sobel on the source luminance)
            const gx = -edgeLum[i - w - 1] - 2 * edgeLum[i - 1] - edgeLum[i + w - 1] + edgeLum[i - w + 1] + 2 * edgeLum[i + 1] + edgeLum[i + w + 1];
            const gy = -edgeLum[i - w - 1] - 2 * edgeLum[i - w] - edgeLum[i - w + 1] + edgeLum[i + w - 1] + 2 * edgeLum[i + w] + edgeLum[i + w + 1];
            const m = Math.sqrt(gx * gx + gy * gy);
            if (m > o.edge) {
                const k = Math.min(o.edgeMax, (m - o.edge) / o.edgeSpan);
                r = r * (1 - k) + inkC[0] * k; g = g * (1 - k) + inkC[1] * k; b = b * (1 - k) + inkC[2] * k;
            }
            if (foam && foam[i] && !ink[i]) { r += (238 - r) * 0.30; g += (250 - g) * 0.30; b += (255 - b) * 0.30; }
            if (ink && ink[i]) { r = r * 0.12 + inkC[0] * 0.88; g = g * 0.12 + inkC[1] * 0.88; b = b * 0.12 + inkC[2] * 0.88; }
            d[p] = r < 0 ? 0 : r > 255 ? 255 : r; d[p + 1] = g < 0 ? 0 : g > 255 ? 255 : g; d[p + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
        }
    }
    const out = createCanvas(w, h);
    out.getContext('2d').putImageData(img, 0, 0);
    return out;
}

module.exports = { toonShade, PRESETS, DEFAULT_STYLE, resolve };
