'use strict';
const { createCanvas } = require('canvas');
const { rngFrom, xmur } = require('./rng');
const { generateRing, hsl } = require('./generator');
const { ringForDiscipline } = require('./sigils');

const TAU = Math.PI * 2;
const FOCAL = 6;
const LIGHT = (() => {
  const v = [-0.45, 0.6, 0.66];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const rotZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const app = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const scale3 = (c, k) => [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)];

function meshOf(parts) {
  const verts = [];
  const faces = [];
  for (const part of parts) {
    const base = verts.length;
    const off = part.offset || [0, 0, 0];
    const k = part.scale || 1;
    for (const v of part.verts) verts.push([v[0] * k + off[0], v[1] * k + off[1], v[2] * k + off[2]]);
    const center = [0, 0, 0];
    for (let i = 0; i < part.verts.length; i++) {
      const v = verts[base + i];
      center[0] += v[0]; center[1] += v[1]; center[2] += v[2];
    }
    center[0] /= part.verts.length; center[1] /= part.verts.length; center[2] /= part.verts.length;
    for (const f of part.faces) {
      const idx = f.map((i) => base + i);
      const n = cross(sub(verts[idx[1]], verts[idx[0]]), sub(verts[idx[2]], verts[idx[0]]));
      const fc = [0, 0, 0];
      for (const i of idx) { fc[0] += verts[i][0]; fc[1] += verts[i][1]; fc[2] += verts[i][2]; }
      fc[0] /= idx.length; fc[1] /= idx.length; fc[2] /= idx.length;
      if (dot(n, sub(fc, center)) < 0) idx.reverse();
      faces.push({ idx, bob: part.bob || 0 });
    }
  }
  return { verts, faces };
}

function geometryParts(core) {
  const r = rngFrom(core.seed, 'shape');
  const PHI = (1 + Math.sqrt(5)) / 2;
  switch (core.geometry) {
    case 'pyramid':
      return [{
        verts: [[-0.8, -0.7, -0.8], [0.8, -0.7, -0.8], [0.8, -0.7, 0.8], [-0.8, -0.7, 0.8], [0, 1.15, 0]],
        faces: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 1, 2, 3]],
        scale: 0.78,
      }];
    case 'octahedron':
      return [{
        verts: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
        faces: [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]],
        scale: 0.9,
      }];
    case 'icosahedron':
      return [{
        verts: [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]].map(norm),
        faces: [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]],
        scale: 0.92,
      }];
    case 'crystal': {
      const ring = [];
      const n = 6;
      for (let i = 0; i < n; i++) ring.push([Math.cos((i / n) * TAU) * 0.62, 0.12, Math.sin((i / n) * TAU) * 0.62]);
      const verts = [[0, 1.35, 0], [0, -1.2, 0], ...ring];
      const faces = [];
      for (let i = 0; i < n; i++) {
        faces.push([0, 2 + i, 2 + ((i + 1) % n)]);
        faces.push([1, 2 + ((i + 1) % n), 2 + i]);
      }
      return [{ verts, faces, scale: 0.82 }];
    }
    case 'twinned': {
      const tet = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
      const faces = [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]];
      return [
        { verts: tet, faces, scale: 0.62 },
        { verts: tet.map((v) => [-v[0], -v[1], -v[2]]), faces, scale: 0.62 },
      ];
    }
    case 'shards': {
      const parts = [];
      const count = r.int(5, 7);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + r.range(-0.3, 0.3);
        const h = r.range(-0.55, 0.55);
        const rad = r.range(0.35, 0.62);
        const s = r.range(0.2, 0.34);
        const kind = r.pick(['tet', 'oct']);
        const verts = kind === 'tet'
          ? [[1, 1.7, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]
          : [[1, 0, 0], [-1, 0, 0], [0, 1.6, 0], [0, -1.6, 0], [0, 0, 1], [0, 0, -1]];
        const faces = kind === 'tet'
          ? [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]]
          : [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]];
        parts.push({ verts, faces, scale: s, offset: [Math.cos(a) * rad, h, Math.sin(a) * rad], bob: r.range(0, TAU) });
      }
      return parts;
    }
    default:
      return null;
  }
}

function materialStyle(core) {
  const p = core.palette;
  switch (core.material) {
    case 'obsidian':
      return { kind: 'dark', base: [16, 14, 24], tint: p.primary, tintK: 0.16, edge: p.secondary, alpha: 1, glowEdges: 0.9, spec: 0.55 };
    case 'aurum':
      return { kind: 'metal', hue: 44, sat: 78, lo: 20, hi: 66, edge: [255, 236, 170], alpha: 1, glowEdges: 0.3, spec: 0.7 };
    case 'argent':
      return { kind: 'metal', hue: 212, sat: 14, lo: 22, hi: 74, edge: [235, 242, 255], alpha: 1, glowEdges: 0.3, spec: 0.8 };
    case 'ethereal':
      return { kind: 'energy', base: p.primary, edge: p.glow, alpha: 0.3, glowEdges: 1, spec: 0 };
    case 'voidglass':
      return { kind: 'dark', base: [6, 4, 12], tint: p.secondary, tintK: 0.08, edge: p.glow, alpha: 0.96, glowEdges: 1, spec: 0.3 };
    default:
      return { kind: 'glass', base: p.primary, edge: [255, 255, 255], alpha: 0.78, glowEdges: 0.5, spec: 0.4 };
  }
}

function shade(mat, core, ndl, flat) {
  const p = core.palette;
  const l = clamp(ndl, 0, 1);
  switch (mat.kind) {
    case 'metal': {
      const c = hsl(mat.hue, mat.sat, mat.lo + (mat.hi - mat.lo) * Math.pow(l, 0.8));
      return { fill: rgba(c, 1), stroke: rgba(mat.edge, 0.55 + mat.glowEdges * 0.2) };
    }
    case 'dark': {
      const c = mix(mat.base, mat.tint, mat.tintK * l);
      const sp = Math.pow(l, 6) * mat.spec;
      const cc = mix(c, [220, 225, 255], sp);
      return { fill: rgba(cc, mat.alpha), stroke: rgba(mat.edge, 0.55 + 0.35 * flat) };
    }
    case 'energy': {
      const c = mix(scale3(mat.base, 0.5), mat.edge, 0.3 + 0.5 * l);
      return { fill: rgba(c, mat.alpha + 0.12 * l), stroke: rgba(mat.edge, 0.9), add: true };
    }
    default: {
      const c = mix(scale3(p.primary, 0.35), mix(p.primary, [255, 255, 255], 0.55), Math.pow(l, 0.9));
      return { fill: rgba(c, mat.alpha), stroke: rgba([255, 255, 255], 0.35 + 0.4 * l) };
    }
  }
}

function buildBackground(core, size, trait) {
  const cv = createCanvas(size, size);
  const g = cv.getContext('2d');
  const p = core.palette;
  const deep = trait.ancient ? mix(p.deep, [30, 24, 20], 0.5) : p.deep;
  const grad = g.createRadialGradient(size / 2, size / 2, size * 0.04, size / 2, size / 2, size * 0.74);
  grad.addColorStop(0, rgba(mix(deep, [0, 0, 0], 0.15), 1));
  grad.addColorStop(0.55, rgba(mix(deep, [0, 0, 0], 0.62), 1));
  grad.addColorStop(1, 'rgba(2,2,6,1)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const r = rngFrom(core.seed, 'stars');
  for (let i = 0; i < 46; i++) {
    const x = r.range(0, size);
    const y = r.range(0, size);
    const a = r.range(0.12, 0.55);
    g.fillStyle = rgba(mix(p.secondary, [255, 255, 255], 0.6), a);
    g.fillRect(Math.round(x), Math.round(y), r.chance(0.2) ? 2 : 1, r.chance(0.2) ? 2 : 1);
  }
  return cv;
}

function glyphPoints(stroke, steps) {
  if (stroke.kind === 'dot') return [[stroke.a[0], stroke.a[1]], [stroke.a[0] + 0.02, stroke.a[1] + 0.02]];
  if (stroke.kind === 'arc') {
    const mx = (stroke.a[0] + stroke.b[0]) / 2;
    const my = (stroke.a[1] + stroke.b[1]) / 2;
    const dx = stroke.b[0] - stroke.a[0];
    const dy = stroke.b[1] - stroke.a[1];
    const cx = mx - dy * stroke.bend * 0.5;
    const cy = my + dx * stroke.bend * 0.5;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      pts.push([u * u * stroke.a[0] + 2 * u * t * cx + t * t * stroke.b[0], u * u * stroke.a[1] + 2 * u * t * cy + t * t * stroke.b[1]]);
    }
    return pts;
  }
  return [stroke.a, stroke.b];
}

function ringSpec(core, extraCount) {
  const rings = core.rings.map((r) => ({ ...r }));
  for (let k = 0; k < extraCount; k++) {
    const r = rngFrom(core.seed, 'evo' + k);
    const style = r.pick(['band', 'segmented', 'thin', 'twin']);
    const ring = generateRing(r, rings.length, rings.length + 1, style, 1);
    ring.evolved = true;
    rings.push(ring);
  }
  const n = rings.length;
  const r0 = 1.08;
  const r1 = n <= 4 ? 2.0 : 2.15;
  for (let i = 0; i < n; i++) rings[i].R = n === 1 ? r0 : r0 + (i * (r1 - r0)) / (n - 1);
  return rings;
}

function assignSigils(rings, sigils) {
  const slotMap = rings.map(() => new Map());
  const used = rings.map(() => 0);
  const orderFor = (count) => {
    const stride = count % 2 === 0 ? Math.max(3, Math.round(count * 0.382) | 1) : Math.max(2, Math.round(count * 0.382));
    const out = [];
    let seen = new Set();
    for (let k = 0; out.length < count && k < count * 3; k++) {
      const i = (k * stride) % count;
      if (!seen.has(i)) { seen.add(i); out.push(i); }
    }
    for (let i = 0; i < count; i++) if (!seen.has(i)) out.push(i);
    return out;
  };
  const orders = rings.map((r) => orderFor(r.glyphCount));
  for (const s of sigils) {
    const pref = ringForDiscipline(s.discipline, rings.length);
    for (let off = 0; off < rings.length; off++) {
      const ri = (pref + off) % rings.length;
      if (used[ri] < rings[ri].glyphCount) {
        slotMap[ri].set(orders[ri][used[ri]], s);
        used[ri] += 1;
        break;
      }
    }
  }
  return slotMap;
}

function renderFrame(ctx, env, t) {
  const { size, core, rings, slotMap, mat, parts, particles, bg, stage, trait, U, cx, cy } = env;
  const p = core.palette;
  const sway = Math.sin(t * TAU) * 0.07;
  const view = mul(rotX(0.52 + sway), rotY(0.18 + Math.sin(t * TAU + 1.3) * 0.12));
  const proj = (v) => {
    const q = app(view, v);
    const s = FOCAL / (FOCAL - q[2]);
    return { x: cx + q[0] * s * U, y: cy - q[1] * s * U, z: q[2], s };
  };

  ctx.globalCompositeOperation = 'source-over';
  if (bg) ctx.drawImage(bg, 0, 0); else ctx.clearRect(0, 0, size, size);

  let glowK = 0.8;
  if (core.energy === 'pulse') glowK = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(t * TAU));
  else if (core.energy === 'surge') glowK = 0.5 + 0.7 * Math.pow(Math.max(0, Math.sin(t * TAU)), 3);
  else if (core.energy === 'flicker') glowK = 0.62 + 0.14 * Math.sin(t * TAU * 3) + 0.12 * Math.sin(t * TAU * 5 + 1) + 0.08 * Math.sin(t * TAU * 7 + 2);
  else if (core.energy === 'vortex') glowK = 0.78 + 0.12 * Math.sin(t * TAU * 2);
  else glowK = 0.8 + 0.06 * Math.sin(t * TAU);

  let glowCol = p.glow;
  if (trait.prismatic) glowCol = hsl(p.hue + t * 360, 95, 70);

  ctx.globalCompositeOperation = 'lighter';
  const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.36);
  gr.addColorStop(0, rgba(glowCol, 0.55 * glowK));
  gr.addColorStop(0.35, rgba(glowCol, 0.16 * glowK));
  gr.addColorStop(1, rgba(glowCol, 0));
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, size, size);

  if (trait.eclipse) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(0,0,0,0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.17, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = rgba(glowCol, 0.55);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.17, 0, TAU);
    ctx.stroke();
  }

  if (core.energy === 'pulse' || core.energy === 'surge') {
    for (let k = 0; k < 2; k++) {
      const w = (t + k * 0.5) % 1;
      ctx.strokeStyle = rgba(glowCol, (1 - w) * 0.4);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, size * (0.1 + w * 0.34), 0, TAU);
      ctx.stroke();
    }
  }

  if (stage.id >= 3) {
    ctx.strokeStyle = rgba(p.secondary, 0.28);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(cx, cy, size * 0.45, size * 0.45 * 0.34, -0.35, 0, TAU);
    ctx.stroke();
    if (stage.id >= 4) {
      ctx.strokeStyle = rgba(glowCol, 0.22);
      ctx.beginPath();
      ctx.ellipse(cx, cy, size * 0.47, size * 0.47 * 0.3, 0.5, 0, TAU);
      ctx.stroke();
    }
  }

  const items = [];

  if (parts) {
    const objSpin = rotY(t * TAU * env.objDir);
    const objTilt = rotX(0.32 + Math.sin(t * TAU + 0.6) * 0.1);
    const R = mul(objTilt, objSpin);
    const wv = env.mesh.verts.map((v) => v);
    const tv = wv.map((v) => proj(app(R, v)));
    const tw = wv.map((v) => app(R, v));
    for (const f of env.mesh.faces) {
      const pts = f.idx.map((i) => tv[i]);
      let n = norm(cross(sub(tw[f.idx[1]], tw[f.idx[0]]), sub(tw[f.idx[2]], tw[f.idx[0]])));
      const nv = app(view, n);
      const ndl = dot(nv, LIGHT) * 0.5 + 0.5;
      const zc = pts.reduce((a, q) => a + q.z, 0) / pts.length;
      const front = nv[2] > 0;
      items.push({
        z: zc * 0.4,
        draw() {
          if (!front && mat.alpha >= 0.96 && mat.kind !== 'energy') return;
          const st = shade(mat, core, front ? ndl : ndl * 0.55, front ? 1 : 0.4);
          ctx.globalCompositeOperation = st.add ? 'lighter' : 'source-over';
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.closePath();
          ctx.fillStyle = st.fill;
          ctx.fill();
          ctx.strokeStyle = st.stroke;
          ctx.lineWidth = front ? 1.4 : 0.9;
          ctx.lineJoin = 'round';
          ctx.stroke();
        },
      });
    }
    if (mat.kind === 'glass' || mat.kind === 'energy' || core.material === 'voidglass') {
      items.push({
        z: 0,
        draw() {
          ctx.globalCompositeOperation = 'lighter';
          const k = 0.5 + 0.5 * glowK;
          const g2 = ctx.createRadialGradient(cx, cy, 0, cx, cy, U * 0.55);
          g2.addColorStop(0, rgba([255, 255, 255], 0.55 * k));
          g2.addColorStop(0.4, rgba(glowCol, 0.4 * k));
          g2.addColorStop(1, rgba(glowCol, 0));
          ctx.fillStyle = g2;
          ctx.beginPath();
          ctx.arc(cx, cy, U * 0.55, 0, TAU);
          ctx.fill();
        },
      });
    }
  } else {
    const sph = proj([0, 0, 0]);
    items.push({
      z: 0,
      draw() {
        const rad = U * 0.62 * sph.s;
        ctx.globalCompositeOperation = 'source-over';
        let c0;
        let c1;
        if (mat.kind === 'metal') { c0 = hsl(mat.hue, mat.sat, mat.hi); c1 = hsl(mat.hue, mat.sat, mat.lo - 8); }
        else if (mat.kind === 'dark') { c0 = mix(mat.base, mat.tint, 0.4); c1 = mat.base; }
        else if (mat.kind === 'energy') { c0 = mix(p.primary, [255, 255, 255], 0.6); c1 = scale3(p.primary, 0.4); }
        else { c0 = mix(p.primary, [255, 255, 255], 0.55); c1 = scale3(p.primary, 0.3); }
        const lx = cx + LIGHT[0] * rad * 0.45;
        const ly = cy - LIGHT[1] * rad * 0.45;
        const g2 = ctx.createRadialGradient(lx, ly, rad * 0.05, cx, cy, rad);
        g2.addColorStop(0, rgba(c0, mat.kind === 'energy' ? 0.7 : 1));
        g2.addColorStop(1, rgba(c1, mat.kind === 'energy' ? 0.35 : mat.alpha));
        ctx.fillStyle = g2;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, TAU);
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, TAU);
        ctx.clip();
        ctx.strokeStyle = rgba(mat.kind === 'metal' ? mat.edge : mat.edge || p.glow, 0.42);
        ctx.lineWidth = 1.1;
        const spin = t * TAU * env.objDir;
        for (let i = 0; i < 4; i++) {
          const a = spin + (i / 4) * Math.PI;
          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.abs(Math.cos(a)) * rad, rad, 0, 0, TAU);
          ctx.stroke();
        }
        for (let i = -1; i <= 1; i++) {
          const yy = cy + i * rad * 0.5;
          const rx = Math.sqrt(Math.max(0, rad * rad - (i * rad * 0.5) ** 2));
          ctx.beginPath();
          ctx.ellipse(cx, yy, rx, rx * 0.22, 0, 0, TAU);
          ctx.stroke();
        }
        ctx.restore();
        ctx.globalCompositeOperation = 'lighter';
        const g3 = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g3.addColorStop(0, rgba(glowCol, (mat.kind === 'energy' ? 0.55 : 0.22) * glowK));
        g3.addColorStop(1, rgba(glowCol, 0));
        ctx.fillStyle = g3;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, TAU);
        ctx.fill();
      },
    });
  }

  const SEG = 72;
  rings.forEach((rg, ri) => {
    const wob = Math.sin(t * TAU + rg.phase) * 0.22;
    const tilt = mul(mul(rotZ(rg.tilt[2]), rotY(rg.tilt[1] + wob * 0.8)), rotX(rg.tilt[0] + wob));
    const ringSpin = rg.phase + rg.speed * TAU * t;
    const ecc = rg.ecc;
    const a = rg.R;
    const b = rg.R * (1 - ecc);
    const hw = rg.halfWidth;
    const twin = rg.style === 'twin';
    const pieces = rg.pieces;
    const inGap = (th) => {
      if (!pieces) return false;
      const u = (((th - rg.phase) % TAU) + TAU) % TAU / TAU;
      const sector = u * pieces;
      return sector - Math.floor(sector) > 1 - rg.gapFrac * pieces * 0.5;
    };
    const local = (th, off) => [a * Math.cos(th), b * Math.sin(th), off];
    const solid = mat.alpha >= 0.96 && mat.kind !== 'energy' ? 1 : 0;
    const hoops = twin ? [-hw * 0.72, hw * 0.72] : [0];
    const hoopHW = twin ? hw * 0.3 : hw;
    for (let k = 0; k < SEG; k++) {
      const th0 = (k / SEG) * TAU;
      const th1 = ((k + 1) / SEG) * TAU;
      const thm = (th0 + th1) / 2;
      if (inGap(thm)) continue;
      for (const ho of hoops) {
        const th1e = th1 + solid * (TAU / SEG) * 0.4;
        const corners = [local(th0, ho - hoopHW), local(th1e, ho - hoopHW), local(th1e, ho + hoopHW), local(th0, ho + hoopHW)];
        const wc = corners.map((c) => app(tilt, c));
        const pc = wc.map((c) => proj(c));
        const nrm = app(tilt, norm([Math.cos(thm) * b, Math.sin(thm) * a, 0]));
        const nv = app(view, nrm);
        const ndl = Math.abs(dot(nv, LIGHT));
        const zc = (pc[0].z + pc[1].z + pc[2].z + pc[3].z) / 4;
        items.push({
          z: zc,
          draw() {
            const st = shade(mat, core, 0.15 + 0.85 * ndl, 0.5);
            ctx.globalCompositeOperation = st.add ? 'lighter' : 'source-over';
            ctx.beginPath();
            ctx.moveTo(pc[0].x, pc[0].y);
            ctx.lineTo(pc[1].x, pc[1].y);
            ctx.lineTo(pc[2].x, pc[2].y);
            ctx.lineTo(pc[3].x, pc[3].y);
            ctx.closePath();
            ctx.fillStyle = st.fill;
            ctx.fill();
            ctx.strokeStyle = st.stroke;
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.moveTo(pc[0].x, pc[0].y);
            ctx.lineTo(pc[1].x, pc[1].y);
            ctx.moveTo(pc[3].x, pc[3].y);
            ctx.lineTo(pc[2].x, pc[2].y);
            ctx.stroke();
          },
        });
      }
    }

    const slots = rg.glyphCount;
    for (let si = 0; si < slots; si++) {
      let th = (si + 0.5) / slots * TAU + ringSpin;
      if (inGap(th)) {
        let moved = false;
        for (let d = 1; d <= 12 && !moved; d++) {
          for (const dir of [1, -1]) {
            const cand = th + dir * d * (TAU / 96);
            if (!inGap(cand)) { th = cand; moved = true; break; }
          }
        }
        if (!moved) continue;
      }
      const sig = slotMap[ri].get(si) || null;
      const alphabetIdx = sig
        ? xmur(core.seed + ':' + sig.id) % core.alphabet.length
        : rg.glyphSet[(rg.pattern === 'scatter' ? (si * 7 + ri * 3) : rg.pattern === 'mirror' ? Math.min(si, slots - 1 - si) : rg.pattern === 'alternate' ? si % 2 : si) % rg.glyphSet.length];
      const strokes = core.alphabet[alphabetIdx];
      const hh = hoopHW > 0 && twin ? hw * 0.72 : hw;
      const gh = (twin ? hw * 1.0 : hw * 0.84) * rg.glyphSize * (sig && sig.ultimate ? 1.2 : 1);
      const gw = gh * 0.62;
      const dth = gw / Math.max(a, 0.5);
      const normalW = app(tilt, norm([Math.cos(th) * b, Math.sin(th) * a, 0]));
      const nvz = app(view, normalW)[2];
      const facing = nvz > -0.05;
      const centerP = proj(app(tilt, local(th, 0)));
      const lit = !!sig;
      const tierCol = !sig ? p.secondary : sig.tier >= 3 ? mix(glowCol, [255, 255, 255], 0.55) : sig.tier === 2 ? glowCol : mix(p.secondary, glowCol, 0.5);
      const level = sig ? sig.level : 0;
      const pips = sig ? Math.min(5, level) : 0;
      items.push({
        z: centerP.z + (facing ? 0.12 : -0.12),
        draw() {
          if (lit && env.flash && env.flash.id === sig.id) {
            // unlock / upgrade / mastery burst on the one Sigil that just changed
            const fk = env.flash.k, strong = env.flash.strong ? 1.4 : 1;
            ctx.globalCompositeOperation = 'lighter';
            const rr = gh * U * centerP.s * (2.4 + 6 * fk) * strong;
            const bg = ctx.createRadialGradient(centerP.x, centerP.y, 0, centerP.x, centerP.y, rr);
            bg.addColorStop(0, rgba([255, 255, 255], 0.85 * (1 - fk)));
            bg.addColorStop(0.35, rgba(glowCol, 0.55 * (1 - fk)));
            bg.addColorStop(1, rgba(glowCol, 0));
            ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(centerP.x, centerP.y, rr, 0, TAU); ctx.fill();
            ctx.strokeStyle = rgba(mix(glowCol, [255, 255, 255], 0.6), 0.9 * (1 - fk)); ctx.lineWidth = 2.5 * (1 - fk) + 0.6;
            ctx.beginPath(); ctx.arc(centerP.x, centerP.y, rr * 0.8, 0, TAU); ctx.stroke();
          }
          if (lit && sig.mastered) {
            ctx.globalCompositeOperation = 'lighter';
            const rr = gh * U * centerP.s * 1.9;
            const gg = ctx.createRadialGradient(centerP.x, centerP.y, 0, centerP.x, centerP.y, rr);
            gg.addColorStop(0, rgba(tierCol, 0.5));
            gg.addColorStop(1, rgba(tierCol, 0));
            ctx.fillStyle = gg;
            ctx.beginPath();
            ctx.arc(centerP.x, centerP.y, rr, 0, TAU);
            ctx.fill();
          }
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const baseW = clamp(centerP.s * (lit ? 2.4 : 1.7) * (U / 60), 1, 4.5);
          const out = norm([Math.cos(th), Math.sin(th), 0]);
          const lift = app(tilt, [out[0] * 0.012, out[1] * 0.012, 0]);
          const paths = strokes.map((st) => glyphPoints(st, 6).map((q) => {
            const w3 = app(tilt, local(th + q[0] * dth, q[1] * gh));
            return proj([w3[0] + lift[0], w3[1] + lift[1], w3[2] + lift[2]]);
          }));
          const trace = () => {
            for (const pts of paths) {
              ctx.beginPath();
              pts.forEach((pp, i) => { if (i === 0) ctx.moveTo(pp.x, pp.y); else ctx.lineTo(pp.x, pp.y); });
              ctx.stroke();
            }
          };
          ctx.globalCompositeOperation = 'source-over';
          ctx.strokeStyle = rgba([4, 3, 10], facing ? (lit ? 0.7 : 0.55) : 0.15);
          ctx.lineWidth = baseW + 2;
          trace();
          ctx.globalCompositeOperation = lit ? 'lighter' : 'source-over';
          ctx.strokeStyle = rgba(lit ? tierCol : mix(p.secondary, [255, 255, 255], 0.35), facing ? (lit ? 1 : 0.62) : 0.18);
          ctx.lineWidth = baseW;
          trace();
          if (pips > 0) {
            ctx.fillStyle = rgba(tierCol, facing ? 0.95 : 0.3);
            for (let k = 0; k < pips; k++) {
              const off = (k - (pips - 1) / 2) * 0.36;
              const w3 = app(tilt, local(th + off * dth, -hh * 0.92 - (twin ? 0 : 0)));
              const pp = proj(w3);
              ctx.beginPath();
              ctx.arc(pp.x, pp.y, clamp(pp.s * 1.3, 0.8, 2.2), 0, TAU);
              ctx.fill();
            }
          }
        },
      });
    }
  });

  for (const pt of particles) {
    const ang = pt.phase + pt.speed * TAU * t;
    const rr = pt.r * (core.energy === 'vortex' ? 0.72 + 0.28 * Math.sin(t * TAU + pt.phase) : 1);
    const pos3 = app(pt.m, [Math.cos(ang) * rr, Math.sin(ang) * rr, 0]);
    const pp = proj(pos3);
    const prevAng = ang - pt.speed * 0.09;
    const prev3 = app(pt.m, [Math.cos(prevAng) * rr, Math.sin(prevAng) * rr, 0]);
    const pv = proj(prev3);
    items.push({
      z: pp.z,
      draw() {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = rgba(pt.col, 0.35);
        ctx.lineWidth = Math.max(0.8, pt.size * 0.8 * pp.s);
        ctx.beginPath();
        ctx.moveTo(pv.x, pv.y);
        ctx.lineTo(pp.x, pp.y);
        ctx.stroke();
        ctx.fillStyle = rgba(pt.col, 0.28);
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, pt.size * 2.1 * pp.s, 0, TAU);
        ctx.fill();
        ctx.fillStyle = rgba([255, 255, 255], 0.9);
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, pt.size * 0.8 * pp.s, 0, TAU);
        ctx.fill();
      },
    });
  }

  items.sort((x, y) => x.z - y.z);
  for (const it of items) it.draw();
  ctx.globalCompositeOperation = 'source-over';

  if (env.transparent) return;
  const vg = ctx.createRadialGradient(cx, cy, size * 0.42, cx, cy, size * 0.72);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, size, size);
}

function makeEnv(core, sigils, stage, traits, size, transparent) {
  const traitSet = {};
  for (const t of traits || []) traitSet[t] = true;
  const rings = ringSpec(core, stage.extraRings + (traitSet.starforged ? 0 : 0));
  const slotMap = assignSigils(rings, sigils || []);
  const parts = geometryParts(core);
  const mesh = parts ? meshOf(parts.map((pt) => ({ ...pt, scale: (pt.scale || 1) * 1.02 }))) : null;
  const pr = rngFrom(core.seed, 'particles');
  const count = 14 + stage.id * 6 + (traitSet.starforged ? 18 : 0);
  const particles = [];
  for (let i = 0; i < count; i++) {
    const star = traitSet.starforged && i >= count - 18;
    particles.push({
      r: star ? pr.range(2.2, 2.45) : pr.range(0.9, rings[rings.length - 1].R + 0.25),
      m: mul(rotZ(pr.range(0, Math.PI)), mul(rotY(pr.range(0, Math.PI)), rotX(pr.range(0, Math.PI)))),
      speed: (star ? 1 : pr.pick([1, 1, 2, 3])) * pr.sign(),
      phase: pr.range(0, TAU),
      size: star ? pr.range(0.9, 1.4) : pr.range(1.1, 2.1),
      col: star ? [255, 245, 210] : pr.chance(0.5) ? core.palette.glow : core.palette.secondary,
    });
  }
  const outer = rings[rings.length - 1];
  const extent = outer.R + outer.halfWidth + 0.2;
  const U = (size * 0.46) / extent / 1.12;
  return {
    size,
    core,
    rings,
    slotMap,
    mat: materialStyle(core),
    parts,
    mesh,
    particles,
    stage,
    trait: traitSet,
    U,
    cx: size / 2,
    cy: size / 2,
    objDir: rngFrom(core.seed, 'spin').sign(),
    transparent: !!transparent,
    bg: transparent ? null : buildBackground(core, size, traitSet),
  };
}

function quantizeInPlace(data, w, h) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const bt = BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5;
      const r = clamp(Math.round((data[i] / 255) * 5 + bt * 0.7), 0, 5);
      const g = clamp(Math.round((data[i + 1] / 255) * 6 + bt * 0.7), 0, 6);
      const b = clamp(Math.round((data[i + 2] / 255) * 5 + bt * 0.7), 0, 5);
      data[i] = Math.round((r * 255) / 5);
      data[i + 1] = Math.round((g * 255) / 6);
      data[i + 2] = Math.round((b * 255) / 5);
      data[i + 3] = 255;
    }
  }
}

function renderCore(core, sigils, stage, opts = {}) {
  const size = opts.size || 360;
  const frames = opts.frames || 20;
  const env = makeEnv(core, sigils, stage, opts.traits, size);
  const cv = createCanvas(size, size);
  const ctx = cv.getContext('2d');
  const out = [];
  for (let f = 0; f < frames; f++) {
    renderFrame(ctx, env, f / frames);
    const img = ctx.getImageData(0, 0, size, size);
    quantizeInPlace(img.data, size, size);
    out.push(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength).slice());
  }
  renderFrame(ctx, env, opts.stillT == null ? 0.12 : opts.stillT);
  const png = cv.toBuffer('image/png');
  return { frames: out, png, size };
}

function renderCoreSprite(core, sigils, stage, opts = {}) {
  const size = opts.size || 192;
  const env = makeEnv(core, sigils, stage, opts.traits, size, true);
  const cv = createCanvas(size, size);
  const ctx = cv.getContext('2d');
  renderFrame(ctx, env, opts.t == null ? 0.12 : opts.t);
  return cv.toBuffer('image/png');
}


// ✨ FORMING animation (plays once at awakening): the finished Core is revealed by an expanding radial front, so the
// central object ignites first, the rings sweep outward and the Sigils (outermost) light last. Reuses renderFrame, so
// it costs the same per frame as the normal spin and needs no extra geometry code.
function renderFormation(core, sigils, stage, opts = {}) {
  const size = opts.size || 320, nForm = opts.formFrames || 12, nHold = opts.holdFrames || 8;
  const env = makeEnv(core, sigils, stage, opts.traits, size);
  const A = createCanvas(size, size), a = A.getContext('2d');
  const C = createCanvas(size, size), c = C.getContext('2d');
  const B = createCanvas(size, size), b = B.getContext('2d');
  const pal = (core.palette && (core.palette.glow || core.palette.primary || core.palette[0])) || [255, 225, 170];
  const glow = Array.isArray(pal) && pal.length >= 3 ? pal : [255, 225, 170];
  const out = [];
  const push = () => { const img = b.getImageData(0, 0, size, size); quantizeInPlace(img.data, size, size); out.push(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength).slice()); };
  let png = null;
  for (let f = 0; f < nForm + nHold; f++) {
    const forming = f < nForm;
    const k = forming ? (f + 1) / nForm : 1, p = 1 - Math.pow(1 - k, 2.2);           // ease-out
    renderFrame(a, env, 0.12 + (f / (nForm + nHold)) * 0.4);
    b.globalCompositeOperation = 'source-over'; b.fillStyle = '#05040b'; b.fillRect(0, 0, size, size);
    if (forming) {
      const R = p * size * 0.78, sc = 0.78 + 0.22 * p, mid = size / 2;
      c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, size, size);
      c.save(); c.translate(mid, mid); c.scale(sc, sc); c.translate(-mid, -mid); c.drawImage(A, 0, 0); c.restore();
      c.globalCompositeOperation = 'destination-in';
      const m = c.createRadialGradient(mid, mid, Math.max(1, R * 0.55), mid, mid, Math.max(2, R));
      m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = m; c.fillRect(0, 0, size, size);
      b.drawImage(C, 0, 0);
      // leading shockwave + ignition spark
      const gl = `${Math.round(glow[0])},${Math.round(glow[1])},${Math.round(glow[2])}`;
      b.globalCompositeOperation = 'lighter';
      b.lineWidth = 2 + (1 - p) * 5; b.strokeStyle = `rgba(${gl},${(0.85 * (1 - p * 0.6)).toFixed(3)})`;
      b.beginPath(); b.arc(mid, mid, Math.max(1, R * 0.97), 0, Math.PI * 2); b.stroke();
      const sp = b.createRadialGradient(mid, mid, 0, mid, mid, size * (0.12 + 0.25 * (1 - p)));
      sp.addColorStop(0, `rgba(255,255,255,${(0.9 * (1 - p)).toFixed(3)})`); sp.addColorStop(1, `rgba(${gl},0)`);
      b.fillStyle = sp; b.fillRect(0, 0, size, size);
      b.globalCompositeOperation = 'source-over';
    } else {
      b.drawImage(A, 0, 0);
    }
    if (f === nForm + 1) png = B.toBuffer('image/png');
    push();
  }
  return { frames: out, png: png || B.toBuffer('image/png'), size };
}

// 💠 One Sigil flares (inscribed / strengthened / mastered): short one-shot loop, same renderer, so it matches the Core exactly.
function renderSigilFlash(core, sigils, stage, flashId, opts = {}) {
  const size = opts.size || 300, n = opts.frames || 14;
  const env = makeEnv(core, sigils, stage, opts.traits, size);
  const cv = createCanvas(size, size), ctx = cv.getContext('2d'), out = [];
  let png = null;
  for (let f = 0; f < n; f++) {
    const k = f / (n - 1);
    env.flash = { id: flashId, k: 1 - Math.pow(1 - k, 1.8), strong: !!opts.strong };
    renderFrame(ctx, env, 0.12 + f * 0.018);
    if (f === 3) png = cv.toBuffer('image/png');
    const img = ctx.getImageData(0, 0, size, size); quantizeInPlace(img.data, size, size);
    out.push(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength).slice());
  }
  return { frames: out, png: png || cv.toBuffer('image/png'), size };
}

module.exports = { renderCore, renderCoreSprite, renderFormation, renderSigilFlash, ringSpec };
