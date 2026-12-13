'use strict';
// ═══════════════════════════════════════════════════════════════════════════
//  INTERIOR KIT — procedural painting primitives for the detailed "inside the
//  place" structure cards (shop, alchemy, blacksmith, med bay, barracks).
//  Pure node-canvas, no sprite packs: every prop is drawn with gradients,
//  rim-lights and contact shadows so the toon shader has real form to work on.
//  The painters take a 2D context sized W x H and never touch the info panel.
// ═══════════════════════════════════════════════════════════════════════════

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function hex2rgb(h) { const m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(String(h)); if (m) return [+m[1], +m[2], +m[3]]; const s = String(h).replace('#', ''); const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
/** mix a colour toward white (amt>0) or black (amt<0), -1..1 */
function tone(hex, amt) { const [r, g, b] = hex2rgb(hex); const t = amt < 0 ? 0 : 255, k = Math.abs(amt); const f = (v) => Math.round(v + (t - v) * k); return `rgb(${f(r)},${f(g)},${f(b)})`; }
function rgba(hex, a) { const [r, g, b] = hex2rgb(hex); return `rgba(${r},${g},${b},${a})`; }

function rr(c, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

function glow(c, x, y, r, color, a = 0.5) {
    c.save(); c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(color, a)); g.addColorStop(0.45, rgba(color, a * 0.35)); g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.restore();
}
function dropShadow(c, x, y, rx, ry, a = 0.35) { c.save(); c.fillStyle = `rgba(14,8,3,${a})`; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill(); c.restore(); }
function vgrad(c, y0, y1, stops) { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; }

// ── surfaces ────────────────────────────────────────────────────────────
function plankWall(c, x, y, w, h, base, seed = 1, pw = 58) {
    const rng = mulberry32(seed);
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
    for (let px = x; px < x + w; px += pw) {
        const k = (rng() - 0.5) * 0.16;
        c.fillStyle = tone(base, k); c.fillRect(px, y, pw, h);
        c.fillStyle = 'rgba(0,0,0,0.30)'; c.fillRect(px + pw - 3, y, 3, h);
        c.fillStyle = 'rgba(255,225,170,0.10)'; c.fillRect(px, y, 3, h);
        for (let i = 0; i < 7; i++) { const gx = px + 8 + rng() * (pw - 16); c.strokeStyle = `rgba(30,16,6,${0.08 + rng() * 0.1})`; c.lineWidth = 1 + rng(); c.beginPath(); c.moveTo(gx, y); c.bezierCurveTo(gx + 6, y + h * 0.3, gx - 6, y + h * 0.6, gx + 2, y + h); c.stroke(); }
        if (rng() < 0.45) { const ky = y + 30 + rng() * (h - 60), kx = px + 14 + rng() * (pw - 28); c.fillStyle = 'rgba(30,16,6,0.28)'; c.beginPath(); c.ellipse(kx, ky, 7, 11, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1.5; c.beginPath(); c.ellipse(kx, ky, 11, 16, 0, 0, Math.PI * 2); c.stroke(); }
        for (const ny of [y + 18, y + h - 18]) { c.fillStyle = 'rgba(15,10,6,0.55)'; c.beginPath(); c.arc(px + 9, ny, 2.2, 0, Math.PI * 2); c.fill(); }
    }
    c.restore();
}
function stoneWall(c, x, y, w, h, base, seed = 1, bw = 96, bh = 46) {
    const rng = mulberry32(seed);
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
    c.fillStyle = tone(base, -0.35); c.fillRect(x, y, w, h);
    let row = 0;
    for (let by = y; by < y + h; by += bh, row++) {
        for (let bx = x - (row % 2 ? bw / 2 : 0); bx < x + w; bx += bw) {
            const k = (rng() - 0.5) * 0.18, ww = bw - 5 + (rng() - 0.5) * 8;
            c.fillStyle = tone(base, k); rr(c, bx + 2.5, by + 2.5, ww, bh - 5, 6); c.fill();
            c.fillStyle = 'rgba(255,255,255,0.10)'; c.fillRect(bx + 6, by + 4, ww - 12, 4);
            c.fillStyle = 'rgba(0,0,0,0.20)'; c.fillRect(bx + 6, by + bh - 9, ww - 12, 4);
            if (rng() < 0.3) { c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(bx + 14 + rng() * 40, by + 8); c.lineTo(bx + 22 + rng() * 40, by + bh - 8); c.stroke(); }
        }
    }
    c.restore();
}
/** one-point-perspective plank floor; vanishing point above the horizon */
function plankFloor(c, W, y0, y1, base, seed = 2, vpY = null) {
    const rng = mulberry32(seed); vpY = vpY == null ? y0 - 360 : vpY;
    c.save(); c.beginPath(); c.rect(0, y0, W, y1 - y0); c.clip();
    c.fillStyle = vgrad(c, y0, y1, [[0, tone(base, -0.30)], [1, tone(base, 0.10)]]); c.fillRect(0, y0, W, y1 - y0);
    const cx = W / 2, n = 22;
    for (let i = -n; i <= n; i++) {
        const bx = cx + i * 120, k = (rng() - 0.5) * 0.12;
        const tx = cx + (bx - cx) * ((y0 - vpY) / (y1 - vpY));
        c.fillStyle = tone(base, k); c.beginPath(); c.moveTo(tx, y0); c.lineTo(tx + 0.0, y0); c.lineTo(bx + 120, y1); c.lineTo(bx, y1); c.closePath();
        const tx2 = cx + (bx + 120 - cx) * ((y0 - vpY) / (y1 - vpY));
        c.beginPath(); c.moveTo(tx, y0); c.lineTo(tx2, y0); c.lineTo(bx + 120, y1); c.lineTo(bx, y1); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(20,10,4,0.45)'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(tx, y0); c.lineTo(bx, y1); c.stroke();
    }
    // staggered butt joints
    for (let y = y0 + 18, step = 22; y < y1; y += step, step *= 1.18) { c.strokeStyle = 'rgba(20,10,4,0.30)'; c.lineWidth = 1.6; const f = (y - vpY) / (y1 - vpY); for (let i = -n; i <= n; i++) { if (rng() < 0.4) { const x = cx + i * 120 * f + 60 * f; c.beginPath(); c.moveTo(x - 60 * f, y); c.lineTo(x + 60 * f, y); c.stroke(); } } }
    c.restore();
}
function flagFloor(c, W, y0, y1, base, seed = 2) {
    const rng = mulberry32(seed); c.save(); c.beginPath(); c.rect(0, y0, W, y1 - y0); c.clip();
    c.fillStyle = vgrad(c, y0, y1, [[0, tone(base, -0.35)], [1, tone(base, 0.05)]]); c.fillRect(0, y0, W, y1 - y0);
    let y = y0, rh = 16, row = 0;
    while (y < y1) { const bw = rh * 4.6; for (let x = -((row % 2) * bw / 2); x < W; x += bw) { c.fillStyle = tone(base, (rng() - 0.5) * 0.16 - (1 - (y - y0) / (y1 - y0)) * 0.2); rr(c, x + 2, y + 1.5, bw - 4, rh - 3, 3); c.fill(); } y += rh; rh *= 1.13; row++; }
    c.restore();
}

// ── light & atmosphere ──────────────────────────────────────────────────
function lightShafts(c, x, y, w, floorY, color = '#ffe2a0', a = 0.22, n = 3, skew = 260) {
    c.save(); c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < n; i++) {
        const sx = x + (i / n) * w, sw = w / n - 14;
        const g = c.createLinearGradient(sx, y, sx + skew, floorY); g.addColorStop(0, rgba(color, a)); g.addColorStop(1, rgba(color, 0.02));
        c.fillStyle = g; c.beginPath(); c.moveTo(sx, y); c.lineTo(sx + sw, y); c.lineTo(sx + sw + skew, floorY); c.lineTo(sx + skew, floorY); c.closePath(); c.fill();
    }
    c.restore();
}
function dust(c, x, y, w, h, seed = 3, n = 40) { const rng = mulberry32(seed); c.save(); for (let i = 0; i < n; i++) { c.fillStyle = `rgba(255,236,190,${0.15 + rng() * 0.45})`; c.beginPath(); c.arc(x + rng() * w, y + rng() * h, 0.8 + rng() * 2, 0, Math.PI * 2); c.fill(); } c.restore(); }
function sparkle(c, x, y, s, color = '#fff2b0') { c.save(); c.fillStyle = color; c.beginPath(); c.moveTo(x, y - s); c.quadraticCurveTo(x, y, x + s, y); c.quadraticCurveTo(x, y, x, y + s); c.quadraticCurveTo(x, y, x - s, y); c.quadraticCurveTo(x, y, x, y - s); c.fill(); c.restore(); }

// ── props ───────────────────────────────────────────────────────────────
function lantern(c, x, y, s = 1, color = '#ffc05a', chain = 0) {
    c.save(); c.translate(x, y);
    if (chain) { c.strokeStyle = '#2c2218'; c.lineWidth = 3 * s; c.setLineDash([6 * s, 4 * s]); c.beginPath(); c.moveTo(0, -chain); c.lineTo(0, -28 * s); c.setLineDash([]); c.stroke(); }
    c.fillStyle = '#2a2018'; rr(c, -17 * s, -28 * s, 34 * s, 8 * s, 3 * s); c.fill();
    c.fillStyle = '#1d150e'; rr(c, -18 * s, 20 * s, 36 * s, 8 * s, 3 * s); c.fill();
    const g = c.createLinearGradient(0, -20 * s, 0, 20 * s); g.addColorStop(0, tone(color, 0.55)); g.addColorStop(1, color);
    c.fillStyle = g; rr(c, -14 * s, -20 * s, 28 * s, 40 * s, 5 * s); c.fill();
    c.strokeStyle = '#2a2018'; c.lineWidth = 3 * s; c.beginPath(); c.moveTo(0, -20 * s); c.lineTo(0, 20 * s); c.moveTo(-14 * s, 0); c.lineTo(14 * s, 0); c.stroke();
    c.fillStyle = '#fff6d0'; c.beginPath(); c.ellipse(0, 4 * s, 5 * s, 9 * s, 0, 0, Math.PI * 2); c.fill();
    c.restore(); glow(c, x, y, 150 * s, color, 0.42);
}
function bottle(c, x, y, s, color, shape = 0) {
    // (x,y) = base centre
    c.save(); c.translate(x, y); dropShadow(c, 0, 2, 13 * s, 4 * s, 0.3);
    const bodyW = (shape === 1 ? 12 : shape === 2 ? 9 : 15) * s, bodyH = (shape === 2 ? 40 : shape === 1 ? 26 : 30) * s;
    c.beginPath();
    if (shape === 1) { c.arc(0, -bodyW, bodyW, Math.PI * 0.62, Math.PI * 2.38); } else { rr(c, -bodyW, -bodyH, bodyW * 2, bodyH, shape === 0 ? bodyW * 0.7 : 4 * s); }
    const gr = c.createLinearGradient(-bodyW, 0, bodyW, 0); gr.addColorStop(0, tone(color, -0.25)); gr.addColorStop(0.35, tone(color, 0.35)); gr.addColorStop(1, tone(color, -0.35));
    c.fillStyle = gr; c.fill(); c.strokeStyle = 'rgba(20,10,4,0.75)'; c.lineWidth = 2.2 * s; c.stroke();
    const top = shape === 1 ? -bodyW * 2 + 2 * s : -bodyH;
    c.fillStyle = 'rgba(235,245,255,0.55)'; rr(c, -5 * s, top - 14 * s, 10 * s, 15 * s, 2 * s); c.fill(); c.strokeStyle = 'rgba(20,10,4,0.7)'; c.lineWidth = 1.8 * s; c.stroke();
    c.fillStyle = '#9a6b3a'; rr(c, -6 * s, top - 22 * s, 12 * s, 9 * s, 2 * s); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.ellipse(-bodyW * 0.45, top + (bodyH || 10) * 0.35, 2.4 * s, 7 * s, 0, 0, Math.PI * 2); c.fill();
    if (shape === 0) { c.fillStyle = '#efe0b8'; rr(c, -bodyW * 0.6, -bodyH * 0.55, bodyW * 1.2, bodyH * 0.3, 2 * s); c.fill(); c.strokeStyle = 'rgba(40,20,8,0.5)'; c.lineWidth = 1.2 * s; c.stroke(); }
    c.restore();
}
function scroll(c, x, y, s, rng, tilt = 0) {
    c.save(); c.translate(x, y); c.rotate(tilt); dropShadow(c, 0, 4, 38 * s, 6 * s, 0.25);
    c.fillStyle = '#e9d7a3'; rr(c, -30 * s, -12 * s, 60 * s, 24 * s, 8 * s); c.fill(); c.strokeStyle = 'rgba(60,34,10,0.7)'; c.lineWidth = 2 * s; c.stroke();
    for (const sx of [-1, 1]) { c.fillStyle = '#c99a4a'; c.beginPath(); c.ellipse(sx * 30 * s, 0, 8 * s, 14 * s, 0, 0, Math.PI * 2); c.fill(); c.stroke(); c.fillStyle = '#8a5f2a'; c.beginPath(); c.ellipse(sx * 30 * s, 0, 3 * s, 6 * s, 0, 0, Math.PI * 2); c.fill(); }
    c.strokeStyle = 'rgba(70,40,14,0.55)'; c.lineWidth = 1.3 * s; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(-20 * s, (-6 + i * 6) * s); c.lineTo((8 + rng() * 12) * s, (-6 + i * 6) * s); c.stroke(); }
    c.fillStyle = '#b3342a'; c.beginPath(); c.arc(8 * s, 8 * s, 4.5 * s, 0, Math.PI * 2); c.fill();
    c.restore();
}
function bookStack(c, x, y, s, rng, n = 3, hues = ['#7a2f2f', '#2f4f7a', '#2f6a44', '#6a4a2f', '#5a2f6a']) {
    c.save(); c.translate(x, y); dropShadow(c, 0, 2, 44 * s, 6 * s, 0.3);
    let yy = 0;
    for (let i = 0; i < n; i++) {
        const w = (66 + rng() * 22) * s, h = (16 + rng() * 6) * s, col = hues[Math.floor(rng() * hues.length)], dx = (rng() - 0.5) * 10 * s;
        c.fillStyle = col; rr(c, -w / 2 + dx, yy - h, w, h, 3 * s); c.fill(); c.strokeStyle = 'rgba(15,8,3,0.8)'; c.lineWidth = 2 * s; c.stroke();
        c.fillStyle = '#efe3bb'; c.fillRect(-w / 2 + dx + 6 * s, yy - h + 3 * s, w - 10 * s, h - 6 * s); c.fillStyle = col; c.fillRect(-w / 2 + dx, yy - h, 8 * s, h);
        c.fillStyle = '#d6ae52'; c.fillRect(-w / 2 + dx + 14 * s, yy - h * 0.7, 3 * s, h * 0.4); yy -= h;
    }
    c.restore();
}
function helmet(c, x, y, s, col = '#9aa4b0') {
    c.save(); c.translate(x, y); dropShadow(c, 0, 2, 30 * s, 6 * s, 0.3);
    const g = c.createLinearGradient(-28 * s, 0, 28 * s, 0); g.addColorStop(0, tone(col, -0.3)); g.addColorStop(0.4, tone(col, 0.4)); g.addColorStop(1, tone(col, -0.4));
    c.fillStyle = g; c.beginPath(); c.moveTo(-28 * s, 0); c.lineTo(-28 * s, -30 * s); c.arc(0, -30 * s, 28 * s, Math.PI, 0); c.lineTo(28 * s, 0); c.closePath(); c.fill(); c.strokeStyle = 'rgba(15,10,8,0.85)'; c.lineWidth = 2.4 * s; c.stroke();
    c.fillStyle = '#14100c'; rr(c, -20 * s, -32 * s, 40 * s, 7 * s, 3 * s); c.fill(); rr(c, -3 * s, -32 * s, 6 * s, 30 * s, 2 * s); c.fill();
    c.fillStyle = '#b3342a'; c.beginPath(); c.moveTo(0, -58 * s); c.quadraticCurveTo(14 * s, -76 * s, 0, -92 * s); c.quadraticCurveTo(-6 * s, -74 * s, 0, -58 * s); c.fill(); c.stroke();
    c.restore();
}
function shield(c, x, y, s, col = '#2d5fa8', emblem = '#f0d070') {
    c.save(); c.translate(x, y);
    c.beginPath(); c.moveTo(-34 * s, -40 * s); c.lineTo(34 * s, -40 * s); c.lineTo(34 * s, 0); c.quadraticCurveTo(30 * s, 34 * s, 0, 50 * s); c.quadraticCurveTo(-30 * s, 34 * s, -34 * s, 0); c.closePath();
    const g = c.createLinearGradient(-34 * s, 0, 34 * s, 0); g.addColorStop(0, tone(col, -0.3)); g.addColorStop(0.45, tone(col, 0.2)); g.addColorStop(1, tone(col, -0.35));
    c.fillStyle = g; c.fill(); c.strokeStyle = '#d6c690'; c.lineWidth = 5 * s; c.stroke(); c.strokeStyle = 'rgba(15,10,6,0.85)'; c.lineWidth = 2 * s; c.stroke();
    c.fillStyle = emblem; c.beginPath(); c.moveTo(0, -24 * s); c.lineTo(11 * s, 2 * s); c.lineTo(0, 28 * s); c.lineTo(-11 * s, 2 * s); c.closePath(); c.fill(); c.strokeStyle = 'rgba(15,10,6,0.7)'; c.lineWidth = 1.6 * s; c.stroke();
    c.restore();
}
function sword(c, x, y, len, ang = 0, s = 1, blade = '#cfd6df', grip = '#6a3f1f') {
    c.save(); c.translate(x, y); c.rotate(ang);
    const g = c.createLinearGradient(-8 * s, 0, 8 * s, 0); g.addColorStop(0, tone(blade, -0.3)); g.addColorStop(0.5, tone(blade, 0.5)); g.addColorStop(1, tone(blade, -0.35));
    c.fillStyle = g; c.beginPath(); c.moveTo(-8 * s, 0); c.lineTo(-8 * s, -len); c.lineTo(0, -len - 18 * s); c.lineTo(8 * s, -len); c.lineTo(8 * s, 0); c.closePath(); c.fill(); c.strokeStyle = 'rgba(15,10,6,0.85)'; c.lineWidth = 2 * s; c.stroke();
    c.strokeStyle = 'rgba(80,90,105,0.7)'; c.lineWidth = 1.5 * s; c.beginPath(); c.moveTo(0, -4 * s); c.lineTo(0, -len); c.stroke();
    c.fillStyle = '#d6ae52'; rr(c, -24 * s, 0, 48 * s, 9 * s, 3 * s); c.fill(); c.strokeStyle = 'rgba(15,10,6,0.85)'; c.stroke();
    c.fillStyle = grip; rr(c, -5 * s, 9 * s, 10 * s, 34 * s, 3 * s); c.fill(); c.stroke();
    c.fillStyle = '#d6ae52'; c.beginPath(); c.arc(0, 48 * s, 7 * s, 0, Math.PI * 2); c.fill(); c.stroke();
    c.restore();
}
function barrel(c, x, y, s, col = '#8a5a2e') {
    c.save(); c.translate(x, y); dropShadow(c, 0, 4, 52 * s, 11 * s, 0.38);
    const w = 46 * s, h = 82 * s;
    c.beginPath(); c.moveTo(-w * 0.82, 0); c.bezierCurveTo(-w * 1.15, -h * 0.3, -w * 1.15, -h * 0.7, -w * 0.82, -h); c.lineTo(w * 0.82, -h); c.bezierCurveTo(w * 1.15, -h * 0.7, w * 1.15, -h * 0.3, w * 0.82, 0); c.closePath();
    const g = c.createLinearGradient(-w, 0, w, 0); g.addColorStop(0, tone(col, -0.35)); g.addColorStop(0.35, tone(col, 0.2)); g.addColorStop(0.75, col); g.addColorStop(1, tone(col, -0.45));
    c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(15,8,3,0.85)'; c.lineWidth = 2.6 * s; c.stroke();
    c.strokeStyle = 'rgba(20,10,4,0.4)'; c.lineWidth = 1.6 * s; for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(i * w * 0.26, -h); c.quadraticCurveTo(i * w * 0.34, -h / 2, i * w * 0.26, 0); c.stroke(); }
    for (const yy of [-h * 0.2, -h * 0.8]) { c.fillStyle = '#3a342e'; c.beginPath(); c.moveTo(-w * 1.0, yy - 6 * s); c.quadraticCurveTo(0, yy + 6 * s, w * 1.0, yy - 6 * s); c.lineTo(w * 1.0, yy + 7 * s); c.quadraticCurveTo(0, yy + 19 * s, -w * 1.0, yy + 7 * s); c.closePath(); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.8)'; c.lineWidth = 1.6 * s; c.stroke(); c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(-w * 0.7, yy - 3 * s, w * 0.5, 2.5 * s); }
    c.fillStyle = tone(col, 0.15); c.beginPath(); c.ellipse(0, -h, w * 0.82, 11 * s, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(15,8,3,0.85)'; c.stroke();
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.ellipse(0, -h, w * 0.6, 7 * s, 0, 0, Math.PI * 2); c.fill();
    c.restore();
}
function crate(c, x, y, s, col = '#a0703a', w0 = 74, h0 = 62) {
    c.save(); c.translate(x, y); dropShadow(c, 4 * s, 3, w0 * s * 0.75, 9 * s, 0.36);
    const w = w0 * s, h = h0 * s, d = 14 * s;
    c.fillStyle = tone(col, 0.18); c.beginPath(); c.moveTo(-w / 2, -h); c.lineTo(-w / 2 + d, -h - d * 0.6); c.lineTo(w / 2 + d, -h - d * 0.6); c.lineTo(w / 2, -h); c.closePath(); c.fill(); c.strokeStyle = 'rgba(15,8,3,0.85)'; c.lineWidth = 2.2 * s; c.stroke();
    c.fillStyle = tone(col, -0.3); c.beginPath(); c.moveTo(w / 2, -h); c.lineTo(w / 2 + d, -h - d * 0.6); c.lineTo(w / 2 + d, -d * 0.6); c.lineTo(w / 2, 0); c.closePath(); c.fill(); c.stroke();
    const g = c.createLinearGradient(0, -h, 0, 0); g.addColorStop(0, tone(col, 0.1)); g.addColorStop(1, tone(col, -0.2)); c.fillStyle = g; c.fillRect(-w / 2, -h, w, h); c.strokeRect(-w / 2, -h, w, h);
    c.strokeStyle = 'rgba(15,8,3,0.6)'; c.lineWidth = 2 * s; for (let i = 1; i < 3; i++) { c.beginPath(); c.moveTo(-w / 2, -h + i * h / 3); c.lineTo(w / 2, -h + i * h / 3); c.stroke(); }
    c.beginPath(); c.moveTo(-w / 2, -h); c.lineTo(w / 2, 0); c.moveTo(w / 2, -h); c.lineTo(-w / 2, 0); c.strokeStyle = 'rgba(15,8,3,0.35)'; c.stroke();
    c.restore();
}
function sack(c, x, y, s, col = '#c8b07a', fill = null) {
    c.save(); c.translate(x, y); dropShadow(c, 0, 3, 38 * s, 8 * s, 0.33);
    c.beginPath(); c.moveTo(-34 * s, 0); c.bezierCurveTo(-48 * s, -34 * s, -26 * s, -58 * s, -14 * s, -70 * s); c.lineTo(14 * s, -70 * s); c.bezierCurveTo(26 * s, -58 * s, 48 * s, -34 * s, 34 * s, 0); c.closePath();
    const g = c.createRadialGradient(-10 * s, -34 * s, 4 * s, 0, -30 * s, 56 * s); g.addColorStop(0, tone(col, 0.25)); g.addColorStop(1, tone(col, -0.3)); c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(25,15,6,0.85)'; c.lineWidth = 2.4 * s; c.stroke();
    c.fillStyle = '#7a5a2a'; c.beginPath(); c.moveTo(-17 * s, -64 * s); c.quadraticCurveTo(0, -56 * s, 17 * s, -64 * s); c.lineTo(15 * s, -72 * s); c.quadraticCurveTo(0, -66 * s, -15 * s, -72 * s); c.closePath(); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(-14 * s, -72 * s); c.lineTo(-24 * s, -88 * s); c.lineTo(-4 * s, -78 * s); c.lineTo(8 * s, -90 * s); c.lineTo(16 * s, -72 * s); c.fillStyle = tone(col, 0.05); c.fill(); c.stroke();
    if (fill) { c.fillStyle = fill; c.beginPath(); c.ellipse(0, -76 * s, 15 * s, 6 * s, 0, 0, Math.PI * 2); c.fill(); }
    c.strokeStyle = 'rgba(30,20,8,0.35)'; c.lineWidth = 1.4 * s; c.beginPath(); c.moveTo(-16 * s, -20 * s); c.lineTo(-6 * s, -34 * s); c.moveTo(14 * s, -14 * s); c.lineTo(22 * s, -30 * s); c.stroke();
    c.restore();
}
function coinPile(c, x, y, s, rng, n = 14) {
    c.save(); c.translate(x, y); dropShadow(c, 0, 3, 40 * s, 8 * s, 0.35);
    const coin = (cx, cy, r) => { c.fillStyle = '#b8862a'; c.beginPath(); c.ellipse(cx, cy + 3 * s, r, r * 0.42, 0, 0, Math.PI * 2); c.fill(); const g = c.createLinearGradient(cx - r, cy, cx + r, cy); g.addColorStop(0, '#f6d56a'); g.addColorStop(0.5, '#fff0a0'); g.addColorStop(1, '#d9a62e'); c.fillStyle = g; c.beginPath(); c.ellipse(cx, cy, r, r * 0.42, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(70,40,5,0.8)'; c.lineWidth = 1.6 * s; c.stroke(); c.strokeStyle = 'rgba(150,100,20,0.6)'; c.beginPath(); c.ellipse(cx, cy, r * 0.6, r * 0.22, 0, 0, Math.PI * 2); c.stroke(); };
    for (let i = 0; i < n; i++) { const t = i / n, row = Math.floor(Math.sqrt(i)); coin((rng() - 0.5) * (36 - row * 5) * s, -row * 7 * s - t * 6 * s, 11 * s); }
    sparkle(c, 16 * s, -26 * s, 7 * s); c.restore();
}
function chest(c, x, y, s, open = true) {
    c.save(); c.translate(x, y); dropShadow(c, 0, 4, 80 * s, 13 * s, 0.4);
    const w = 120 * s, h = 62 * s;
    const body = c.createLinearGradient(0, -h, 0, 0); body.addColorStop(0, '#8d5a2b'); body.addColorStop(1, '#4f2f14');
    c.fillStyle = body; rr(c, -w / 2, -h, w, h, 5 * s); c.fill(); c.strokeStyle = 'rgba(12,6,2,0.9)'; c.lineWidth = 2.6 * s; c.stroke();
    if (open) { glow(c, 0, -h - 12 * s, 100 * s, '#ffd45e', 0.7); c.fillStyle = '#ffd45e'; c.beginPath(); c.ellipse(0, -h, w * 0.46, 11 * s, 0, 0, Math.PI * 2); c.fill(); for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#f6c244' : '#ffe58a'; c.beginPath(); c.ellipse(-44 * s + i * 12.5 * s, -h - 6 * s - (i % 3) * 5 * s, 9 * s, 5 * s, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(80,45,5,0.8)'; c.lineWidth = 1.4 * s; c.stroke(); } }
    const lid = c.createLinearGradient(0, -h - 30 * s, 0, -h); lid.addColorStop(0, '#a46a34'); lid.addColorStop(1, '#6a4120');
    c.fillStyle = lid; c.beginPath(); if (open) { c.moveTo(-w / 2, -h); c.lineTo(-w / 2 + 6 * s, -h - 46 * s); c.quadraticCurveTo(0, -h - 62 * s, w / 2 - 6 * s, -h - 46 * s); c.lineTo(w / 2, -h); } else { c.moveTo(-w / 2, -h); c.quadraticCurveTo(0, -h - 40 * s, w / 2, -h); } c.closePath(); c.fill(); c.strokeStyle = 'rgba(12,6,2,0.9)'; c.stroke();
    c.fillStyle = '#6b6e75'; for (const bx of [-w * 0.34, w * 0.34]) c.fillRect(bx - 5 * s, -h, 10 * s, h);
    c.fillStyle = '#d6ae52'; rr(c, -9 * s, -h + 6 * s, 18 * s, 22 * s, 3 * s); c.fill(); c.strokeStyle = 'rgba(12,6,2,0.9)'; c.stroke();
    c.restore();
}

// ── folk ────────────────────────────────────────────────────────────────
/** a cartoon NPC bust behind a counter. opts: robe, hat('turban'|'cap'|'hood'|'none'|'bandana'|'helm'), skin, beard, apron, wave, face */
function npc(c, x, y, s, o = {}) {
    const robe = o.robe || '#7a2f6a', skin = o.skin || '#e0b088', hat = o.hat || 'turban';
    c.save(); c.translate(x, y);
    // torso
    const tg = c.createLinearGradient(-60 * s, 0, 60 * s, 0); tg.addColorStop(0, tone(robe, -0.3)); tg.addColorStop(0.4, tone(robe, 0.15)); tg.addColorStop(1, tone(robe, -0.35));
    c.fillStyle = tg; c.beginPath(); c.moveTo(-62 * s, 0); c.quadraticCurveTo(-66 * s, -108 * s, -26 * s, -128 * s); c.lineTo(26 * s, -128 * s); c.quadraticCurveTo(66 * s, -108 * s, 62 * s, 0); c.closePath(); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 3 * s; c.stroke();
    if (o.apron) { c.fillStyle = o.apron; c.beginPath(); c.moveTo(-34 * s, 0); c.lineTo(-30 * s, -104 * s); c.lineTo(30 * s, -104 * s); c.lineTo(34 * s, 0); c.closePath(); c.fill(); c.stroke(); }
    else { c.fillStyle = '#d6ae52'; c.fillRect(-4 * s, -128 * s, 8 * s, 128 * s); c.strokeStyle = 'rgba(14,8,4,0.6)'; c.lineWidth = 1.6 * s; c.strokeRect(-4 * s, -128 * s, 8 * s, 128 * s); }
    // neck + head
    c.fillStyle = tone(skin, -0.25); c.fillRect(-12 * s, -140 * s, 24 * s, 18 * s);
    const hg = c.createRadialGradient(-8 * s, -176 * s, 4 * s, 0, -168 * s, 46 * s); hg.addColorStop(0, tone(skin, 0.25)); hg.addColorStop(1, tone(skin, -0.22));
    c.fillStyle = hg; c.beginPath(); c.ellipse(0, -168 * s, 36 * s, 42 * s, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 3 * s; c.stroke();
    for (const ex of [-1, 1]) { c.fillStyle = tone(skin, -0.12); c.beginPath(); c.ellipse(ex * 36 * s, -166 * s, 7 * s, 11 * s, 0, 0, Math.PI * 2); c.fill(); c.stroke(); }
    // face
    const blink = o.blink;
    for (const ex of [-1, 1]) { if (blink) { c.strokeStyle = '#1a0f08'; c.lineWidth = 3 * s; c.beginPath(); c.arc(ex * 14 * s, -172 * s, 6 * s, 0.1, Math.PI - 0.1); c.stroke(); } else { c.fillStyle = '#fff'; c.beginPath(); c.ellipse(ex * 14 * s, -172 * s, 8 * s, 9 * s, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 2 * s; c.stroke(); c.fillStyle = o.eye || '#2a4a2a'; c.beginPath(); c.arc(ex * 14 * s + 1 * s, -171 * s, 4.6 * s, 0, Math.PI * 2); c.fill(); c.fillStyle = '#0a0a0a'; c.beginPath(); c.arc(ex * 14 * s + 1 * s, -171 * s, 2.2 * s, 0, Math.PI * 2); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(ex * 14 * s - 1 * s, -174 * s, 1.5 * s, 0, Math.PI * 2); c.fill(); }
        c.strokeStyle = o.brow || '#3a2414'; c.lineWidth = 4 * s; c.lineCap = 'round'; c.beginPath(); c.moveTo(ex * 6 * s, -186 * s + (ex > 0 ? -2 : 2) * s); c.lineTo(ex * 24 * s, -184 * s - (ex > 0 ? 2 : -2) * s); c.stroke(); }
    c.fillStyle = tone(skin, -0.18); c.beginPath(); c.moveTo(0, -172 * s); c.quadraticCurveTo(10 * s, -156 * s, 2 * s, -152 * s); c.quadraticCurveTo(-4 * s, -152 * s, -2 * s, -158 * s); c.fill();
    if (o.beard) { c.fillStyle = o.beard; c.beginPath(); c.moveTo(-34 * s, -158 * s); c.quadraticCurveTo(-30 * s, -112 * s, 0, -106 * s); c.quadraticCurveTo(30 * s, -112 * s, 34 * s, -158 * s); c.quadraticCurveTo(18 * s, -142 * s, 0, -146 * s); c.quadraticCurveTo(-18 * s, -142 * s, -34 * s, -158 * s); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 2.4 * s; c.stroke(); }
    c.strokeStyle = '#4a2418'; c.lineWidth = 3 * s; c.beginPath(); c.arc(0, -150 * s, o.beard ? 0.1 : 9 * s, 0.15, Math.PI - 0.15); if (!o.beard) c.stroke();
    if (o.mustache) { c.fillStyle = o.mustache; c.beginPath(); c.moveTo(0, -156 * s); c.quadraticCurveTo(-18 * s, -164 * s, -26 * s, -150 * s); c.quadraticCurveTo(-14 * s, -150 * s, 0, -150 * s); c.quadraticCurveTo(14 * s, -150 * s, 26 * s, -150 * s); c.quadraticCurveTo(18 * s, -164 * s, 0, -156 * s); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.8)'; c.lineWidth = 1.8 * s; c.stroke(); }
    // headwear
    if (hat === 'turban') { const tg2 = c.createLinearGradient(-40 * s, 0, 40 * s, 0); const tc = o.hatColor || '#e0b23a'; tg2.addColorStop(0, tone(tc, -0.3)); tg2.addColorStop(0.5, tone(tc, 0.3)); tg2.addColorStop(1, tone(tc, -0.35)); c.fillStyle = tg2; c.beginPath(); c.ellipse(0, -198 * s, 42 * s, 26 * s, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 3 * s; c.stroke(); c.strokeStyle = 'rgba(14,8,4,0.4)'; c.lineWidth = 2 * s; for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(i * 15 * s, -222 * s); c.quadraticCurveTo(i * 22 * s, -198 * s, i * 12 * s, -175 * s); c.stroke(); } c.fillStyle = '#c0262d'; c.beginPath(); c.arc(0, -206 * s, 8 * s, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#14100c'; c.lineWidth = 2 * s; c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -226 * s); c.quadraticCurveTo(10 * s, -250 * s, 2 * s, -270 * s); c.quadraticCurveTo(-4 * s, -246 * s, 0, -226 * s); c.fill(); c.stroke(); }
    else if (hat === 'cap') { c.fillStyle = o.hatColor || '#2f6a44'; c.beginPath(); c.ellipse(0, -194 * s, 38 * s, 20 * s, 0, Math.PI, 0); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 3 * s; c.stroke(); c.fillStyle = tone(o.hatColor || '#2f6a44', -0.2); rr(c, -42 * s, -196 * s, 84 * s, 12 * s, 5 * s); c.fill(); c.stroke(); }
    else if (hat === 'hood') { c.fillStyle = o.hatColor || robe; c.beginPath(); c.moveTo(-48 * s, -140 * s); c.quadraticCurveTo(-54 * s, -226 * s, 0, -232 * s); c.quadraticCurveTo(54 * s, -226 * s, 48 * s, -140 * s); c.quadraticCurveTo(40 * s, -170 * s, 32 * s, -188 * s); c.quadraticCurveTo(0, -206 * s, -32 * s, -188 * s); c.quadraticCurveTo(-40 * s, -170 * s, -48 * s, -140 * s); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 3 * s; c.stroke(); }
    else if (hat === 'bandana') { c.fillStyle = o.hatColor || '#b3342a'; c.beginPath(); c.ellipse(0, -194 * s, 38 * s, 17 * s, 0, Math.PI, 0); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 3 * s; c.stroke(); c.fillRect(-38 * s, -196 * s, 76 * s, 12 * s); c.strokeRect(-38 * s, -196 * s, 76 * s, 12 * s); c.beginPath(); c.moveTo(34 * s, -190 * s); c.lineTo(58 * s, -176 * s); c.lineTo(40 * s, -184 * s); c.fillStyle = o.hatColor || '#b3342a'; c.fill(); c.stroke(); }
    else if (hat === 'helm') { c.fillStyle = '#9aa4b0'; c.beginPath(); c.arc(0, -178 * s, 40 * s, Math.PI, 0); c.lineTo(40 * s, -168 * s); c.lineTo(-40 * s, -168 * s); c.closePath(); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 3 * s; c.stroke(); c.fillStyle = '#b3342a'; c.beginPath(); c.moveTo(-8 * s, -218 * s); c.quadraticCurveTo(0, -250 * s, 8 * s, -218 * s); c.fill(); c.stroke(); }
    else if (hat === 'nurse') { c.fillStyle = '#f4f1ea'; c.beginPath(); c.moveTo(-34 * s, -192 * s); c.lineTo(-30 * s, -224 * s); c.lineTo(30 * s, -224 * s); c.lineTo(34 * s, -192 * s); c.closePath(); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 3 * s; c.stroke(); c.fillStyle = '#c0262d'; c.fillRect(-4 * s, -218 * s, 8 * s, 20 * s); c.fillRect(-10 * s, -212 * s, 20 * s, 8 * s); }
    // arms: resting on counter; optional wave
    for (const sd of [-1, 1]) {
        c.save(); c.translate(sd * 58 * s, -96 * s);
        const wave = o.wave && sd === 1;
        c.rotate(wave ? -0.9 : sd * 0.35); c.fillStyle = tone(robe, 0.05); rr(c, -14 * s, -8 * s, 28 * s, 74 * s, 12 * s); c.fill(); c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 3 * s; c.stroke();
        c.fillStyle = skin; c.beginPath(); c.arc(0, 72 * s, 14 * s, 0, Math.PI * 2); c.fill(); c.stroke(); c.restore();
    }
    c.restore();
}

function cat(c, x, y, s, col = '#d98a3a') {
    c.save(); c.translate(x, y); dropShadow(c, 0, 2, 36 * s, 7 * s, 0.3);
    c.fillStyle = col; c.strokeStyle = 'rgba(14,8,4,0.9)'; c.lineWidth = 2.4 * s;
    c.beginPath(); c.ellipse(0, -22 * s, 30 * s, 22 * s, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(26 * s, -10 * s); c.quadraticCurveTo(60 * s, -4 * s, 50 * s, -40 * s); c.lineWidth = 7 * s; c.strokeStyle = col; c.stroke(); c.lineWidth = 2.4 * s; c.strokeStyle = 'rgba(14,8,4,0.9)';
    c.fillStyle = col; c.beginPath(); c.ellipse(-22 * s, -50 * s, 20 * s, 18 * s, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(-22 * s + sd * 18 * s, -60 * s); c.lineTo(-22 * s + sd * 14 * s, -80 * s); c.lineTo(-22 * s + sd * 3 * s, -64 * s); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#e8a0a0'; c.beginPath(); c.moveTo(-22 * s + sd * 14 * s, -64 * s); c.lineTo(-22 * s + sd * 13 * s, -74 * s); c.lineTo(-22 * s + sd * 7 * s, -65 * s); c.fill(); c.fillStyle = col; }
    c.strokeStyle = 'rgba(120,60,10,0.6)'; c.lineWidth = 2.4 * s; for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(-6 * s + i * 9 * s, -42 * s); c.lineTo(-2 * s + i * 9 * s, -26 * s); c.stroke(); }
    for (const sd of [-1, 1]) { c.fillStyle = '#9be28a'; c.beginPath(); c.ellipse(-22 * s + sd * 8 * s, -52 * s, 4.5 * s, 5.5 * s, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = '#111'; c.beginPath(); c.ellipse(-22 * s + sd * 8 * s, -52 * s, 1.6 * s, 4 * s, 0, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#e8a0a0'; c.beginPath(); c.arc(-22 * s, -44 * s, 2.6 * s, 0, Math.PI * 2); c.fill();
    c.restore();
}

/** the long wooden counter / bench the folk stand behind. returns the top-surface y. */
function counter(c, x, y, w, h, col = '#8a5a2e', seed = 4, o = {}) {
    const top = o.top || 34;
    c.save();
    c.fillStyle = 'rgba(10,5,2,0.4)'; c.beginPath(); c.ellipse(x + w / 2, y + h + 6, w * 0.52, 16, 0, 0, Math.PI * 2); c.fill();
    // front
    plankWall(c, x, y, w, h, tone(col, -0.12), seed, 74);
    c.fillStyle = 'rgba(0,0,0,0.30)'; c.fillRect(x, y + h - 14, w, 14);
    // carved panels
    c.strokeStyle = 'rgba(255,225,170,0.22)'; c.lineWidth = 3; for (let px = x + 28; px < x + w - 60; px += 190) { rr(c, px, y + 18, 150, h - 44, 10); c.stroke(); }
    // top slab (lit)
    const g = c.createLinearGradient(0, y - top, 0, y); g.addColorStop(0, tone(col, 0.3)); g.addColorStop(1, tone(col, 0.05));
    c.fillStyle = g; rr(c, x - 18, y - top, w + 36, top + 6, 8); c.fill(); c.strokeStyle = 'rgba(15,8,3,0.9)'; c.lineWidth = 3; c.stroke();
    c.strokeStyle = 'rgba(255,240,200,0.35)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 10, y - top + 6); c.lineTo(x + w + 10, y - top + 6); c.stroke();
    c.restore();
    return y - top + 8;
}

function vignette(c, W, H, a = 0.5) { const g = c.createRadialGradient(W / 2, H * 0.42, H * 0.3, W / 2, H * 0.45, H * 0.95); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(8,4,2,${a})`); c.fillStyle = g; c.fillRect(0, 0, W, H); }


// ── pack sprites (owner 2026-12-13: "remove the people you drew, use real asset packs") ──────────────────────
// Dungeon Crawl Stone Soup tiles (CC0, https://github.com/crawl/crawl) in core/rpgasset/interior_npcs/, logged in ASSET_LICENSES.md.
// Drawn nearest-neighbour so the pixels stay crisp; anchored bottom-centre on (x, y) so callers place feet on the floor.
const _spriteCache = new Map();
function _loadSprite(name) {
    if (_spriteCache.has(name)) return _spriteCache.get(name);
    let img = null;
    try { const { Image } = require('canvas'); img = new Image(); img.src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'rpgasset', 'interior_npcs', name + '.png')); } catch (e) { img = null; }
    _spriteCache.set(name, img); return img;
}
function sprite(c, name, x, y, scale = 8, o = {}) {
    const img = _loadSprite(name); if (!img) return false;
    const w = img.width * scale, h = img.height * scale;
    dropShadow(c, x, y - 2, w * 0.36, w * 0.07, 0.5);
    c.save(); c.imageSmoothingEnabled = false; c.translate(x, y + (o.bob ? Math.sin((o.t || 0) * Math.PI * 2) * o.bob : 0));
    if (o.flip) c.scale(-1, 1);
    c.drawImage(img, -w / 2, -h, w, h); c.restore();
    return { w, h, top: y - h };
}


// ── pack tiles for the room BACKGROUNDS (same CC0 Dungeon Crawl set, core/rpgasset/interior_tiles/) ───────────
const _tileCache = new Map();
function _tilePattern(c, name, scale) {
    const key = name + '@' + scale; let p = _tileCache.get(key);
    if (p === undefined) {
        p = null;
        try {
            const { Image, createCanvas } = require('canvas'); const img = new Image();
            img.src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', '..', 'rpgasset', 'interior_tiles', name + '.png'));
            const cv = createCanvas(img.width * scale, img.height * scale), x = cv.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(img, 0, 0, cv.width, cv.height); p = cv;
        } catch (e) { p = null; }
        _tileCache.set(key, p);
    }
    return p ? c.createPattern(p, 'repeat') : null;
}
/** back wall from a tile; returns false when the tile is missing so the caller can fall back to the drawn wall */
function tileWall(c, name, x, y, w, h, o = {}) {
    const pat = _tilePattern(c, name, o.scale || 3); if (!pat) return false;
    c.save(); c.fillStyle = pat; c.fillRect(x, y, w, h);
    if (o.tint) { c.fillStyle = o.tint; c.fillRect(x, y, w, h); }
    const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, 'rgba(0,0,0,0.42)'); g.addColorStop(0.55, 'rgba(0,0,0,0.1)'); g.addColorStop(1, 'rgba(0,0,0,0.3)');
    c.fillStyle = g; c.fillRect(x, y, w, h); c.restore(); return true;
}
function tileFloor(c, name, W, y0, y1, o = {}) {
    const pat = _tilePattern(c, name, o.scale || 3); if (!pat) return false;
    c.save(); c.fillStyle = pat; c.fillRect(0, y0, W, y1 - y0);
    if (o.tint) { c.fillStyle = o.tint; c.fillRect(0, y0, W, y1 - y0); }
    const g = c.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, 'rgba(0,0,0,0.5)'); g.addColorStop(0.35, 'rgba(0,0,0,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0.05)');
    c.fillStyle = g; c.fillRect(0, y0, W, y1 - y0);
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, y0 - 3, W, 6); c.restore(); return true;
}

module.exports = { tileWall, tileFloor, sprite, mulberry32, tone, rgba, rr, glow, dropShadow, vgrad, plankWall, stoneWall, plankFloor, flagFloor, lightShafts, dust, sparkle, lantern, bottle, scroll, bookStack, helmet, shield, sword, barrel, crate, sack, coinPile, chest, npc, cat, counter, vignette };
