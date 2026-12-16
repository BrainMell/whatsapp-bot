'use strict';
const { createCanvas } = require('canvas');

module.exports = function (M) {
  const { K, designs } = M;
  const { mk, out, T, TF, rnd, RR, softShadow, vignette, speckle, glowBlob, sparkle, stack, flatCoin, lyingCoin, hoard, sack, sealWax, topKind, cmpact, rgba, glow, n, KINDS, clamp } = K;
  const lvl = (v) => (v <= 0 ? 0 : clamp(0.14 + 0.86 * Math.log10(v) / 2, 0.14, 1));
  const GOLDC = '#e8c25a';

  function pile(D, cx, baseY, kind, count, r, w, seed) {
    if (count <= 0) return;
    const R = rnd(seed || 5); const k = clamp(Math.ceil(Math.log2(count + 1) * 4), 3, 44);
    for (let i = 0; i < k; i++) {
      const row = Math.floor(Math.sqrt(i * 2)); const span = w * (1 - row * 0.13);
      const x = cx + (R() - 0.5) * span; const y = baseY - row * r * 0.5 - R() * r * 0.2;
      if (R() > 0.5) flatCoin(D, x, y, r * (0.8 + R() * 0.25), kind, (R() - 0.5) * 1.2); else lyingCoin(D, x, y, r * (0.8 + R() * 0.2), kind);
    }
  }
  function bag(c, cx, baseY, s, fill, shade, rope) {
    softShadow(c, cx, baseY + 4, s * 0.6, s * 0.12, 0.45);
    c.beginPath(); c.moveTo(cx - s * 0.14, baseY - s * 0.75); c.bezierCurveTo(cx - s * 0.2, baseY - s * 0.55, cx - s * 0.6, baseY - s * 0.4, cx - s * 0.52, baseY - s * 0.08); c.quadraticCurveTo(cx - s * 0.4, baseY + 2, cx, baseY + 2); c.quadraticCurveTo(cx + s * 0.4, baseY + 2, cx + s * 0.52, baseY - s * 0.08); c.bezierCurveTo(cx + s * 0.6, baseY - s * 0.4, cx + s * 0.2, baseY - s * 0.55, cx + s * 0.14, baseY - s * 0.75); c.closePath();
    const g = c.createRadialGradient(cx - s * 0.2, baseY - s * 0.4, 4, cx, baseY - s * 0.3, s * 0.7); g.addColorStop(0, fill); g.addColorStop(1, shade); c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(0,0,0,0.4)'; c.lineWidth = 2; c.stroke();
    c.strokeStyle = rope; c.lineWidth = Math.max(3, s * 0.04); c.beginPath(); c.moveTo(cx - s * 0.17, baseY - s * 0.7); c.quadraticCurveTo(cx, baseY - s * 0.62, cx + s * 0.17, baseY - s * 0.7); c.stroke();
    c.beginPath(); c.moveTo(cx - s * 0.17, baseY - s * 0.7); c.lineTo(cx - s * 0.3, baseY - s * 0.55); c.moveTo(cx + s * 0.17, baseY - s * 0.7); c.lineTo(cx + s * 0.3, baseY - s * 0.55); c.stroke();
    c.fillStyle = shade; RR(c, cx - s * 0.2, baseY - s * 0.86, s * 0.4, s * 0.14, 6); c.fill();
  }
  const rankBadge = (D, x, y, r, fillC, ringC, txC) => {
    const c = D.c; if (!D.rank) return; c.fillStyle = fillC; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); c.strokeStyle = ringC; c.lineWidth = 3; c.stroke(); c.beginPath(); c.arc(x, y, r - 7, 0, Math.PI * 2); c.lineWidth = 1.5; c.stroke();
    T(D, D.rank.slice(0, 2), x, y + r * 0.3, `700 ${Math.round(r * 0.9)}px "Cinzel Deco", serif`, txC);
  };

  // ---------- 1 Stonekeep ----------
  designs[1] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const s = D.s; const R = rnd(11);
    c.fillStyle = '#141a28'; c.fillRect(0, 0, W, Ht);
    for (let y = 0, row = 0; y < Ht; y += 64, row++) for (let x = -((row % 2) * 80); x < W; x += 160) {
      const t = 28 + R() * 20; c.fillStyle = `rgb(${t},${t + 6},${t + 22})`; c.fillRect(x + 2, y + 2, 156, 60);
      c.fillStyle = 'rgba(255,255,255,0.05)'; c.fillRect(x + 2, y + 2, 156, 3); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(x + 2, y + 58, 156, 4);
    }
    speckle(c, 0, 0, W, Ht, 3000, 3, '10,14,30', 0.05, 0.2);
    [[70, 250], [W - 70, 250]].forEach(([x, y]) => {
      glowBlob(c, x, y - 30, 190, '255,150,50', 0.35);
      c.fillStyle = '#2a2d36'; c.fillRect(x - 6, y, 12, 60); c.fillStyle = '#4a4f5c'; RR(c, x - 20, y - 12, 40, 16, 4); c.fill();
      c.fillStyle = '#ffb347'; c.beginPath(); c.moveTo(x - 12, y - 12); c.quadraticCurveTo(x - 20, y - 50, x, y - 80); c.quadraticCurveTo(x + 20, y - 50, x + 12, y - 12); c.fill();
      c.fillStyle = '#fff1b0'; c.beginPath(); c.moveTo(x - 6, y - 12); c.quadraticCurveTo(x - 8, y - 36, x, y - 52); c.quadraticCurveTo(x + 8, y - 36, x + 6, y - 12); c.fill();
    });
    RR(c, 150, 60, 724, 200, 14); const pg = c.createLinearGradient(0, 60, 0, 260); pg.addColorStop(0, '#3b4252'); pg.addColorStop(1, '#232834'); c.fillStyle = pg; c.fill(); c.strokeStyle = '#b8923a'; c.lineWidth = 4; c.stroke(); c.strokeStyle = 'rgba(184,146,58,0.4)'; c.lineWidth = 1.5; RR(c, 160, 70, 704, 180, 10); c.stroke();
    [[170, 80], [854, 80], [170, 240], [854, 240]].forEach(([x, y]) => { c.fillStyle = '#c9a24a'; c.beginPath(); c.arc(x, y, 6, 0, 7); c.fill(); });
    T(D, 'ROYAL TREASURY OF', W / 2, 118, h.LABEL(26), '#c9a24a');
    TF(D, D.name, W / 2, 205, (px) => `700 ${px}px "Medieval Sharp", "Cinzel Deco", serif`, 620, 86, 36, '#f1e3b8');
    if (D.sub) TF(D, D.sub, W / 2, 242, (px) => `italic ${px}px "IM Fell Italic", serif`, 520, 26, 16, '#9fa8bf');
    const cols = [['silver', 'SILVER', 60], ['gold', 'GOLD', 370], ['bronze', 'BRONZE', 680]];
    cols.forEach(([k, lab, x]) => {
      const w = 284, y0 = 330, y1 = 740; const mid = x + w / 2; const isG = k === 'gold';
      c.save(); c.beginPath(); c.moveTo(x, y1); c.lineTo(x, y0 + 110); c.arc(mid, y0 + 110, w / 2, Math.PI, 0); c.lineTo(x + w, y1); c.closePath();
      c.fillStyle = '#06080f'; c.fill(); c.clip();
      const g = c.createRadialGradient(mid, y1, 10, mid, y1 - 60, 260); g.addColorStop(0, isG ? 'rgba(230,180,60,0.5)' : 'rgba(150,170,210,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(x, y0, w, y1 - y0);
      c.restore();
      c.strokeStyle = '#4a5166'; c.lineWidth = 10; c.beginPath(); c.moveTo(x, y1); c.lineTo(x, y0 + 110); c.arc(mid, y0 + 110, w / 2, Math.PI, 0); c.lineTo(x + w, y1); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.1)'; c.lineWidth = 2; c.beginPath(); c.arc(mid, y0 + 110, w / 2 + 5, Math.PI, 0); c.stroke();
      c.fillStyle = '#3a4054'; c.fillRect(x - 12, y1 - 4, w + 24, 26); c.fillStyle = 'rgba(255,255,255,0.1)'; c.fillRect(x - 12, y1 - 4, w + 24, 3);
      K.hoard(D, mid - 30, y1 - 6, k, s[k], 1.5, { dishColor: 'rgba(160,170,200,0.4)' });
      RR(c, x + 14, 774, w - 28, 112, 10); const pg2 = c.createLinearGradient(0, 774, 0, 886); pg2.addColorStop(0, '#2c3140'); pg2.addColorStop(1, '#1b1f2b'); c.fillStyle = pg2; c.fill(); c.strokeStyle = isG ? '#c9a24a' : '#5b627a'; c.lineWidth = 3; c.stroke();
      [[x + 28, 788], [x + w - 28, 788], [x + 28, 872], [x + w - 28, 872]].forEach(([a, b]) => { c.fillStyle = '#7a819a'; c.beginPath(); c.arc(a, b, 4, 0, 7); c.fill(); });
      T(D, lab, mid, 806, h.LABEL(20), isG ? '#c9a24a' : '#9aa3bd');
      TF(D, n(s[k]), mid, 866, (px) => `700 ${px}px "Cinzel", serif`, w - 70, 56, 28, '#f1e3b8');
    });
    TF(D, cmpact(D), W / 2, 954, h.LABEL, 460, 44, 24, '#c9a24a');
    rankBadge(D, 910, 944, 40, '#232834', '#c9a24a', '#f1e3b8');
    vignette(c, W, Ht, 0.35);
    return out(D);
  };

  // ---------- 2 Golden Arcanum ----------
  designs[2] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const s = D.s; const R = rnd(21);
    const g = c.createLinearGradient(0, 0, 0, Ht); g.addColorStop(0, '#2a1a2e'); g.addColorStop(1, '#17101c'); c.fillStyle = g; c.fillRect(0, 0, W, Ht);
    glowBlob(c, W / 2, 420, 520, '200,150,60', 0.22);
    c.strokeStyle = 'rgba(214,170,70,0.9)'; c.lineWidth = 5; c.strokeRect(30, 30, W - 60, Ht - 60); c.lineWidth = 1.5; c.strokeRect(46, 46, W - 92, Ht - 92);
    [[30, 30, 1, 1], [W - 30, 30, -1, 1], [30, Ht - 30, 1, -1], [W - 30, Ht - 30, -1, -1]].forEach(([x, y, a, b]) => { c.beginPath(); c.moveTo(x, y + 70 * b); c.lineTo(x + 70 * a, y + 70 * b); c.lineTo(x + 70 * a, y); c.stroke(); sparkle(c, x + 38 * a, y + 38 * b, 12, '#e8c25a'); });
    for (let i = 0; i < 60; i++) sparkle(c, R() * W, R() * Ht, 2 + R() * 4, `rgba(232,194,90,${0.15 + R() * 0.4})`);
    T(D, '✦  ALCHEMIST’S COFFER  ✦', W / 2, 104, h.LABEL(24), '#c9a24a');
    TF(D, D.name, W / 2, 196, (px) => `700 ${px}px "Cinzel Deco", serif`, 700, 84, 34, '#f4dc98');
    if (D.sub) TF(D, D.sub, W / 2, 240, (px) => `italic ${px}px "IM Fell Italic", serif`, 560, 28, 16, '#b8a37a');
    c.strokeStyle = 'rgba(214,170,70,0.7)'; c.lineWidth = 2; c.beginPath(); c.moveTo(220, 262); c.lineTo(W - 220, 262); c.stroke(); sparkle(c, W / 2, 262, 14, '#e8c25a');
    const shelfY = 700;
    c.fillStyle = '#4a3320'; c.fillRect(70, shelfY, W - 140, 26); c.fillStyle = '#6b4a2e'; c.fillRect(70, shelfY, W - 140, 5); c.fillStyle = 'rgba(0,0,0,0.4)'; c.fillRect(70, shelfY + 26, W - 140, 12);
    const jars = [['silver', 'SILVER', 205, 0.86], ['gold', 'GOLD', 512, 1.06], ['bronze', 'BRONZE', 819, 0.86]];
    jars.forEach(([k, lab, cx, sc]) => {
      const jw = 190 * sc, jh = 320 * sc, jx = cx - jw / 2, jy = shelfY - jh; const m = D.h.METAL[k]; const L = lvl(s[k]);
      softShadow(c, cx, shelfY + 2, jw * 0.6, 12, 0.5);
      c.save(); RR(c, jx, jy, jw, jh, 40 * sc); c.clip();
      const gl = c.createLinearGradient(jx, 0, jx + jw, 0); gl.addColorStop(0, 'rgba(160,190,200,0.22)'); gl.addColorStop(0.5, 'rgba(190,220,230,0.07)'); gl.addColorStop(1, 'rgba(160,190,200,0.2)'); c.fillStyle = gl; c.fillRect(jx, jy, jw, jh);
      const fh = (jh - 30) * L; const top = jy + jh - fh;
      if (s[k] > 0) {
        const Rr = rnd(cx); const rad = 17 * sc;
        for (let yy = jy + jh - rad; yy > top - rad * 0.4; yy -= rad * 0.55) for (let xx = jx + rad * 0.8 + ((Math.round(yy) % 2) * rad * 0.5); xx < jx + jw - rad * 0.6; xx += rad * 1.25) flatCoin(D, xx + (Rr() - 0.5) * 6, yy + (Rr() - 0.5) * 4, rad, k, (Rr() - 0.5) * 1.5);
        glowBlob(c, cx, top, jw, k === 'gold' ? '255,210,90' : k === 'silver' ? '200,220,255' : '255,160,90', 0.18);
      }
      c.restore();
      RR(c, jx, jy, jw, jh, 40 * sc); c.strokeStyle = 'rgba(210,235,240,0.65)'; c.lineWidth = 3; c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.2)'; RR(c, jx + 12 * sc, jy + 40 * sc, 10 * sc, jh * 0.55, 5); c.fill();
      c.fillStyle = '#7b5530'; RR(c, jx + jw * 0.22, jy - 34 * sc, jw * 0.56, 40 * sc, 8); c.fill(); c.fillStyle = '#a07744'; c.fillRect(jx + jw * 0.22, jy - 34 * sc, jw * 0.56, 6);
      c.fillStyle = m.mid; RR(c, jx + jw * 0.14, jy - 4 * sc, jw * 0.72, 14 * sc, 5); c.fill();
      RR(c, jx + jw * 0.1, jy + jh * 0.55, jw * 0.8, 64 * sc, 6); c.fillStyle = '#ead9b0'; c.fill(); c.strokeStyle = '#8a6a30'; c.lineWidth = 2; c.stroke();
      T(D, lab, cx, jy + jh * 0.55 + 22 * sc, h.LABEL(15 * sc + 3), '#5a4630');
      TF(D, n(s[k]), cx, jy + jh * 0.55 + 54 * sc, (px) => `700 ${px}px "Cinzel", serif`, jw * 0.74, 34 * sc + 8, 16, '#2e2216');
    });
    c.fillStyle = '#4a3320'; c.fillRect(70, 770, W - 140, 0);
    RR(c, 250, 830, W - 500, 90, 12); const pl = c.createLinearGradient(0, 830, 0, 920); pl.addColorStop(0, '#e8c25a'); pl.addColorStop(1, '#a8802c'); c.fillStyle = pl; c.fill(); c.strokeStyle = '#6a4c14'; c.lineWidth = 3; c.stroke();
    TF(D, cmpact(D), W / 2, 892, h.LABEL, W - 600, 48, 22, '#2a1a0e');
    rankBadge(D, 150, 875, 44, '#2a1a2e', '#e8c25a', '#f4dc98');
    vignette(c, W, Ht, 0.3);
    return out(D);
  };

  // ---------- 3 Retro Court (8-bit) ----------
  designs[3] = function (P, o) {
    const D = mk(o, 1024, 1024); const { s } = D; const S = 4; const w = 256, hh = 256;
    const cv = createCanvas(w, hh); const g = cv.getContext('2d'); g.textBaseline = 'alphabetic';
    const fr = (x, y, ww, hh2, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), Math.round(ww), Math.round(hh2)); };
    const tx = (str, x, y, size, col, al) => { g.font = `${size}px "Press Start 2P", monospace`; g.fillStyle = col; g.textAlign = al || 'left'; g.fillText(str, Math.round(x), Math.round(y)); };
    const P1 = { bg: '#2b2e36', pn: '#9096a3', pd: '#5d626e', pl: '#c5cad4', ink: '#14161b' };
    fr(0, 0, w, hh, P1.bg);
    for (let y = 0; y < hh; y += 8) for (let x = ((y / 8) % 2) * 8; x < w; x += 16) fr(x, y, 8, 8, '#2f323b');
    const box = (x, y, ww, h2, face) => { fr(x, y, ww, h2, P1.ink); fr(x + 1, y + 1, ww - 2, h2 - 2, P1.pl); fr(x + 2, y + 2, ww - 3, h2 - 3, P1.pd); fr(x + 2, y + 2, ww - 4, h2 - 4, face || P1.pn); };
    box(8, 8, 240, 40, '#9096a3');
    tx('COIN PURSE', 16, 24, 8, P1.ink); tx('PLAYER', 16, 40, 8, '#3d414b');
    const nm = D.name.toUpperCase().slice(0, 12); tx(nm, 76, 40, 8, P1.ink);
    if (D.rank) { fr(212, 14, 28, 28, P1.ink); fr(214, 16, 24, 24, '#e8c25a'); tx(D.rank.slice(0, 1), 226, 36, 16, P1.ink, 'center'); }
    const pcoin = (cx, cy, r, base, hi, dk) => { for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) { const d = xx * xx + yy * yy; if (d <= r * r) { fr(cx + xx, cy + yy, 1, 1, d > (r - 1) * (r - 1) ? dk : (xx + yy < -r * 0.6 ? hi : base)); } } fr(cx - 1, cy - r + 2, 2, r * 2 - 3, dk); };
    const PAL = { gold: ['#f2c640', '#fff2a0', '#9a6a10'], silver: ['#cfd5df', '#ffffff', '#6a7280'], bronze: ['#c27a3c', '#f0b074', '#6b3a16'] };
    const psack = (cx, by, col) => { const [b, hi, dk] = PAL[col]; for (let i = 0; i < 26; i++) { const wd = Math.round(Math.sin((i / 26) * Math.PI * 0.9 + 0.2) * 14 + 4); fr(cx - wd, by - 26 + i, wd * 2, 1, i > 20 ? dk : b); fr(cx - wd, by - 26 + i, 2, 1, dk); fr(cx + wd - 2, by - 26 + i, 2, 1, dk); } fr(cx - 6, by - 30, 12, 5, dk); fr(cx - 4, by - 26, 8, 2, hi); };
    const slotsX = [14, 94, 174]; const kinds = ['silver', 'gold', 'bronze'];
    const compact = (v) => (v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e5 ? Math.round(v / 1e3) + 'K' : String(v));
    kinds.forEach((k, i) => {
      const x = slotsX[i]; box(x, 60, 68, 92, '#7e8491'); fr(x + 6, 66, 56, 56, P1.ink); fr(x + 7, 67, 54, 54, '#20232a');
      const cnt = s[k]; const [b, hi, dk] = PAL[k]; const cx = x + 34;
      if (cnt <= 0) { for (let a = 0; a < 20; a++) fr(x + 20 + (a % 2) * 0, 0, 0, 0, P1.ink); tx('EMPTY', cx, 98, 8, '#555a66', 'center'); }
      else if (cnt >= 100) { psack(cx, 116, k); pcoin(cx + 16, 112, 5, b, hi, dk); }
      else { const st = Math.min(cnt, 10); for (let a = 0; a < st; a++) { fr(cx - 12, 116 - a * 4, 24, 4, dk); fr(cx - 12, 116 - a * 4, 24, 2, b); fr(cx - 12, 116 - a * 4, 24, 1, hi); } pcoin(cx, 116 - st * 4 - 6, 7, b, hi, dk); }
      tx(k.toUpperCase(), x + 34, 136, 8, P1.ink, 'center');
      tx('x' + compact(cnt), x + 34, 148, 8, '#14161b', 'center');
    });
    box(8, 160, 240, 52, '#9096a3');
    tx('TOTAL', 16, 176, 8, P1.ink); tx(D.fmt.toUpperCase().slice(0, 18), 16, 192, 8, '#14161b');
    const nextK = s.bronze > s.silver ? null : null; const prog = (s.bronze % 100) / 100;
    tx('NEXT S', 16, 206, 8, '#3d414b'); fr(80, 199, 160, 8, P1.ink); fr(81, 200, 158, 6, '#3d414b'); for (let a = 0; a < Math.round(prog * 158); a += 2) fr(81 + a, 200, 2, 6, a % 8 < 6 ? '#e8c25a' : '#c9a24a');
    tx('PRESS START', 128, 240, 8, '#c5cad4', 'center'); if (D.total >= 0) fr(30, 224, 196, 1, '#4a4f5b');
    D.c.imageSmoothingEnabled = false; D.c.drawImage(cv, 0, 0, w * S, hh * S);
    return out(D);
  };

  // ---------- 4 Woodmere ----------
  designs[4] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const s = D.s; const A = M.A;
    for (let i = 0; i < 6; i++) A.woodGrain(c, 0, i * 171, W, 171, 40 + i, i % 2 ? '#8a5f34' : '#96693b', i % 2 ? '#5c3b1e' : '#684425');
    c.fillStyle = 'rgba(0,0,0,0.5)'; for (let i = 1; i < 6; i++) c.fillRect(0, i * 171 - 2, W, 4);
    c.save(); c.translate(W / 2, 250); c.rotate(-0.012); softShadow(c, 0, 168, 380, 24, 0.5);
    A.parchment(c, -380, -170, 760, 340, 55, ['#eadbb5', '#dfcca0', '#d1ba8b']); c.strokeStyle = 'rgba(90,60,20,0.5)'; c.lineWidth = 2; c.strokeRect(-364, -154, 728, 308); c.restore();
    c.save(); c.translate(W / 2, 250); c.rotate(-0.012);
    [[-352, -142], [352, -142], [-352, 142], [352, 142]].forEach(([x, y]) => { c.fillStyle = '#3a3a3c'; c.beginPath(); c.arc(x, y, 9, 0, 7); c.fill(); c.fillStyle = '#8a8a8e'; c.beginPath(); c.arc(x - 2, y - 2, 4, 0, 7); c.fill(); });
    T(D, 'WOODMERE  GUILD  LEDGER', 0, -98, h.LABEL(22), '#6a5438');
    TF(D, D.name, 0, 0, (px) => `700 ${px}px "Fell Reg", serif`, 620, 110, 40, '#2e2216');
    if (D.sub) TF(D, D.sub, 0, 44, (px) => `italic ${px}px "IM Fell Italic", serif`, 520, 30, 16, '#4a3a24');
    c.strokeStyle = '#8c7350'; c.lineWidth = 2; c.beginPath(); c.moveTo(-250, 84); c.lineTo(250, 84); c.stroke();
    TF(D, cmpact(D), 0, 130, h.LABEL, 440, 40, 22, '#2e2216');
    c.restore();
    if (D.rank) sealWax(D, 860, 410, 44, D.rank.slice(0, 2), '#a51d22');
    const bowls = [['silver', 'SILVER', 190], ['gold', 'GOLD', 512], ['bronze', 'BRONZE', 834]];
    bowls.forEach(([k, lab, cx]) => {
      const by = 760, bw = 150; const cnt = s[k];
      softShadow(c, cx, by + 62, bw + 20, 22, 0.5);
      if (cnt >= 100) { bag(c, cx + (k === 'bronze' ? 105 : -105), by + 36, 120, '#b9a07a', '#7a6340', '#4a3420'); }
      c.beginPath(); c.moveTo(cx - bw, by); c.quadraticCurveTo(cx - bw + 10, by + 78, cx, by + 82); c.quadraticCurveTo(cx + bw - 10, by + 78, cx + bw, by); c.ellipse(cx, by, bw, 30, 0, 0, Math.PI, true); c.closePath();
      const wg = c.createLinearGradient(cx - bw, 0, cx + bw, 0); wg.addColorStop(0, '#4e3118'); wg.addColorStop(0.35, '#a37646'); wg.addColorStop(1, '#46290f'); c.fillStyle = wg; c.fill();
      c.beginPath(); c.ellipse(cx, by, bw, 30, 0, 0, Math.PI, false); c.fillStyle = wg; c.fill();
      c.strokeStyle = 'rgba(30,16,4,0.5)'; c.lineWidth = 2; c.beginPath(); c.ellipse(cx, by, bw, 30, 0, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = 'rgba(30,16,4,0.25)'; for (let i = 0; i < 4; i++) { c.beginPath(); c.ellipse(cx, by + 20 + i * 14, bw - 20 - i * 18, 8, 0, 0, Math.PI); c.stroke(); }
      if (K.sprites && K.sprites.img('pile_' + k + '_4')) {
        const idx = cnt <= 0 ? -1 : cnt === 1 ? 0 : cnt <= 6 ? 1 : cnt <= 14 ? 2 : cnt < 100 ? 3 : 4; const hts = [60, 110, 170, 190, 190];
        if (idx >= 0) K.sprites.put(D, `pile_${k}_${idx}`, cx, by + 14, hts[idx] * 1.15);
      } else pile(D, cx, by + 4, k, cnt, 34, bw * 1.15, cx);
      if (cnt <= 0) { c.fillStyle = 'rgba(20,10,2,0.55)'; c.beginPath(); c.ellipse(cx, by, bw - 10, 24, 0, 0, Math.PI * 2); c.fill(); }
      RR(c, cx - 80, 870, 160, 100, 8); const tg = c.createLinearGradient(0, 870, 0, 970); tg.addColorStop(0, '#e6d5ab'); tg.addColorStop(1, '#cdb685'); c.fillStyle = tg; c.fill(); c.strokeStyle = '#4a3420'; c.lineWidth = 3; c.stroke();
      c.fillStyle = '#3a3a3c'; c.beginPath(); c.arc(cx, 880, 5, 0, 7); c.fill();
      T(D, lab, cx, 906, h.LABEL(19), '#4a3a24');
      TF(D, n(cnt), cx, 952, (px) => `700 ${px}px "Fell Reg", serif`, 140, 52, 24, '#2e2216');
    });
    vignette(c, W, Ht, 0.35);
    return out(D);
  };

  // ---------- 5 Emblem Noir ----------
  designs[5] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const s = D.s; const GC = '#d4af37';
    c.fillStyle = '#0a0a0b'; c.fillRect(0, 0, W, Ht); glowBlob(c, W / 2, 500, 480, '212,175,55', 0.1);
    c.strokeStyle = 'rgba(212,175,55,0.5)'; c.lineWidth = 2; c.strokeRect(36, 36, W - 72, Ht - 72);
    T(D, D.name.toUpperCase().split('').join(' '), W / 2, 112, h.LABEL(40), GC);
    if (D.sub) TF(D, D.sub.toUpperCase(), W / 2, 152, h.LABEL, 560, 20, 12, '#8a7a4a');
    const cx = W / 2, cy = 520, Rr = 320;
    c.strokeStyle = GC; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, Rr, 0, 7); c.stroke(); c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, Rr - 14, 0, 7); c.stroke(); c.beginPath(); c.arc(cx, cy, Rr - 190, 0, 7); c.stroke();
    for (let i = 0; i < 120; i++) { const a = (i / 120) * Math.PI * 2; c.strokeStyle = i % 10 === 0 ? GC : 'rgba(212,175,55,0.35)'; c.lineWidth = i % 10 === 0 ? 2.5 : 1; c.beginPath(); c.moveTo(cx + Math.cos(a) * (Rr - 14), cy + Math.sin(a) * (Rr - 14)); c.lineTo(cx + Math.cos(a) * (Rr - (i % 10 === 0 ? 40 : 28)), cy + Math.sin(a) * (Rr - (i % 10 === 0 ? 40 : 28))); c.stroke(); }
    const arcs = [['gold', -Math.PI / 2, Math.min(1, Math.log10(s.gold + 1) / 3)], ['silver', Math.PI / 6, Math.min(1, s.silver / 100)], ['bronze', (5 * Math.PI) / 6, Math.min(1, s.bronze / 100)]];
    arcs.forEach(([k, a0, f]) => {
      const m = D.h.METAL[k]; const span = (Math.PI * 2) / 3 - 0.3; const st = a0 - span / 2 + (k === 'gold' ? 0 : 0);
      c.strokeStyle = 'rgba(255,255,255,0.08)'; c.lineWidth = 14; c.lineCap = 'round'; c.beginPath(); c.arc(cx, cy, Rr - 82, st, st + span); c.stroke();
      if (f > 0) { glow(c, m.hi, 14, () => { c.strokeStyle = m.hi; c.lineWidth = 14; c.beginPath(); c.arc(cx, cy, Rr - 82, st, st + span * f); c.stroke(); }); }
      c.lineCap = 'butt';
      const mx = cx + Math.cos(a0) * (Rr - 82), my = cy + Math.sin(a0) * (Rr - 82);
      glowBlob(c, mx, my, 70, k === 'gold' ? '255,210,90' : k === 'silver' ? '200,215,240' : '230,140,80', 0.25); D.h.coin(c, mx, my - 2, 36, k);
      const lx = cx + Math.cos(a0) * (Rr + 0), ly = cy + Math.sin(a0) * (Rr - 0);
      const ty = k === 'gold' ? my + 100 : my + 82;
      TF(D, n(s[k]), mx, ty, (px) => `700 ${px}px "Cinzel", serif`, 150, 40, 18, '#f1e3b8');
      T(D, k.toUpperCase(), mx, ty + 28, h.LABEL(15), '#8a7a4a');
    });
    const tk = topKind(D); D.h.coin(c, cx, cy - 56, 54, tk);
    c.strokeStyle = GC; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy - 56, 66, 0, 7); c.stroke();
    TF(D, D.fmt.toUpperCase(), cx, cy + 62, h.LABEL, 230, 34, 16, '#f1e3b8');
    T(D, 'T O T A L', cx, cy + 92, h.LABEL(13), '#8a7a4a');
    c.strokeStyle = 'rgba(212,175,55,0.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(380, 928); c.lineTo(644, 928); c.stroke();
    T(D, 'T H E   P U R S E', W / 2, 970, h.LABEL(18), GC);
    if (D.rank) { c.strokeStyle = GC; c.lineWidth = 2; c.beginPath(); c.arc(W - 110, 940, 34, 0, 7); c.stroke(); T(D, D.rank.slice(0, 2), W - 110, 954, `700 38px "Cinzel Deco", serif`, GC); }
    return out(D);
  };
};
