'use strict';
const { rngFrom } = require('./rng');

const DISCIPLINES = ['ELEMENTAL', 'DESTRUCTION', 'MARTIAL', 'DEFENSE', 'SUPPORT', 'SHADOW', 'ARCANE', 'TRANSFORM'];

const GEOMETRIES = [
  { id: 'sphere', noun: 'Orb', w: 20, aff: { ARCANE: 0.35, SUPPORT: 0.3, DEFENSE: 0.1 } },
  { id: 'pyramid', noun: 'Pyramid', w: 16, aff: { DESTRUCTION: 0.4, MARTIAL: 0.3, SHADOW: 0.1 } },
  { id: 'octahedron', noun: 'Octahedron', w: 14, aff: { ELEMENTAL: 0.4, DEFENSE: 0.25, ARCANE: 0.1 } },
  { id: 'icosahedron', noun: 'Icosahedron', w: 11, aff: { ARCANE: 0.4, DEFENSE: 0.25, SUPPORT: 0.1 } },
  { id: 'crystal', noun: 'Crystal', w: 17, aff: { ELEMENTAL: 0.35, SUPPORT: 0.25, DESTRUCTION: 0.1 } },
  { id: 'twinned', noun: 'Twin Spire', w: 12, aff: { TRANSFORM: 0.35, MARTIAL: 0.2, ARCANE: 0.15 } },
  { id: 'shards', noun: 'Shard Cluster', w: 10, aff: { TRANSFORM: 0.4, SHADOW: 0.3, DESTRUCTION: 0.15 } },
];

const MATERIALS = [
  { id: 'crystal', adj: 'Crystal', w: 24, aff: { ELEMENTAL: 0.3, ARCANE: 0.25, SUPPORT: 0.15 } },
  { id: 'obsidian', adj: 'Obsidian', w: 20, aff: { SHADOW: 0.4, DESTRUCTION: 0.25 } },
  { id: 'aurum', adj: 'Aurum', w: 14, aff: { DEFENSE: 0.3, SUPPORT: 0.25, MARTIAL: 0.15 } },
  { id: 'argent', adj: 'Argent', w: 16, aff: { MARTIAL: 0.3, DEFENSE: 0.25, ARCANE: 0.1 } },
  { id: 'ethereal', adj: 'Ethereal', w: 18, aff: { TRANSFORM: 0.3, SUPPORT: 0.2, ARCANE: 0.2 } },
  { id: 'voidglass', adj: 'Voidglass', w: 5, aff: { SHADOW: 0.35, TRANSFORM: 0.3, ARCANE: 0.25 } },
];

const SCHEMES = [
  { id: 'analogous', w: 30, off: () => 28 },
  { id: 'complement', w: 26, off: () => 180 },
  { id: 'triad', w: 20, off: () => 120 },
  { id: 'split', w: 18, off: () => 150 },
  { id: 'mono', w: 6, off: () => 8 },
];

const RING_STYLES = [
  { id: 'band', w: 34 },
  { id: 'segmented', w: 26 },
  { id: 'twin', w: 18 },
  { id: 'thin', w: 14 },
  { id: 'broken', w: 8 },
];

const ENERGY_STYLES = [
  { id: 'steady', w: 28, aff: { SUPPORT: 0.15, DEFENSE: 0.1 } },
  { id: 'pulse', w: 26, aff: { ARCANE: 0.15, ELEMENTAL: 0.1 } },
  { id: 'surge', w: 18, aff: { DESTRUCTION: 0.2, MARTIAL: 0.1 } },
  { id: 'flicker', w: 14, aff: { SHADOW: 0.2, TRANSFORM: 0.1 } },
  { id: 'vortex', w: 14, aff: { ELEMENTAL: 0.2, TRANSFORM: 0.15 } },
];

const GLYPH_SCRIPTS = [
  { id: 'angular', w: 40 },
  { id: 'curved', w: 30 },
  { id: 'runic', w: 30 },
];

const ELEMENTS = [
  { max: 18, id: 'FLAME', aff: { DESTRUCTION: 0.3, ELEMENTAL: 0.25 } },
  { max: 44, id: 'EMBER', aff: { MARTIAL: 0.25, DESTRUCTION: 0.2 } },
  { max: 68, id: 'RADIANT', aff: { SUPPORT: 0.3, DEFENSE: 0.15 } },
  { max: 160, id: 'VERDANT', aff: { ELEMENTAL: 0.3, SUPPORT: 0.2 } },
  { max: 205, id: 'TIDE', aff: { ELEMENTAL: 0.25, DEFENSE: 0.25 } },
  { max: 255, id: 'STORM', aff: { ELEMENTAL: 0.2, ARCANE: 0.25 } },
  { max: 292, id: 'ARCANE', aff: { ARCANE: 0.3, TRANSFORM: 0.2 } },
  { max: 330, id: 'UMBRAL', aff: { SHADOW: 0.35, TRANSFORM: 0.15 } },
  { max: 361, id: 'FLAME', aff: { DESTRUCTION: 0.3, ELEMENTAL: 0.25 } },
];

const DISC_BIAS = { ELEMENTAL: 0.108, DESTRUCTION: -0.05, MARTIAL: -0.096, DEFENSE: -0.044, SUPPORT: 0.03, SHADOW: -0.067, ARCANE: 0.124, TRANSFORM: -0.005 };

const RARITY_TIERS = [
  { id: 'common', label: 'Common', min: 0 },
  { id: 'uncommon', label: 'Uncommon', min: 11.27 },
  { id: 'rare', label: 'Rare', min: 12.27 },
  { id: 'epic', label: 'Epic', min: 13.17 },
  { id: 'mythic', label: 'Mythic', min: 14.15 },
];

function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

function elementOf(hue) {
  const h = ((hue % 360) + 360) % 360;
  for (const e of ELEMENTS) if (h < e.max) return e;
  return ELEMENTS[0];
}

function makeGlyphAlphabet(seed, script) {
  const r = rngFrom(seed, 'glyphs');
  const out = [];
  for (let g = 0; g < 14; g++) {
    const strokes = [];
    const n = r.int(2, 5);
    const mirror = r.chance(0.55);
    const cols = script === 'curved' ? 3 : 4;
    const rows = 5;
    const pt = () => [r.int(0, cols) / cols * 2 - 1, r.int(0, rows) / rows * 2 - 1];
    for (let i = 0; i < n; i++) {
      const a = pt();
      let b = pt();
      if (a[0] === b[0] && a[1] === b[1]) b = [-a[0] || 0.66, -a[1] || 0.66];
      const kind = script === 'curved' ? (r.chance(0.7) ? 'arc' : 'line') : script === 'runic' ? (r.chance(0.25) ? 'dot' : 'line') : 'line';
      strokes.push({ kind, a, b, bend: r.range(-0.9, 0.9) });
      if (mirror) strokes.push({ kind, a: [-a[0], a[1]], b: [-b[0], b[1]], bend: -r.range(-0.9, 0.9) });
    }
    if (script === 'runic') strokes.push({ kind: 'line', a: [0, -1], b: [0, 1], bend: 0 });
    out.push(strokes);
  }
  return out;
}

function generateRing(r, i, total, style, scale) {
  const radius = (0.95 + i * 0.42) * scale;
  const speedMag = r.pick([1, 1, 1, 2]);
  const ringStyle = i === 0 ? r.pick(['band', 'band', 'twin', 'thin']) : style;
  const pieces = ringStyle === 'segmented' ? r.int(3, 6) : ringStyle === 'broken' ? r.int(2, 4) : 0;
  return {
    radius,
    halfWidth: ringStyle === 'thin' ? r.range(0.06, 0.09) : r.range(0.15, 0.23) * (1 + (i % 2) * 0.12),
    tilt: [r.range(0, Math.PI), r.range(0, Math.PI), r.range(0, Math.PI)],
    speed: speedMag * r.sign(),
    phase: r.range(0, Math.PI * 2),
    style: ringStyle,
    pieces,
    gapFrac: ringStyle === 'broken' ? r.range(0.18, 0.38) : r.range(0.05, 0.14),
    ecc: r.chance(0.25) ? r.range(0.08, 0.2) : 0,
    glyphCount: r.int(7, 12) + (i === total - 1 ? 2 : 0),
    glyphSize: r.range(0.78, 1.1),
    pattern: r.pick(['repeat', 'alternate', 'mirror', 'scatter']),
    glyphSet: r.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]).slice(0, r.int(3, 6)),
  };
}

function generateCore(seed) {
  const g = rngFrom(seed, 'geometry');
  const m = rngFrom(seed, 'material');
  const c = rngFrom(seed, 'color');
  const o = rngFrom(seed, 'orbit');
  const e = rngFrom(seed, 'energy');
  const s = rngFrom(seed, 'script');
  const j = rngFrom(seed, 'affinity');

  const geo = g.weighted(GEOMETRIES);
  const mat = m.weighted(MATERIALS);
  const scheme = c.weighted(SCHEMES);
  const energy = e.weighted(ENERGY_STYLES);
  const script = s.weighted(GLYPH_SCRIPTS);
  const ringStyle = o.weighted(RING_STYLES);

  const hue = c.range(0, 360);
  const hue2 = hue + scheme.item.off() * (c.chance(0.5) ? 1 : -1);
  const sat = c.range(62, 92);
  const palette = {
    hue,
    hue2,
    primary: hsl(hue, sat, 58),
    secondary: hsl(hue2, sat - 6, 62),
    deep: hsl(hue, sat - 20, 14),
    glow: hsl(hue + (hue2 - hue) * 0.35, 95, 72),
    scheme: scheme.item.id,
  };

  const ringCountPick = o.weighted([
    { n: 2, w: 16 }, { n: 3, w: 34 }, { n: 4, w: 30 }, { n: 5, w: 15 }, { n: 6, w: 5 },
  ]);
  const ringCount = ringCountPick.item.n;
  const rings = [];
  for (let i = 0; i < ringCount; i++) rings.push(generateRing(o, i, ringCount, ringStyle.item.id, 1));

  const asymmetric = o.chance(0.2);
  if (asymmetric) for (const rg of rings) rg.ecc = Math.max(rg.ecc, o.range(0.1, 0.25));

  const element = elementOf(hue);

  const weights = {};
  for (const d of DISCIPLINES) weights[d] = 1 + j.range(-0.12, 0.12);
  const add = (map, k = 1) => { for (const [d, v] of Object.entries(map || {})) weights[d] += v * k; };
  add(geo.item.aff);
  add(mat.item.aff);
  add(element.aff);
  add(energy.item.aff);
  if (ringCount >= 5) add({ ARCANE: 0.25 });
  if (ringCount <= 2) add({ MARTIAL: 0.2, DESTRUCTION: 0.1 });
  if (asymmetric) add({ TRANSFORM: 0.25 });
  if (ringStyle.item.id === 'segmented') add({ TRANSFORM: 0.1, SHADOW: 0.1 });
  if (ringStyle.item.id === 'twin') add({ DEFENSE: 0.15 });

  for (const d of DISCIPLINES) weights[d] -= DISC_BIAS[d];
  const ranked = Object.entries(weights).sort((a, b) => b[1] - a[1]);
  const lo = ranked[ranked.length - 1][1];
  const hi = ranked[0][1];
  const span = Math.max(0.0001, hi - lo);
  const norm = {};
  for (const [d, v] of ranked) norm[d] = Math.round((0.7 + ((v - lo) / span) * 0.9) * 100) / 100;

  const info =
    -Math.log(geo.p) - Math.log(mat.p) - Math.log(scheme.p) - Math.log(energy.p) -
    Math.log(script.p) - Math.log(ringStyle.p) - Math.log(ringCountPick.p) + (asymmetric ? 1.6 : 0.22);
  let rarity = RARITY_TIERS[0];
  for (const t of RARITY_TIERS) if (info >= t.min) rarity = t;

  const name = `${mat.item.adj} ${geo.item.noun} of ${element.id.charAt(0) + element.id.slice(1).toLowerCase()}`;

  return {
    v: 1,
    seed: String(seed),
    name,
    geometry: geo.item.id,
    material: mat.item.id,
    palette,
    element: element.id,
    energy: energy.item.id,
    script: script.item.id,
    alphabet: makeGlyphAlphabet(seed, script.item.id),
    rings,
    asymmetric,
    affinity: {
      weights: norm,
      primary: ranked[0][0],
      secondary: ranked[1][0],
      lowest: ranked[ranked.length - 1][0],
    },
    rarity: rarity.id,
    rarityLabel: rarity.label,
    rarityScore: Math.round(info * 100) / 100,
  };
}

module.exports = { generateCore, generateRing, DISC_BIAS, DISCIPLINES, GEOMETRIES, MATERIALS, RARITY_TIERS, hsl, elementOf };
