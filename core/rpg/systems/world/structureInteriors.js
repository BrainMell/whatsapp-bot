'use strict';
// ═══════════════════════════════════════════════════════════════════════════
//  STRUCTURE INTERIORS — detailed "step inside" scenes for the base cards
//  (owner 2026-12-13: "the shop tobatiled af … very very detailed … same with
//  all the others"). One painter per structure; the info panel, result ribbon
//  and purchase receipt are drawn afterwards by structureScenes.drawPanel.
//
//  paint(ctx, W, H, type, { lvl, seed, activity, tint, phase }) → true when the
//  type has an interior (shop, alchemy, blacksmith, medbay, barracks).
//  Everything is procedural so it renders anywhere node-canvas does.
// ═══════════════════════════════════════════════════════════════════════════
const KT = require('./interiorKit');
const { mulberry32, tone, rgba, rr, glow, dropShadow, vgrad } = KT;

const SCENE_H = 728;                 // the panel starts below this line
const TYPES = new Set(['shop', 'alchemy', 'blacksmith', 'medbay', 'barracks']);

// ── shared furniture ─────────────────────────────────────────────────────
function beams(c, W, y, col = '#4a2f18') {
    c.save();
    for (const x of [0, W * 0.5 - 24, W - 48]) { c.fillStyle = vgrad(c, y, y + 460, [[0, tone(col, -0.2)], [1, tone(col, 0.05)]]); c.fillRect(x, y, 48, 470); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(x + 40, y, 8, 470); c.fillStyle = 'rgba(255,225,170,0.12)'; c.fillRect(x, y, 5, 470); }
    c.fillStyle = vgrad(c, y, y + 56, [[0, tone(col, 0.1)], [1, tone(col, -0.3)]]); c.fillRect(0, y, W, 56);
    c.strokeStyle = 'rgba(10,5,2,0.7)'; c.lineWidth = 3; c.strokeRect(0, y, W, 56);
    c.fillStyle = 'rgba(255,225,170,0.14)'; c.fillRect(0, y + 4, W, 4);
    c.restore();
}
function windowArch(c, x, y, w, h, sky = ['#9fd6ff', '#e8f6ff'], frame = '#4a2f18') {
    c.save();
    c.beginPath(); c.moveTo(x, y + h); c.lineTo(x, y + w / 2); c.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); c.lineTo(x + w, y + h); c.closePath();
    c.save(); c.clip(); const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, sky[0]); g.addColorStop(1, sky[1]); c.fillStyle = g; c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.8)'; for (const [cx, cy, r] of [[0.3, 0.3, 0.16], [0.62, 0.22, 0.12], [0.7, 0.45, 0.14]]) { c.beginPath(); c.arc(x + w * cx, y + h * cy, w * r, 0, Math.PI * 2); c.arc(x + w * (cx + 0.1), y + h * cy + 4, w * r * 0.8, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#4f8a52'; c.beginPath(); c.moveTo(x, y + h); c.quadraticCurveTo(x + w * 0.4, y + h * 0.66, x + w, y + h * 0.78); c.lineTo(x + w, y + h); c.fill(); c.restore();
    c.strokeStyle = frame; c.lineWidth = 14; c.stroke(); c.strokeStyle = 'rgba(10,5,2,0.8)'; c.lineWidth = 3; c.stroke();
    c.strokeStyle = frame; c.lineWidth = 9; c.beginPath(); c.moveTo(x + w / 2, y); c.lineTo(x + w / 2, y + h); c.moveTo(x, y + h * 0.5); c.lineTo(x + w, y + h * 0.5); c.stroke();
    c.fillStyle = tone(frame, 0.1); c.fillRect(x - 14, y + h, w + 28, 14); c.strokeStyle = 'rgba(10,5,2,0.8)'; c.lineWidth = 2.4; c.strokeRect(x - 14, y + h, w + 28, 14);
    c.restore();
}
function shelfBoard(c, x, y, w, col = '#6a4426') {
    c.save(); c.fillStyle = 'rgba(8,4,2,0.35)'; c.fillRect(x + 4, y + 14, w, 18);
    c.fillStyle = vgrad(c, y, y + 16, [[0, tone(col, 0.25)], [1, tone(col, -0.15)]]); rr(c, x, y, w, 16, 3); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.4; c.stroke();
    c.fillStyle = tone(col, -0.2);
    for (const bx of [x + 16, x + w - 34]) { c.beginPath(); c.moveTo(bx, y + 16); c.lineTo(bx + 18, y + 16); c.lineTo(bx + 18, y + 24); c.lineTo(bx, y + 52); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.85)'; c.lineWidth = 2; c.stroke(); }
    c.restore();
}
function hangingSign(c, x, y, label, col = '#7a4a22', lit = '#f6d56a', w = 210, h = 74) {
    c.save();
    c.strokeStyle = '#2a1e12'; c.lineWidth = 4; c.beginPath(); c.moveTo(x - w * 0.36, y - 70); c.lineTo(x - w * 0.36, y); c.moveTo(x + w * 0.36, y - 70); c.lineTo(x + w * 0.36, y); c.stroke();
    c.fillStyle = 'rgba(8,4,2,0.35)'; rr(c, x - w / 2 + 6, y + 8, w, h, 10); c.fill();
    c.fillStyle = vgrad(c, y, y + h, [[0, tone(col, 0.2)], [1, tone(col, -0.25)]]); rr(c, x - w / 2, y, w, h, 10); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3.5; c.stroke();
    c.strokeStyle = lit; c.lineWidth = 2; rr(c, x - w / 2 + 7, y + 7, w - 14, h - 14, 6); c.stroke();
    c.fillStyle = lit; c.textAlign = 'center'; c.textBaseline = 'middle'; let fs = 38; c.font = `${fs}px "Cinzel Deco", Cinzel`; while (fs > 18 && c.measureText(label).width > w - 36) { fs -= 2; c.font = `${fs}px "Cinzel Deco", Cinzel`; } c.fillText(label, x, y + h / 2 + 2);
    c.restore();
}
function herbBundle(c, x, y, s, col = '#5d9a4c', n = 7) { c.save(); c.translate(x, y); c.strokeStyle = '#6a4a2a'; c.lineWidth = 2.5 * s; c.beginPath(); c.moveTo(0, -30 * s); c.lineTo(0, 0); c.stroke(); for (let i = 0; i < n; i++) { const a = (i / (n - 1) - 0.5) * 1.1; c.save(); c.rotate(a); c.fillStyle = tone(col, (i % 2 ? 0.12 : -0.12)); c.beginPath(); c.ellipse(0, 24 * s, 7 * s, 26 * s, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(10,25,8,0.7)'; c.lineWidth = 1.4 * s; c.stroke(); c.restore(); } c.fillStyle = '#b8863a'; rr(c, -6 * s, -4 * s, 12 * s, 8 * s, 2 * s); c.fill(); c.restore(); }
function chandelier(c, x, y, s, n = 6) {
    c.save(); c.strokeStyle = '#2a2018'; c.lineWidth = 4; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, y); c.stroke();
    c.lineWidth = 7 * s; c.beginPath(); c.ellipse(x, y + 22 * s, 130 * s, 24 * s, 0, 0, Math.PI * 2); c.strokeStyle = '#2a2018'; c.stroke(); c.lineWidth = 3 * s; c.strokeStyle = '#8a7048'; c.stroke();
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, cx = x + Math.cos(a) * 130 * s, cy = y + 22 * s + Math.sin(a) * 24 * s; c.fillStyle = '#efe3bb'; rr(c, cx - 5 * s, cy - 24 * s, 10 * s, 24 * s, 3 * s); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.8)'; c.lineWidth = 1.6; c.stroke(); c.fillStyle = '#ffb94a'; c.beginPath(); c.ellipse(cx, cy - 30 * s, 5 * s, 9 * s, 0, 0, Math.PI * 2); c.fill(); glow(c, cx, cy - 30 * s, 70 * s, '#ffb94a', 0.35); }
    c.restore();
}
function weaponRack(c, x, y, w, s = 1, rng = mulberry32(5)) {
    c.save(); c.translate(x, y);
    c.fillStyle = '#5a3a1e'; for (const px of [0, w - 14]) { rr(c, px, -120 * s, 14, 120 * s, 3); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.2; c.stroke(); }
    c.fillStyle = '#6a4426'; for (const py of [-96 * s, -48 * s]) { rr(c, -8, py, w + 16, 14, 3); c.fill(); c.stroke(); }
    const n = Math.floor(w / 46);
    for (let i = 0; i < n; i++) { const px = 36 + i * ((w - 60) / Math.max(1, n - 1)); const k = i % 3; if (k === 0) KT.sword(c, px, -40 * s, 78 * s, 0, 0.8 * s, '#cfd6df'); else if (k === 1) { c.strokeStyle = '#6a4426'; c.lineWidth = 7 * s; c.beginPath(); c.moveTo(px, 0); c.lineTo(px + 6, -150 * s); c.stroke(); c.fillStyle = '#cfd6df'; c.beginPath(); c.moveTo(px + 6, -150 * s); c.lineTo(px - 6, -170 * s); c.lineTo(px + 18, -170 * s); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 1.8; c.stroke(); } else { c.strokeStyle = '#5a3a1e'; c.lineWidth = 6 * s; c.beginPath(); c.arc(px, -66 * s, 36 * s, -1.1, 1.1); c.stroke(); c.strokeStyle = '#e8d8a8'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(px + 15 * s, -96 * s); c.lineTo(px + 15 * s, -36 * s); c.stroke(); } }
    c.restore();
}
function anvil(c, x, y, s, hot = false) {
    c.save(); c.translate(x, y); dropShadow(c, 0, 4, 86 * s, 14 * s, 0.45);
    c.fillStyle = '#6a4426'; c.beginPath(); c.moveTo(-40 * s, 0); c.lineTo(-28 * s, -64 * s); c.lineTo(28 * s, -64 * s); c.lineTo(40 * s, 0); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3; c.stroke();
    const g = c.createLinearGradient(0, -130 * s, 0, -64 * s); g.addColorStop(0, '#9aa2ad'); g.addColorStop(0.5, '#5d6570'); g.addColorStop(1, '#2d3138');
    c.fillStyle = g; c.beginPath(); c.moveTo(-82 * s, -112 * s); c.lineTo(-44 * s, -112 * s); c.lineTo(-36 * s, -126 * s); c.lineTo(58 * s, -126 * s); c.lineTo(58 * s, -102 * s); c.lineTo(36 * s, -96 * s); c.lineTo(26 * s, -64 * s); c.lineTo(-26 * s, -64 * s); c.lineTo(-30 * s, -96 * s); c.lineTo(-44 * s, -100 * s); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(-30 * s, -124 * s, 84 * s, 4 * s);
    if (hot) { c.fillStyle = '#ff8a2a'; rr(c, -10 * s, -138 * s, 56 * s, 14 * s, 5 * s); c.fill(); c.strokeStyle = '#2a1008'; c.lineWidth = 2; c.stroke(); glow(c, 18 * s, -130 * s, 90 * s, '#ff7a22', 0.7); }
    c.restore();
}
function forge(c, x, y, w, h, hot = 1) {
    c.save();
    KT.stoneWall(c, x, y, w, h, '#6b625a', 11, 78, 40);
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(x, y, 14, h); c.fillRect(x + w - 14, y, 14, h);
    // hood
    c.fillStyle = '#4a433d'; c.beginPath(); c.moveTo(x - 20, y + 6); c.lineTo(x + w + 20, y + 6); c.lineTo(x + w * 0.78, y - 130); c.lineTo(x + w * 0.22, y - 130); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3.5; c.stroke();
    c.fillStyle = '#3b3631'; c.fillRect(x + w * 0.38, y - 400, w * 0.24, 280); c.strokeRect(x + w * 0.38, y - 400, w * 0.24, 280);
    // mouth
    const mx = x + w * 0.16, mw = w * 0.68, my = y + h * 0.22, mh = h * 0.58;
    c.fillStyle = '#120806'; c.beginPath(); c.moveTo(mx, my + mh); c.lineTo(mx, my + mh * 0.3); c.arc(mx + mw / 2, my + mh * 0.3, mw / 2, Math.PI, 0); c.lineTo(mx + mw, my + mh); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.95)'; c.lineWidth = 4; c.stroke();
    const fg = c.createRadialGradient(mx + mw / 2, my + mh * 0.95, 6, mx + mw / 2, my + mh * 0.85, mw * 0.62); fg.addColorStop(0, '#fff3a0'); fg.addColorStop(0.3, '#ffb02e'); fg.addColorStop(0.7, '#e1561a'); fg.addColorStop(1, 'rgba(140,30,10,0)');
    c.save(); c.clip(); c.fillStyle = fg; c.fillRect(mx, my, mw, mh); c.restore();
    c.save(); c.beginPath(); c.rect(mx, my, mw, mh); c.clip();
    for (let i = 0; i < 7; i++) { const fx = mx + mw * (0.12 + i * 0.13); c.fillStyle = i % 2 ? '#ffd45e' : '#ff8a2a'; c.beginPath(); c.moveTo(fx - 22, my + mh); c.quadraticCurveTo(fx - 8, my + mh * 0.5, fx + 2, my + mh * (0.25 + (i % 3) * 0.08)); c.quadraticCurveTo(fx + 14, my + mh * 0.5, fx + 22, my + mh); c.closePath(); c.fill(); }
    c.restore();
    glow(c, mx + mw / 2, my + mh * 0.7, mw * 1.3 * hot, '#ff7a22', 0.55 * hot);
    // coals
    c.fillStyle = '#ff5a1a'; for (let i = 0; i < 10; i++) { c.beginPath(); c.arc(mx + 14 + i * (mw - 28) / 9, my + mh - 6 - (i % 3) * 3, 7, 0, Math.PI * 2); c.fill(); }
    c.restore();
}
function cauldron(c, x, y, s, liquid = '#7ce07c', t = 0) {
    c.save(); c.translate(x, y); dropShadow(c, 0, 6, 100 * s, 16 * s, 0.45);
    glow(c, 0, -20 * s, 130 * s, '#ff7a22', 0.28);
    c.fillStyle = '#4a2a14'; for (const lx of [-58, 0, 58]) { c.fillRect(lx * s - 5 * s, -16 * s, 10 * s, 18 * s); } // log hint
    const g = c.createRadialGradient(-28 * s, -80 * s, 8 * s, 0, -60 * s, 110 * s); g.addColorStop(0, '#5b6068'); g.addColorStop(0.5, '#2a2d33'); g.addColorStop(1, '#101114');
    c.fillStyle = g; c.beginPath(); c.moveTo(-86 * s, -78 * s); c.bezierCurveTo(-112 * s, -10 * s, -50 * s, 8 * s, 0, 8 * s); c.bezierCurveTo(50 * s, 8 * s, 112 * s, -10 * s, 86 * s, -78 * s); c.closePath(); c.fill(); c.strokeStyle = 'rgba(5,5,6,0.95)'; c.lineWidth = 4; c.stroke();
    c.fillStyle = '#3b3f46'; c.beginPath(); c.ellipse(0, -80 * s, 96 * s, 22 * s, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    const lg = c.createRadialGradient(0, -80 * s, 4, 0, -80 * s, 82 * s); lg.addColorStop(0, tone(liquid, 0.6)); lg.addColorStop(0.6, liquid); lg.addColorStop(1, tone(liquid, -0.4));
    c.fillStyle = lg; c.beginPath(); c.ellipse(0, -80 * s, 80 * s, 16 * s, 0, 0, Math.PI * 2); c.fill();
    glow(c, 0, -90 * s, 150 * s, liquid, 0.5);
    c.fillStyle = 'rgba(255,255,255,0.7)'; for (const [bx, by, br] of [[-30, -84, 8], [14, -80, 11], [40, -86, 6], [-8, -90, 5]]) { c.beginPath(); c.arc(bx * s, by * s, br * s, 0, Math.PI * 2); c.fill(); c.strokeStyle = tone(liquid, -0.3); c.lineWidth = 1.5; c.stroke(); }
    for (const sx of [-1, 1]) { c.strokeStyle = '#1a1c20'; c.lineWidth = 8 * s; c.beginPath(); c.arc(sx * 94 * s, -62 * s, 14 * s, 0, Math.PI * 2); c.stroke(); }
    c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 5 * s; c.beginPath(); c.moveTo(-70 * s, -60 * s); c.quadraticCurveTo(-76 * s, -30 * s, -50 * s, -12 * s); c.stroke();
    // rising steam
    c.strokeStyle = rgba(liquid, 0.5); c.lineWidth = 8 * s; c.lineCap = 'round'; for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(i * 30 * s, -96 * s); c.bezierCurveTo(i * 30 * s + 18 * s, -140 * s, i * 30 * s - 20 * s, -180 * s, i * 30 * s + 10 * s, -230 * s); c.stroke(); }
    c.restore();
}
function summonCircle(c, x, y, rx, ry, color = '#9b7bff', hot = false) {
    c.save(); c.translate(x, y);
    glow(c, 0, 0, rx * 1.3, color, hot ? 0.6 : 0.32);
    c.lineWidth = 5; c.strokeStyle = rgba(color, 0.95);
    for (const k of [1, 0.78, 0.56]) { c.beginPath(); c.ellipse(0, 0, rx * k, ry * k, 0, 0, Math.PI * 2); c.stroke(); }
    c.lineWidth = 3; for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * (Math.PI * 2 / 5), b = a + Math.PI * 4 / 5; c.beginPath(); c.moveTo(Math.cos(a) * rx * 0.78, Math.sin(a) * ry * 0.78); c.lineTo(Math.cos(b) * rx * 0.78, Math.sin(b) * ry * 0.78); c.stroke(); }
    c.fillStyle = rgba(color, 0.95); for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; c.beginPath(); c.arc(Math.cos(a) * rx * 0.89, Math.sin(a) * ry * 0.89, 5, 0, Math.PI * 2); c.fill(); }
    c.restore();
}
function bed(c, x, y, s, flip = false) {
    c.save(); c.translate(x, y); if (flip) c.scale(-1, 1); dropShadow(c, 20 * s, 4, 130 * s, 16 * s, 0.38);
    c.fillStyle = '#6a4426'; rr(c, -8 * s, -90 * s, 20 * s, 96 * s, 4 * s); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3; c.stroke();
    c.fillStyle = '#7a4f2c'; rr(c, -8 * s, -44 * s, 250 * s, 30 * s, 5 * s); c.fill(); c.stroke();
    c.fillStyle = '#f2ecdc'; rr(c, 4 * s, -62 * s, 232 * s, 26 * s, 9 * s); c.fill(); c.stroke();
    c.fillStyle = '#4f8ac8'; rr(c, 76 * s, -70 * s, 160 * s, 36 * s, 9 * s); c.fill(); c.stroke(); c.strokeStyle = 'rgba(255,255,255,0.4)'; c.lineWidth = 2; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo((92 + i * 38) * s, -66 * s); c.lineTo((92 + i * 38) * s, -38 * s); c.stroke(); }
    c.fillStyle = '#fff'; rr(c, 14 * s, -84 * s, 54 * s, 28 * s, 12 * s); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.6; c.stroke();
    c.restore();
}
function medCross(c, x, y, s) { c.save(); c.translate(x, y); c.fillStyle = '#f4f1ea'; c.beginPath(); c.arc(0, 0, 40 * s, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.85)'; c.lineWidth = 4; c.stroke(); c.fillStyle = '#d63a3a'; rr(c, -9 * s, -28 * s, 18 * s, 56 * s, 3); c.fill(); rr(c, -28 * s, -9 * s, 56 * s, 18 * s, 3); c.fill(); c.restore(); }
function dummy(c, x, y, s) { c.save(); c.translate(x, y); dropShadow(c, 0, 3, 46 * s, 9 * s, 0.35); c.fillStyle = '#6a4426'; rr(c, -7 * s, -150 * s, 14 * s, 150 * s, 3); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.6; c.stroke(); rr(c, -54 * s, -118 * s, 108 * s, 13 * s, 4); c.fill(); c.stroke(); const g = c.createRadialGradient(-10 * s, -126 * s, 4, 0, -112 * s, 56 * s); g.addColorStop(0, '#e8d09a'); g.addColorStop(1, '#a8885a'); c.fillStyle = g; rr(c, -30 * s, -150 * s, 60 * s, 74 * s, 22 * s); c.fill(); c.stroke(); c.strokeStyle = 'rgba(70,40,12,0.55)'; c.lineWidth = 2; c.beginPath(); c.moveTo(-18 * s, -130 * s); c.lineTo(14 * s, -98 * s); c.moveTo(14 * s, -134 * s); c.lineTo(-16 * s, -92 * s); c.stroke(); c.fillStyle = '#b8352a'; c.beginPath(); c.arc(0, -168 * s, 20 * s, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.6; c.stroke(); c.restore(); }
function banner(c, x, y, w, h, col = '#b3342a', emblem = '#f0d070') {
    c.save(); c.fillStyle = '#2a1e12'; c.fillRect(x - w / 2 - 12, y - 6, w + 24, 10); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2; c.strokeRect(x - w / 2 - 12, y - 6, w + 24, 10);
    const g = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0); g.addColorStop(0, tone(col, -0.3)); g.addColorStop(0.5, tone(col, 0.15)); g.addColorStop(1, tone(col, -0.35)); c.fillStyle = g;
    c.beginPath(); c.moveTo(x - w / 2, y); c.lineTo(x + w / 2, y); c.lineTo(x + w / 2, y + h); c.lineTo(x, y + h - 36); c.lineTo(x - w / 2, y + h); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3; c.stroke();
    c.strokeStyle = emblem; c.lineWidth = 3; c.beginPath(); c.moveTo(x - w / 2 + 8, y + 10); c.lineTo(x + w / 2 - 8, y + 10); c.stroke();
    c.fillStyle = emblem; c.beginPath(); c.moveTo(x, y + h * 0.28); c.lineTo(x + w * 0.2, y + h * 0.46); c.lineTo(x, y + h * 0.64); c.lineTo(x - w * 0.2, y + h * 0.46); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.7)'; c.lineWidth = 2; c.stroke(); c.restore();
}
function price(c, x, y, txt, rot = 0) { c.save(); c.translate(x, y); c.rotate(rot); c.fillStyle = '#f2e6bf'; rr(c, -22, -12, 44, 24, 3); c.fill(); c.strokeStyle = 'rgba(60,34,10,0.8)'; c.lineWidth = 1.6; c.stroke(); c.fillStyle = '#6b2a1a'; c.font = '14px Cinzel'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, 0, 1); c.fillStyle = '#b8863a'; c.beginPath(); c.arc(-16, -6, 2, 0, Math.PI * 2); c.fill(); c.restore(); }

// ═════════════════════════════ SHOP ═════════════════════════════════════
function paintShop(c, W, H, o) {
    const lvl = o.lvl, rng = mulberry32(o.seed + 1);
    const WALL = 470;
    KT.plankWall(c, 0, 0, W, WALL, '#8a5a30', o.seed, 62);
    // plaster band + dado
    c.fillStyle = 'rgba(70,40,16,0.35)'; c.fillRect(0, WALL - 70, W, 70); c.fillStyle = 'rgba(255,225,170,0.15)'; c.fillRect(0, WALL - 72, W, 4);
    KT.plankFloor(c, W, WALL, H, '#7a4c26', o.seed + 2, WALL - 380);
    c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(0, WALL - 6, W, 14);
    beams(c, W, 0);
    // window + light
    windowArch(c, 70, 90, 210, 270);
    KT.lightShafts(c, 70, 100, 210, WALL + 160, '#ffe9b0', 0.18, 3, 330);
    // trophy wall (right)
    KT.shield(c, W - 150, 206, 1.15, '#2d5fa8');
    KT.sword(c, W - 205, 322, 112, -0.62, 0.9); KT.sword(c, W - 95, 322, 112, 0.62, 0.9);
    banner(c, W - 330, 70, 74, 180, '#7a2f6a');
    // shelves
    const sx0 = 350, sw = 690, tiers = lvl === 1 ? [190, 330] : [150, 262, 374];
    tiers.forEach((ty, ti) => {
        shelfBoard(c, sx0, ty, sw);
        const n = lvl === 1 ? 9 : 11;
        for (let i = 0; i < n; i++) {
            const px = sx0 + 44 + i * ((sw - 88) / (n - 1)), ty0 = ty;
            if (Math.abs(px - 690) < 60 && ti >= 0) { /* keep a gap behind the merchant's head */ }
            const kind = (ti + (lvl === 1 ? 0 : 0)) % 3;
            if (kind === 0) KT.bottle(c, px, ty0, 1.0, ['#e0453a', '#4a8cff', '#5ed06a', '#c070ff', '#ffd23f', '#38d0c8'][(i + ti * 2) % 6], i % 3);
            else if (kind === 1) { if (i % 2) KT.bookStack(c, px, ty0, 0.62, rng, 2 + (i % 2)); else KT.scroll(c, px, ty0 - 12, 0.8, rng, (rng() - 0.5) * 0.3); }
            else { if (i % 4 === 0) KT.helmet(c, px, ty0, 0.62, ['#9aa4b0', '#b08a52', '#7d8794'][i % 3]); else if (i % 4 === 2) KT.sack(c, px, ty0, 0.5, '#c8b07a', ['#e6c04a', '#d97a4a', '#9ad06a'][i % 3]); else KT.coinPile(c, px, ty0, 0.8, rng, 8); }
            if (i % 3 === 1) price(c, px, ty0 + 36, `${(1 + Math.floor(rng() * 9)) * (ti + 1) * 25}`, (rng() - 0.5) * 0.16);
        }
    });
    // hanging goods & sign
    for (let i = 0; i < 5; i++) herbBundle(c, 140 + i * 74, 62, 0.8, ['#5d9a4c', '#9aa84a', '#4a8a5a'][i % 3]);
    hangingSign(c, 1180, 78, lvl === 3 ? 'BAZAAR' : lvl === 2 ? 'EMPORIUM' : 'MARKET', '#7a4a22', '#f6d56a', 230, 78);
    KT.lantern(c, 330, 112, 1.1, '#ffc05a', 90); KT.lantern(c, 1050, 108, 1.1, '#ffc05a', 86);
    if (lvl >= 3) chandelier(c, W / 2, 128, 1.0, 7);
    // side stalls (bazaar)
    if (lvl >= 2) { weaponRack(c, 60, 560, 190, 0.9, rng); }
    if (lvl >= 3) { KT.chest(c, 1250, 640, 0.9, true); }
    // the merchant
    KT.npc(c, 690, 540, 1.28, { robe: '#7a2f6a', hat: 'turban', hatColor: '#e0b23a', skin: '#d9a47a', mustache: '#2a1a10', wave: o.activity === 'shopping' || o.activity === 'browse', blink: ((o.seed >> 3) & 3) === 0 });
    // counter
    const top = KT.counter(c, 160, 548, W - 320, 180, '#8a5a2e', o.seed + 7);
    // wares on the counter
    KT.coinPile(c, 270, top + 4, 1.1, rng, 16); KT.coinPile(c, 322, top + 6, 0.8, rng, 10);
    KT.bookStack(c, 1040, top + 6, 0.9, rng, 4);
    KT.bottle(c, 1120, top + 6, 1.2, '#e0453a', 0); KT.bottle(c, 1160, top + 6, 1.0, '#4a8cff', 1); KT.bottle(c, 1196, top + 6, 1.1, '#5ed06a', 2);
    // scales
    c.save(); c.translate(500, top + 4); c.strokeStyle = '#2a2018'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -84); c.moveTo(-54, -78); c.lineTo(54, -78); c.stroke(); for (const sx of [-54, 54]) { c.lineWidth = 1.6; c.beginPath(); c.moveTo(sx, -78); c.lineTo(sx - 22, -40); c.moveTo(sx, -78); c.lineTo(sx + 22, -40); c.stroke(); c.fillStyle = '#d6ae52'; c.beginPath(); c.ellipse(sx, -38, 26, 8, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.85)'; c.lineWidth = 2; c.stroke(); } c.fillStyle = '#d6ae52'; c.beginPath(); c.arc(0, -90, 7, 0, Math.PI * 2); c.fill(); c.stroke(); c.restore();
    // ledger
    c.save(); c.translate(860, top - 2); c.fillStyle = '#7a2f2f'; c.beginPath(); c.moveTo(-60, 0); c.lineTo(-44, -26); c.lineTo(60, -26); c.lineTo(46, 0); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.4; c.stroke(); c.fillStyle = '#efe3bb'; c.beginPath(); c.moveTo(-52, -3); c.lineTo(-38, -22); c.lineTo(0, -22); c.lineTo(-8, -3); c.closePath(); c.fill(); c.stroke(); c.beginPath(); c.moveTo(52, -3); c.lineTo(38, -22); c.lineTo(0, -22); c.lineTo(8, -3); c.closePath(); c.fill(); c.stroke(); c.restore();
    // quill
    c.save(); c.translate(920, top - 6); c.rotate(0.5); c.strokeStyle = '#efe3bb'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 0); c.lineTo(-10, -66); c.stroke(); c.fillStyle = '#efe3bb'; c.beginPath(); c.moveTo(-10, -66); c.quadraticCurveTo(-30, -50, -12, -24); c.fill(); c.restore();
    KT.cat(c, 1010 - 30, top + 6, 0.8, '#d98a3a');
    KT.lantern(c, 600, top - 18, 0.7, '#ffc05a');
    // foreground dressing
    KT.barrel(c, 84, 700, 1.25); KT.barrel(c, 150, 716, 1.0, '#7a4e26'); KT.sack(c, 220, 716, 0.95, '#c8b07a', '#e6c04a');
    KT.crate(c, W - 90, 704, 1.15); KT.crate(c, W - 96, 640, 0.95, '#b07a3a'); KT.sack(c, W - 190, 716, 0.9, '#bda070', '#d97a4a');
    // atmosphere
    KT.glow(c, 690, 330, 520, '#ffb85a', 0.15);
    KT.dust(c, 60, 80, 700, 520, o.seed, 46);
    if (o.activity === 'shopping' || o.activity === 'browse') { KT.sparkle(c, 330, top - 40, 10); KT.sparkle(c, 1130, top - 70, 12, '#fff'); KT.sparkle(c, 700, 260, 9); }
}

// ═══════════════════════════ ALCHEMY ════════════════════════════════════
function paintAlchemy(c, W, H, o) {
    const lvl = o.lvl, rng = mulberry32(o.seed + 3), liquid = o.tint || '#7ce07c';
    const WALL = 480;
    KT.stoneWall(c, 0, 0, W, WALL, '#4b4a5e', o.seed, 104, 50);
    c.fillStyle = 'rgba(30,20,60,0.35)'; c.fillRect(0, 0, W, WALL);
    KT.flagFloor(c, W, WALL, H, '#4a4660', o.seed + 2);
    beams(c, W, 0, '#2f2a3a');
    // round window w/ moon
    c.save(); c.beginPath(); c.arc(1120, 180, 92, 0, Math.PI * 2); c.save(); c.clip(); const sg = c.createLinearGradient(0, 90, 0, 270); sg.addColorStop(0, '#16224a'); sg.addColorStop(1, '#4a3a8a'); c.fillStyle = sg; c.fillRect(1020, 80, 200, 200); c.fillStyle = '#fdf6d0'; c.beginPath(); c.arc(1150, 150, 34, 0, Math.PI * 2); c.fill(); c.fillStyle = '#16224a'; c.beginPath(); c.arc(1164, 142, 28, 0, Math.PI * 2); c.fill(); for (let i = 0; i < 14; i++) KT.sparkle(c, 1030 + rng() * 180, 90 + rng() * 170, 2 + rng() * 2.5, '#fff'); c.restore(); c.strokeStyle = '#2a2236'; c.lineWidth = 16; c.stroke(); c.strokeStyle = 'rgba(8,4,12,0.9)'; c.lineWidth = 3; c.stroke(); c.lineWidth = 9; c.strokeStyle = '#2a2236'; c.beginPath(); c.moveTo(1120, 88); c.lineTo(1120, 272); c.moveTo(1028, 180); c.lineTo(1212, 180); c.stroke(); c.restore();
    KT.glow(c, 1120, 180, 240, '#7a8cff', 0.2);
    // tall shelving unit w/ bottles
    const rows = lvl === 1 ? 3 : 4;
    c.fillStyle = '#3b2a1c'; rr(c, 120, 110, 520, 360, 8); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 4; c.stroke(); c.fillStyle = '#2a1d13'; rr(c, 136, 126, 488, 328, 6); c.fill();
    for (let r = 0; r < rows; r++) {
        const ty = 190 + r * (rows === 3 ? 120 : 92);
        shelfBoard(c, 132, ty, 496, '#5a3a22');
        const n = 9;
        for (let i = 0; i < n; i++) { const px = 168 + i * 52, hues = [liquid, '#6ea8ff', '#c07cff', '#ffd45e', '#ff6a6a', '#38d0c8']; const k = (i + r * 2) % 7; if (k === 3) KT.scroll(c, px, ty - 12, 0.5, rng, 0.2); else if (k === 5) KT.bookStack(c, px, ty, 0.42, rng, 3); else { KT.bottle(c, px, ty, 0.85 + (i % 3) * 0.1, hues[(i + r) % hues.length], (i + r) % 3); } }
    }
    // hanging herbs / garlic / dried things across the beam
    for (let i = 0; i < 9; i++) herbBundle(c, 700 + i * 52, 58, 0.85 + (i % 3) * 0.08, ['#5d9a4c', '#8a6aa8', '#b8863a', '#4a8a7a'][i % 4]);
    // skull + candles on a ledge
    c.save(); c.translate(780, 440); dropShadow(c, 0, 4, 60, 10, 0.4); c.fillStyle = '#efe3bb'; c.beginPath(); c.arc(0, -48, 30, Math.PI, 0); c.lineTo(24, -22); c.lineTo(-24, -22); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.6; c.stroke(); c.fillStyle = '#14100c'; for (const sx of [-12, 12]) { c.beginPath(); c.arc(sx, -44, 8, 0, Math.PI * 2); c.fill(); } c.fillRect(-14, -22, 28, 14); c.restore();
    for (const [cx, cy, h] of [[690, 440, 40], [860, 440, 56], [900, 440, 30]]) { c.fillStyle = '#efe3bb'; rr(c, cx - 8, cy - h, 16, h, 3); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.85)'; c.lineWidth = 2; c.stroke(); c.fillStyle = '#ffd45e'; c.beginPath(); c.ellipse(cx, cy - h - 10, 5, 10, 0, 0, Math.PI * 2); c.fill(); KT.glow(c, cx, cy - h - 10, 80, '#ffb94a', 0.4); }
    // alchemist (hooded) behind the work table
    KT.npc(c, 740, 560, 1.22, { robe: '#3a5a8a', hat: 'hood', hatColor: '#2a3f66', skin: '#d7a98a', beard: '#c9c9d6', eye: '#3a6ac0', wave: false, blink: ((o.seed >> 2) & 3) === 0 });
    // work table
    const top = KT.counter(c, 220, 560, W - 440, 170, '#5d4326', o.seed + 6);
    // alembic: round flask + coil
    c.save(); c.translate(940, top + 4); KT.dropShadow(c, 0, 4, 60, 10, 0.35); c.fillStyle = rgba('#8ee08e', 0.85); c.beginPath(); c.arc(0, -52, 44, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3; c.stroke(); c.fillStyle = 'rgba(235,250,255,0.55)'; rr(c, -12, -118, 24, 40, 6); c.fill(); c.stroke(); c.strokeStyle = 'rgba(235,250,255,0.8)'; c.lineWidth = 8; c.beginPath(); c.moveTo(0, -118); c.bezierCurveTo(50, -140, 90, -120, 100, -70); c.lineTo(100, -20); c.stroke(); c.strokeStyle = 'rgba(10,5,2,0.8)'; c.lineWidth = 2; c.stroke(); c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.ellipse(-16, -62, 7, 14, 0.4, 0, Math.PI * 2); c.fill(); KT.glow(c, 0, -52, 100, '#8ee08e', 0.5); c.restore();
    // mortar & pestle, book, candle
    c.save(); c.translate(1060, top + 4); KT.dropShadow(c, 0, 4, 44, 8, 0.3); c.fillStyle = '#8a8f98'; c.beginPath(); c.moveTo(-34, -46); c.lineTo(34, -46); c.quadraticCurveTo(30, 0, 0, 2); c.quadraticCurveTo(-30, 0, -34, -46); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.6; c.stroke(); c.fillStyle = '#5a9a4a'; c.beginPath(); c.ellipse(0, -46, 28, 8, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = '#d6c8a0'; c.lineWidth = 8; c.beginPath(); c.moveTo(6, -48); c.lineTo(34, -92); c.stroke(); c.restore();
    KT.bookStack(c, 330, top + 6, 0.9, rng, 3); KT.bottle(c, 410, top + 6, 1.2, '#c07cff', 1); KT.bottle(c, 454, top + 6, 1.0, '#ffd45e', 2);
    // the CAULDRON — front and centre
    cauldron(c, W / 2 - 10, 706, 1.28, liquid);
    // rune circle on the floor
    // foreground
    KT.barrel(c, 90, 706, 1.2, '#5d4a6a'); KT.crate(c, 170, 712, 0.95, '#6a5a7a'); KT.sack(c, W - 110, 716, 1.0, '#a8b090', '#9ad06a'); KT.crate(c, W - 190, 716, 0.85, '#6a5a7a');
    KT.lantern(c, 570, 140, 1.0, '#8ee0ff', 90); KT.lantern(c, 1250, 360, 0.9, '#c07cff', 150);
    KT.dust(c, 100, 100, 1100, 600, o.seed, 36);
    for (let i = 0; i < 10; i++) KT.sparkle(c, W / 2 - 120 + rng() * 240, 330 + rng() * 150, 3 + rng() * 5, rgbaHex(liquid, 0.9));
    if (o.activity === 'brewing') for (let i = 0; i < 8; i++) KT.sparkle(c, W / 2 - 160 + rng() * 320, 280 + rng() * 200, 6 + rng() * 6, '#fff');
}
function rgbaHex(h, a) { return rgba(h, a); }

// ═══════════════════════════ BLACKSMITH ═════════════════════════════════
function paintBlacksmith(c, W, H, o) {
    const lvl = o.lvl, rng = mulberry32(o.seed + 5), forging = o.activity === 'forging' || o.activity === 'repair';
    const WALL = 480;
    KT.stoneWall(c, 0, 0, W, WALL, '#5f544a', o.seed, 108, 52);
    c.fillStyle = 'rgba(20,10,4,0.4)'; c.fillRect(0, 0, W, WALL);
    KT.flagFloor(c, W, WALL, H, '#4d433a', o.seed + 2);
    beams(c, W, 0, '#3a2a1c');
    forge(c, 470, 150, 460, 330, forging ? 1.3 : 1);
    // tool wall
    for (let i = 0; i < 7; i++) { const tx = 90 + i * 52, k = i % 3; c.save(); c.translate(tx, 100); c.strokeStyle = '#5a3a1e'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 150); c.stroke(); c.fillStyle = '#7d8794'; c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.4; if (k === 0) { rr(c, -22, -6, 44, 26, 5); c.fill(); c.stroke(); } else if (k === 1) { c.beginPath(); c.moveTo(-6, 0); c.lineTo(-22, 22); c.lineTo(22, 22); c.lineTo(6, 0); c.closePath(); c.fill(); c.stroke(); } else { c.beginPath(); c.arc(0, 8, 18, 0, Math.PI * 2); c.stroke(); } c.restore(); }
    weaponRack(c, 1010, 450, 280, 1.15, rng);
    KT.shield(c, 1150, 190, 1.2, '#8a2f2f'); KT.sword(c, 1090, 320, 120, -0.55, 0.95); KT.sword(c, 1210, 320, 120, 0.55, 0.95);
    // bellows
    c.save(); c.translate(430, 420); c.fillStyle = '#6a3f1f'; c.beginPath(); c.moveTo(-60, 0); c.lineTo(-50, -70); c.lineTo(40, -50); c.lineTo(40, 0); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3; c.stroke(); c.strokeStyle = 'rgba(10,5,2,0.5)'; c.lineWidth = 2; for (let i = 1; i < 5; i++) { c.beginPath(); c.moveTo(-60 + i * 20, -(i * 2)); c.lineTo(-50 + i * 18, -70 + i * 3); c.stroke(); } c.fillStyle = '#4a3a2a'; c.fillRect(40, -30, 36, 10); c.restore();
    // smith
    KT.npc(c, 330, 600, 1.28, { robe: '#5a3a2a', apron: '#3a2a1c', hat: 'bandana', hatColor: '#b3342a', skin: '#c9946a', beard: '#7a3a1a', brow: '#2a1408', eye: '#5a3a1a', blink: ((o.seed >> 4) & 3) === 0 });
    // low workbench in front of the smith, with ingots and tongs
    { const bt = KT.counter(c, 150, 628, 400, 100, '#5d4326', o.seed + 8, { top: 26 }); for (let i = 0; i < 4; i++) { const ix = 200 + i * 18, iy = bt + 4 - (i % 2) * 14; c.fillStyle = ['#cfd6df', '#d6ae52', '#b87a4a', '#cfd6df'][i]; c.beginPath(); c.moveTo(ix - 22, iy); c.lineTo(ix - 14, iy - 16); c.lineTo(ix + 20, iy - 16); c.lineTo(ix + 28, iy); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2; c.stroke(); } c.strokeStyle = '#2a2a30'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(400, bt - 2); c.lineTo(470, bt - 40); c.moveTo(400, bt - 18); c.lineTo(472, bt - 24); c.stroke(); }
    // hammer in hand overlay
    c.save(); c.translate(430, 500); c.rotate(forging ? -0.7 : -0.2); c.strokeStyle = '#6a4426'; c.lineWidth = 11; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, 40); c.lineTo(0, -66); c.stroke(); c.fillStyle = '#6b727c'; rr(c, -30, -92, 60, 34, 6); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3; c.stroke(); c.restore();
    // anvil + stump
    c.save(); c.translate(660, 700); dropShadow(c, 0, 4, 90, 14, 0.45); c.fillStyle = '#7a4f2c'; rr(c, -70, -70, 140, 80, 10); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3.5; c.stroke(); c.strokeStyle = 'rgba(20,10,4,0.4)'; c.lineWidth = 2; for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(i * 26, -66); c.lineTo(i * 22, 6); c.stroke(); } c.restore();
    anvil(c, 660, 628, 1.15, forging);
    if (forging) for (let i = 0; i < 26; i++) { const a = -Math.PI / 2 + (rng() - 0.5) * 2.4, d = 20 + rng() * 120; c.fillStyle = i % 2 ? '#ffd45e' : '#ff8a2a'; c.beginPath(); c.arc(690 + Math.cos(a) * d, 520 + Math.sin(a) * d * 0.9, 1.8 + rng() * 3, 0, Math.PI * 2); c.fill(); }
    // quench barrel, grindstone, coal bin, crates
    c.save(); c.translate(900, 706); KT.barrel(c, 0, 0, 1.15, '#6a5a4a'); c.fillStyle = '#3a6a8a'; c.beginPath(); c.ellipse(0, -94, 36, 9, 0, 0, Math.PI * 2); c.fill(); c.restore();
    c.save(); c.translate(1090, 706); dropShadow(c, 0, 4, 70, 12, 0.4); c.fillStyle = '#6a4426'; rr(c, -50, -30, 14, 36, 3); c.fill(); rr(c, 36, -30, 14, 36, 3); c.fill(); const gg = c.createRadialGradient(-10, -60, 4, 0, -56, 56); gg.addColorStop(0, '#d0d0d6'); gg.addColorStop(1, '#707078'); c.fillStyle = gg; c.beginPath(); c.arc(0, -56, 52, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3; c.stroke(); c.fillStyle = '#3a3a40'; c.beginPath(); c.arc(0, -56, 10, 0, Math.PI * 2); c.fill(); c.restore();
    c.save(); c.translate(1240, 706); dropShadow(c, 0, 4, 70, 12, 0.4); c.fillStyle = '#3b3f46'; rr(c, -60, -56, 120, 60, 6); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3; c.stroke(); c.fillStyle = '#17171a'; for (let i = 0; i < 14; i++) { c.beginPath(); c.arc(-46 + i * 7, -60 - (i % 3) * 6, 8 + (i % 2) * 3, 0, Math.PI * 2); c.fill(); } c.restore();
    KT.lantern(c, 300, 130, 1.0, '#ff9a4a', 80);
    KT.glow(c, 700, 420, 640, '#ff7a22', forging ? 0.28 : 0.18);
    if (lvl >= 2) KT.crate(c, 80, 700, 1.0, '#7a5a3a');
    KT.dust(c, 400, 100, 600, 500, o.seed, 30);
    for (let i = 0; i < 14; i++) { c.fillStyle = '#ffb04a'; c.globalAlpha = 0.4 + rng() * 0.5; c.beginPath(); c.arc(600 + rng() * 260, 150 + rng() * 300, 1.4 + rng() * 2, 0, Math.PI * 2); c.fill(); } c.globalAlpha = 1;
}

// ═══════════════════════════ MED BAY ════════════════════════════════════
function paintMedbay(c, W, H, o) {
    const lvl = o.lvl, rng = mulberry32(o.seed + 7), healing = o.activity === 'healing';
    const WALL = 470;
    KT.plankWall(c, 0, 0, W, WALL, '#d8cdb0', o.seed, 64);
    c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(0, 0, W, WALL);
    KT.plankFloor(c, W, WALL, H, '#9a7a56', o.seed + 2, WALL - 380);
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(0, WALL - 6, W, 12);
    beams(c, W, 0, '#8a6a46');
    windowArch(c, 560, 92, 250, 270, ['#a8e0ff', '#f0fbff'], '#8a6a46'); KT.lightShafts(c, 560, 100, 250, WALL + 170, '#fff6d0', 0.22, 3, -240);
    medCross(c, 960, 190, 1.25);
    // curtain rail + curtains
    for (const [cx, flip] of [[210, false], [1180, true]]) { c.save(); c.translate(cx, 80); const g = c.createLinearGradient(0, 0, 0, 390); g.addColorStop(0, '#9fd0e0'); g.addColorStop(1, '#6aa8c0'); c.fillStyle = g; c.beginPath(); c.moveTo(-90, 0); c.lineTo(90, 0); for (let i = 0; i <= 6; i++) c.lineTo(90 - i * 30, 390 + (i % 2 ? 10 : -4)); c.closePath(); c.fill(); c.strokeStyle = 'rgba(10,30,40,0.7)'; c.lineWidth = 2.4; c.stroke(); c.strokeStyle = 'rgba(255,255,255,0.28)'; c.lineWidth = 3; for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(i * 34, 4); c.lineTo(i * 30, 380); c.stroke(); } c.restore(); }
    c.fillStyle = '#3a2a1c'; c.fillRect(100, 74, 220, 8); c.fillRect(1080, 74, 200, 8);
    // medicine cabinet
    c.fillStyle = '#6a4a2c'; rr(c, 340, 140, 190, 290, 8); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 4; c.stroke(); c.fillStyle = '#2a1d13'; rr(c, 352, 152, 166, 266, 6); c.fill();
    for (let r = 0; r < 3; r++) { const ty = 222 + r * 82; shelfBoard(c, 346, ty, 178, '#5a3a22'); for (let i = 0; i < 4; i++) KT.bottle(c, 376 + i * 40, ty, 0.78, ['#e0453a', '#5ed06a', '#6ea8ff', '#ffd45e'][(i + r) % 4], (i + r) % 3); }
    // beds
    bed(c, 70, 560, 1.15); bed(c, 1300, 560, 1.15, true);
    if (lvl >= 2) { bed(c, 70, 700, 1.0); }
    // patient on the bed in heal mode
    if (healing) { KT.glow(c, 190, 520, 260, '#6ee696', 0.45); for (let i = 0; i < 12; i++) KT.sparkle(c, 70 + rng() * 260, 380 + rng() * 200, 4 + rng() * 6, '#9dffbd'); }
    // healer
    KT.npc(c, 690, 560, 1.25, { robe: '#e8e2d0', hat: 'nurse', skin: '#e6b896', eye: '#2a6a4a', blink: ((o.seed >> 2) & 3) === 0, wave: healing });
    // apron sash cross
    c.save(); c.translate(690, 470); c.fillStyle = '#d63a3a'; rr(c, -5, -18, 10, 36, 2); c.fill(); rr(c, -18, -5, 36, 10, 2); c.fill(); c.restore();
    const top = KT.counter(c, 380, 560, W - 760, 170, '#c9b690', o.seed + 6);
    // potions & bandages on the counter
    KT.bottle(c, 470, top + 6, 1.3, '#e0453a', 0); KT.bottle(c, 520, top + 6, 1.15, '#5ed06a', 1); KT.bottle(c, 566, top + 6, 1.2, '#6ea8ff', 0);
    c.save(); c.translate(900, top + 4); KT.dropShadow(c, 0, 4, 54, 9, 0.3); for (let i = 0; i < 3; i++) { c.fillStyle = '#f4f1ea'; c.beginPath(); c.ellipse(-30 + i * 34, -16 - (i % 2) * 6, 22, 15, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.85)'; c.lineWidth = 2.4; c.stroke(); c.strokeStyle = 'rgba(0,0,0,0.25)'; c.lineWidth = 1.5; c.beginPath(); c.ellipse(-30 + i * 34, -16 - (i % 2) * 6, 11, 7, 0, 0, Math.PI * 2); c.stroke(); } c.restore();
    c.save(); c.translate(1000, top + 4); c.fillStyle = '#f4f1ea'; rr(c, -40, -42, 80, 42, 6); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 2.8; c.stroke(); c.fillStyle = '#d63a3a'; rr(c, -5, -34, 10, 26, 2); c.fill(); rr(c, -13, -26, 26, 10, 2); c.fill(); c.restore();
    // hanging herbs and a tonic stand
    for (let i = 0; i < 6; i++) herbBundle(c, 850 + i * 54, 60, 0.8, ['#5d9a4c', '#9aa84a', '#4a8a5a'][i % 3]);
    // front: crates + water basin + first-aid sacks
    KT.crate(c, 120, 716, 0.95, '#b89a64'); KT.sack(c, W - 120, 716, 0.95, '#e0d8c0', '#d63a3a'); KT.barrel(c, W - 230, 712, 1.05, '#8a6a46');
    KT.lantern(c, 400, 100, 0.95, '#fff0b0', 80); KT.lantern(c, 1040, 100, 0.95, '#fff0b0', 80);
    if (lvl >= 3) chandelier(c, W / 2, 120, 0.9, 6);
    KT.dust(c, 540, 90, 320, 500, o.seed, 36);
    if (healing) for (let i = 0; i < 10; i++) KT.sparkle(c, 560 + rng() * 260, 220 + rng() * 280, 5 + rng() * 6, '#b8ffd0');
}

// ═══════════════════════════ BARRACKS ═══════════════════════════════════
function paintBarracks(c, W, H, o) {
    const lvl = o.lvl, rng = mulberry32(o.seed + 9), hot = o.activity === 'summoning';
    const WALL = 440;
    KT.stoneWall(c, 0, 0, W, WALL, '#6a6c78', o.seed, 118, 56);
    c.fillStyle = 'rgba(16,14,40,0.28)'; c.fillRect(0, 0, W, WALL);
    KT.flagFloor(c, W, WALL, H, '#575a68', o.seed + 2);
    beams(c, W, 0, '#34302c');
    // arrow-slit windows with light
    for (const wx of [250, 1050]) { c.fillStyle = '#d8ecff'; rr(c, wx, 110, 34, 150, 10); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.95)'; c.lineWidth = 6; c.stroke(); KT.lightShafts(c, wx - 10, 130, 54, WALL + 220, '#e2f0ff', 0.2, 1, -200); }
    // banners
    banner(c, 120, 90, 90, 250, '#b3342a'); banner(c, 1280, 90, 90, 250, '#b3342a'); banner(c, 660, 80, 80, 210, '#2d5fa8'); banner(c, 740, 80, 80, 210, '#2d5fa8');
    // wall racks & shields
    weaponRack(c, 330, 330, 260, 1.0, rng); weaponRack(c, 830, 330, 260, 1.0, rng);
    if (lvl >= 2) { KT.shield(c, 450, 190, 0.95, '#2d5fa8'); KT.shield(c, 960, 190, 0.95, '#8a2f2f'); }
    // training dummies
    dummy(c, 190, 560, 1.15); dummy(c, 1210, 560, 1.15);
    if (lvl >= 2) { c.save(); c.translate(1100, 480); c.fillStyle = '#d8c490'; c.beginPath(); c.arc(0, 0, 54, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3; c.stroke(); for (const [r, col] of [[42, '#b3342a'], [28, '#f4f1ea'], [14, '#b3342a']]) { c.fillStyle = col; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); c.stroke(); } c.strokeStyle = '#6a4426'; c.lineWidth = 6; c.beginPath(); c.moveTo(-6, 54); c.lineTo(-6, 110); c.moveTo(0, 54); c.lineTo(12, 110); c.stroke(); c.restore(); }
    // the SUMMON PAD in the middle of the hall
    summonCircle(c, W / 2, 628, 330, 78, hot ? '#c8a8ff' : '#9b7bff', hot);
    // pillar of light when summoning
    if (hot) { c.save(); c.globalCompositeOperation = 'lighter'; const lg = c.createLinearGradient(0, 120, 0, 628); lg.addColorStop(0, 'rgba(190,160,255,0)'); lg.addColorStop(1, 'rgba(190,160,255,0.55)'); c.fillStyle = lg; c.beginPath(); c.moveTo(W / 2 - 150, 628); c.lineTo(W / 2 - 80, 120); c.lineTo(W / 2 + 80, 120); c.lineTo(W / 2 + 150, 628); c.fill(); c.restore(); for (let i = 0; i < 20; i++) KT.sparkle(c, W / 2 - 160 + rng() * 320, 200 + rng() * 420, 4 + rng() * 7, '#e6d8ff'); }
    // a summoned familiar silhouette hovering over the pad (a small dragon-ish)
    c.save(); c.translate(W / 2, 520); const hv = hot ? 0 : 6; c.translate(0, hv); dropShadow(c, 0, 108 - hv, 60, 12, 0.3);
    const dg = c.createLinearGradient(-60, 0, 60, 0); dg.addColorStop(0, '#5a4aa8'); dg.addColorStop(0.5, '#a08af0'); dg.addColorStop(1, '#4a3a90'); c.fillStyle = dg;
    c.beginPath(); c.ellipse(0, 20, 40, 32, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(10,5,24,0.95)'; c.lineWidth = 3.5; c.stroke();
    for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(sd * 30, 6); c.quadraticCurveTo(sd * 96, -48, sd * 108, 14); c.quadraticCurveTo(sd * 76, 2, sd * 66, 26); c.quadraticCurveTo(sd * 50, 10, sd * 36, 30); c.closePath(); c.fill(); c.stroke(); }
    c.beginPath(); c.ellipse(0, -22, 24, 20, 0, 0, Math.PI * 2); c.fill(); c.stroke(); for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(sd * 14, -36); c.lineTo(sd * 22, -58); c.lineTo(sd * 6, -40); c.fill(); c.stroke(); c.fillStyle = '#ffe36a'; c.beginPath(); c.arc(sd * 10, -24, 5.5, 0, Math.PI * 2); c.fill(); c.fillStyle = '#12082a'; c.beginPath(); c.ellipse(sd * 10, -24, 1.8, 4.4, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = dg; }
    c.restore(); KT.glow(c, W / 2, 540, 150, '#a08af0', 0.45);
    // knight guard (left) and commander (right)
    KT.npc(c, 420, 640, 1.1, { robe: '#3a4a7a', hat: 'helm', skin: '#d9a47a', mustache: '#3a2414', eye: '#3a4a7a', blink: ((o.seed >> 3) & 3) === 0 });
    KT.npc(c, 980, 640, 1.1, { robe: '#7a2f2f', hat: 'helm', skin: '#c9946a', beard: '#5a3a1a', eye: '#5a3a1a' });
    // foreground barrels, arrows
    KT.crate(c, 70, 716, 1.0, '#7a5a3a'); KT.barrel(c, 140, 722, 0.95, '#6a4a2a'); KT.crate(c, W - 80, 716, 1.0, '#7a5a3a'); KT.barrel(c, W - 150, 722, 0.95, '#6a4a2a');
    KT.lantern(c, 520, 120, 1.0, '#ffc05a', 70); KT.lantern(c, 890, 120, 1.0, '#ffc05a', 70);
    if (lvl >= 3) chandelier(c, W / 2, 110, 0.9, 7);
    KT.dust(c, 280, 100, 840, 520, o.seed, 36);
}

const PAINTERS = { shop: paintShop, alchemy: paintAlchemy, blacksmith: paintBlacksmith, medbay: paintMedbay, barracks: paintBarracks };

function hasInterior(type) { return TYPES.has(type); }

/** paint the interior into ctx; returns false if the type has none */
function paint(ctx, W, H, type, o = {}) {
    const fn = PAINTERS[type]; if (!fn) return false;
    const opts = { lvl: Math.max(1, Math.min(3, o.lvl || 1)), seed: (o.seed >>> 0) || 1, activity: o.activity || '', tint: o.tint || '', phase: o.phase || 'day' };
    ctx.save(); fn(ctx, W, H, opts);
    // time of day grade: night/dusk dim the room, the lamps keep it cosy
    if (opts.phase === 'night' || opts.phase === 'dusk') { ctx.fillStyle = opts.phase === 'night' ? 'rgba(14,16,44,0.34)' : 'rgba(60,24,40,0.18)'; ctx.fillRect(0, 0, W, SCENE_H + 40); }
    KT.vignette(ctx, W, H, 0.55);
    ctx.restore();
    return true;
}

module.exports = { paint, hasInterior, TYPES, SCENE_H };
