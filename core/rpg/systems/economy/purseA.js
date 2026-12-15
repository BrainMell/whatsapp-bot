'use strict';

module.exports = function (M) {
  const { K, designs } = M;
  const { mk, out, T, TF, rnd, RR, softShadow, vignette, speckle, glowBlob, sparkle, stack, flatCoin, lyingCoin, hoard, sack, sealWax, topKind, cmpact, rgba, glow, n, KINDS } = K;

  function parchment(c, x, y, w, h, seed, base) {
    const g = c.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, base ? base[0] : '#e6d6b0'); g.addColorStop(0.5, base ? base[1] : '#dcc99c'); g.addColorStop(1, base ? base[2] : '#cdb585');
    c.fillStyle = g; c.fillRect(x, y, w, h);
    const R = rnd(seed);
    for (let i = 0; i < 90; i++) { const px = x + R() * w, py = y + R() * h, r = 20 + R() * 90; const gg = c.createRadialGradient(px, py, 0, px, py, r); const dark = R() > 0.5; gg.addColorStop(0, dark ? 'rgba(120,90,40,0.07)' : 'rgba(255,245,215,0.09)'); gg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gg; c.fillRect(px - r, py - r, r * 2, r * 2); }
    speckle(c, x, y, w, h, 2600, seed + 1, '90,64,28', 0.04, 0.16);
    c.strokeStyle = 'rgba(110,80,40,0.06)'; c.lineWidth = 1;
    for (let i = 0; i < 70; i++) { const px = x + R() * w, py = y + R() * h; c.beginPath(); c.moveTo(px, py); c.lineTo(px + (R() - 0.5) * 40, py + (R() - 0.5) * 14); c.stroke(); }
    const ed = c.createRadialGradient(x + w / 2, y + h / 2, Math.min(w, h) * 0.38, x + w / 2, y + h / 2, Math.max(w, h) * 0.78); ed.addColorStop(0, 'rgba(90,60,20,0)'); ed.addColorStop(1, 'rgba(90,60,20,0.34)'); c.fillStyle = ed; c.fillRect(x, y, w, h);
  }
  function woodGrain(c, x, y, w, h, seed, light, dark) {
    const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, light); g.addColorStop(1, dark); c.fillStyle = g; c.fillRect(x, y, w, h);
    const R = rnd(seed); c.lineWidth = 1;
    for (let i = 0; i < Math.max(8, h / 4); i++) { const yy = y + R() * h; c.strokeStyle = `rgba(40,22,8,${0.08 + R() * 0.18})`; c.beginPath(); c.moveTo(x, yy); c.bezierCurveTo(x + w * 0.3, yy + (R() - 0.5) * 6, x + w * 0.6, yy + (R() - 0.5) * 6, x + w, yy + (R() - 0.5) * 4); c.stroke(); }
    for (let i = 0; i < 3; i++) { const kx = x + R() * w, ky = y + h * (0.25 + R() * 0.5); c.strokeStyle = 'rgba(40,22,8,0.28)'; for (let k = 1; k < 4; k++) { c.beginPath(); c.ellipse(kx, ky, 8 * k, 3 * k, 0, 0, Math.PI * 2); c.stroke(); } }
  }
  function inkRule(D, cx, y, w, color) {
    const c = D.c; c.strokeStyle = color; c.lineWidth = 2;
    c.beginPath(); c.moveTo(cx - w / 2, y); c.lineTo(cx - 22, y); c.moveTo(cx + 22, y); c.lineTo(cx + w / 2, y); c.stroke();
    c.fillStyle = color; c.beginPath(); c.moveTo(cx, y - 8); c.lineTo(cx + 8, y); c.lineTo(cx, y + 8); c.lineTo(cx - 8, y); c.closePath(); c.fill();
    c.lineWidth = 1.2; c.beginPath(); c.moveTo(cx - w / 2 + 30, y - 5); c.lineTo(cx - 40, y - 5); c.moveTo(cx + 40, y - 5); c.lineTo(cx + w / 2 - 30, y - 5); c.stroke();
  }
  function icon(D, cx, cy, r, kind) { D.h.coin(D.c, cx, cy, r, kind); }

  // ---------- 7 Royal Decree (reference design): parchment, wooden table, pouches, three ledger slots, wax seal ----------
  designs[7] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const INK = '#2e2216', SEPIA = '#5a4630';
    parchment(c, 0, 0, W, Ht, 71);
    c.strokeStyle = SEPIA; c.lineWidth = 4; c.strokeRect(34, 34, W - 68, Ht - 68); c.lineWidth = 1.5; c.strokeRect(50, 50, W - 100, Ht - 100);
    [[62, 62], [W - 62, 62], [62, Ht - 62], [W - 62, Ht - 62]].forEach(([x, y]) => sparkle(c, x, y, 13, SEPIA));
    T(D, '–  BY ORDER OF THE GUILD  –', W / 2, 104, h.LABEL(21), '#6a5438');
    inkRule(D, W / 2, 128, 460, SEPIA);
    T(D, 'THE COIN PURSE OF', W / 2, 188, h.LABEL(34), INK);
    TF(D, D.name, W / 2, 292, (px) => `700 ${px}px "Fell Reg", "IM Fell Italic", serif`, 760, 122, 44, INK);
    if (D.sub) TF(D, D.sub, W / 2, 346, (px) => `italic ${px}px "IM Fell Italic", serif`, 620, 36, 20, '#3d2e1c');
    inkRule(D, W / 2, 378, 520, SEPIA);
    // table
    const ty = 600;
    softShadow(c, W / 2, ty + 120, 430, 30, 0.35);
    c.fillStyle = '#6b4a2a'; c.fillRect(120, ty + 40, 22, 120); c.fillRect(W - 142, ty + 40, 22, 120);
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(138, ty + 40, 4, 120); c.fillRect(W - 126, ty + 40, 4, 120);
    c.fillStyle = '#7a5833'; c.fillRect(150, ty + 60, W - 300, 16);
    woodGrain(c, 84, ty, W - 168, 50, 9, '#a98353', '#7c5c35');
    c.fillStyle = 'rgba(255,235,190,0.35)'; c.fillRect(84, ty, W - 168, 3); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(84, ty + 47, W - 168, 3);
    // coins on the table: silver left, gold centre, bronze right
    const baseY = ty + 4; const s = D.s;
    const tl = 480;
    // silver
    if (s.silver >= 100) { sack(D, 175, baseY, 118, 'silver', true); } else if (s.silver > 0) { sack(D, 175, baseY, 100, 'silver', false); }
    if (s.silver > 0) { stack(D, 305, baseY, 'silver', s.silver >= 15 ? 14 : s.silver, 46, 14); flatCoin(D, 392, baseY - 28, 32, 'silver', 0.15); } else { K.dish(D, 300, baseY - 4, 56, 'rgba(90,70,45,0.6)'); }
    // gold
    if (s.gold > 0) { if (s.gold >= 50) { sack(D, 520, baseY, 112, 'gold', true); } else { stack(D, 520, baseY, 'gold', Math.min(s.gold, 14), 44, 14); flatCoin(D, 585, baseY - 24, 30, 'gold', 0.1); } } else { lyingCoin(D, 520, baseY - 14, 44, 'gold'); c.fillStyle = 'rgba(120,96,60,0.28)'; c.beginPath(); c.ellipse(520, baseY - 14, 46, 18, 0, 0, Math.PI * 2); c.fill(); }
    // bronze
    if (s.bronze > 0) { stack(D, 680, baseY, 'bronze', s.bronze >= 20 ? 14 : s.bronze, 46, 14); flatCoin(D, 766, baseY - 28, 32, 'bronze', -0.12); if (s.bronze >= 40) sack(D, 860, baseY, 112, 'bronze', true); } else K.dish(D, 700, baseY - 4, 56, 'rgba(90,70,45,0.6)');
    // ledger slots
    const slots = [['silver', 'SILVER', 168], ['gold', 'GOLD', 407], ['bronze', 'BRONZE', 646]]; const hi = topKind(D);
    slots.forEach(([k, lab, x]) => {
      const sx = x, sy = 700, sw = 210, sh = 132; const lit = k === hi;
      RR(c, sx, sy, sw, sh, 14); const g = c.createLinearGradient(0, sy, 0, sy + sh); g.addColorStop(0, lit ? '#ecd09a' : '#e9d9b2'); g.addColorStop(1, lit ? '#e0bf84' : '#dcc89a'); c.fillStyle = g; c.fill();
      c.strokeStyle = '#8c7350'; c.lineWidth = 2; c.stroke(); c.strokeStyle = 'rgba(255,245,215,0.5)'; c.lineWidth = 1; RR(c, sx + 4, sy + 4, sw - 8, sh - 8, 11); c.stroke();
      T(D, lab, sx + 24, sy + 44, h.LABEL(21), '#3d2e1c', 'left');
      icon(D, sx + sw - 34, sy + 38, 19, k);
      TF(D, n(s[k]), sx + sw / 2, sy + 108, (px) => `700 ${px}px "Fell Reg", "Cinzel", serif`, sw - 40, 76, 36, INK);
    });
    c.strokeStyle = SEPIA; c.lineWidth = 1.5; c.beginPath(); c.moveTo(180, 870); c.lineTo(W - 180, 870); c.stroke();
    c.fillStyle = SEPIA; c.beginPath(); c.moveTo(W / 2, 862); c.lineTo(W / 2 + 8, 870); c.lineTo(W / 2, 878); c.lineTo(W / 2 - 8, 870); c.closePath(); c.fill();
    TF(D, cmpact(D), W / 2, 924, h.LABEL, 520, 50, 26, INK);
    T(D, 'Let it be known throughout the realm.', W / 2, 972, `italic 30px "IM Fell Italic", serif`, '#5a4630');
    sealWax(D, W - 140, Ht - 120, 58, (D.rank || '⚜').slice(0, 2), '#a51d22');
    vignette(c, W, Ht, 0.12);
    return out(D);
  };

  M.A = { parchment, woodGrain, inkRule, icon };
};
