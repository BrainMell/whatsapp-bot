'use strict';

module.exports = function (M) {
  const { K, designs } = M;
  const { mk, out, T, TF, rnd, RR, softShadow, vignette, speckle, glowBlob, sparkle, flatCoin, lyingCoin, sealWax, topKind, cmpact, rgba, glow, n, clamp } = K;
  const lvl = (v) => (v <= 0 ? 0 : clamp(0.14 + 0.86 * Math.log10(v) / 2, 0.14, 1));
  const RGB = { gold: '255,210,90', silver: '200,220,255', bronze: '240,150,90' };

  // ---------- 6 Soul Forge ----------
  designs[6] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const s = D.s; const R = rnd(61);
    const g = c.createRadialGradient(W / 2, 470, 40, W / 2, 470, 760); g.addColorStop(0, '#1c2a5a'); g.addColorStop(0.6, '#0e1634'); g.addColorStop(1, '#060a1a'); c.fillStyle = g; c.fillRect(0, 0, W, Ht);
    for (let i = 0; i < 160; i++) { const r = R() * 2.2; c.fillStyle = `rgba(200,220,255,${0.2 + R() * 0.7})`; c.beginPath(); c.arc(R() * W, R() * Ht, r, 0, 7); c.fill(); }
    for (let i = 0; i < 14; i++) sparkle(c, R() * W, R() * Ht, 4 + R() * 6, 'rgba(232,194,90,0.7)');
    T(D, 'S O U L   F O R G E', W / 2, 92, h.LABEL(24), '#c9a24a');
    TF(D, D.name, W / 2, 168, (px) => `700 ${px}px "Cinzel Deco", serif`, 660, 66, 30, '#f4e6b0');
    if (D.sub) TF(D, D.sub, W / 2, 206, (px) => `italic ${px}px "IM Fell Italic", serif`, 520, 26, 15, '#9db0d8');
    const cx = W / 2, cy = 520;
    const rings = [['bronze', 300, 0.35], ['silver', 215, 0.35], ['gold', 130, 0.35]];
    rings.forEach(([k, r, t]) => {
      glow(c, 'rgba(232,194,90,0.8)', 16, () => { c.strokeStyle = '#d8b25a'; c.lineWidth = 3; c.beginPath(); c.ellipse(cx, cy, r, r * t * 2.2, 0, 0, Math.PI * 2); c.stroke(); });
      c.strokeStyle = 'rgba(232,194,90,0.25)'; c.lineWidth = 1; c.beginPath(); c.ellipse(cx, cy, r + 10, (r + 10) * t * 2.2, 0, 0, Math.PI * 2); c.stroke();
      const cnt = s[k]; const k2 = cnt <= 0 ? 0 : clamp(Math.round(Math.log2(cnt + 1) * 1.4), 1, 12); const ph = k === 'gold' ? 0.4 : k === 'silver' ? 1.3 : 2.2;
      const pts = []; for (let i = 0; i < k2; i++) { const a = ph + (i / Math.max(k2, 1)) * Math.PI * 2; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * t * 2.2, a]); }
      pts.sort((a, b) => a[1] - b[1]).forEach(([x, y], i) => { glowBlob(c, x, y, 46, RGB[k], 0.3); D.h.coin(c, x, y, 20 + (y - (cy - r * t * 2.2)) / (r * t * 4.4) * 8, k); });
      if (cnt >= 100) { const x = cx + (k === 'gold' ? 0 : k === 'silver' ? -r : r), y = cy + (k === 'gold' ? r * t * 2.2 : 0); const og = c.createRadialGradient(x - 8, y - 8, 4, x, y, 40); og.addColorStop(0, '#ffffff'); og.addColorStop(0.35, `rgba(${RGB[k]},0.95)`); og.addColorStop(1, `rgba(${RGB[k]},0.25)`); glow(c, `rgba(${RGB[k]},1)`, 30, () => { c.fillStyle = og; c.beginPath(); c.arc(x, y, 38, 0, 7); c.fill(); }); }
    });
    glowBlob(c, cx, cy, 120, '120,160,255', 0.5);
    c.fillStyle = '#0a1230'; c.beginPath(); c.arc(cx, cy, 74, 0, 7); c.fill(); glow(c, '#d8b25a', 14, () => { c.strokeStyle = '#d8b25a'; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, 74, 0, 7); c.stroke(); });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; c.strokeStyle = 'rgba(232,194,90,0.7)'; c.lineWidth = 2; c.beginPath(); c.moveTo(cx + Math.cos(a) * 74, cy + Math.sin(a) * 74); c.lineTo(cx + Math.cos(a) * 90, cy + Math.sin(a) * 90); c.stroke(); }
    TF(D, D.fmt.toUpperCase(), cx, cy + 10, h.LABEL, 120, 30, 14, '#f4e6b0'); T(D, 'SOULS BOUND', cx, cy + 34, h.LABEL(10), '#8da0cc');
    const labs = [['silver', 150], ['gold', 512], ['bronze', 874]];
    labs.forEach(([k, x]) => {
      RR(c, x - 120, 800, 240, 130, 16); const pg = c.createLinearGradient(0, 800, 0, 930); pg.addColorStop(0, 'rgba(30,44,96,0.85)'); pg.addColorStop(1, 'rgba(10,16,44,0.9)'); c.fillStyle = pg; c.fill(); glow(c, 'rgba(232,194,90,0.5)', 8, () => { c.strokeStyle = '#c9a24a'; c.lineWidth = 2.5; c.stroke(); });
      D.h.coin(c, x - 78, 846, 24, k); T(D, k.toUpperCase(), x + 18, 852, h.LABEL(20), '#c9d4f0');
      TF(D, n(s[k]), x, 914, (px) => `700 ${px}px "Cinzel", serif`, 200, 54, 24, '#f4e6b0');
    });
    if (D.rank) { glow(c, '#d8b25a', 14, () => { c.strokeStyle = '#d8b25a'; c.lineWidth = 3; c.beginPath(); c.arc(W / 2, 980, 30, 0, 7); c.stroke(); }); T(D, D.rank.slice(0, 2), W / 2, 992, `700 32px "Cinzel Deco", serif`, '#f4e6b0'); }
    vignette(c, W, Ht, 0.3);
    return out(D);
  };

  // ---------- 8 Neon Arcade ----------
  designs[8] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht } = D; const s = D.s; const hz = 560;
    const g = c.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, '#0d0221'); g.addColorStop(0.7, '#3b0a5c'); g.addColorStop(1, '#a1176b'); c.fillStyle = g; c.fillRect(0, 0, W, hz);
    const fg = c.createLinearGradient(0, hz, 0, Ht); fg.addColorStop(0, '#2a0a4a'); fg.addColorStop(1, '#07010f'); c.fillStyle = fg; c.fillRect(0, hz, W, Ht - hz);
    const sg = c.createLinearGradient(0, 330, 0, hz); sg.addColorStop(0, '#ffe45e'); sg.addColorStop(0.5, '#ff5fa2'); sg.addColorStop(1, '#c21fd6');
    c.save(); c.beginPath(); c.arc(W / 2, hz, 210, Math.PI, 0); c.clip(); c.fillStyle = sg; c.fillRect(0, 300, W, 260); c.fillStyle = '#3b0a5c'; for (let i = 0; i < 7; i++) c.fillRect(0, hz - 20 - i * 26, W, 3 + i * 1.6); c.restore();
    c.strokeStyle = '#ff2fd1'; c.lineWidth = 2; glow(c, '#ff2fd1', 10, () => { for (let i = -14; i <= 14; i++) { c.beginPath(); c.moveTo(W / 2 + i * 26, hz); c.lineTo(W / 2 + i * 150, Ht); c.stroke(); } let y = hz, d = 6; while (y < Ht) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); y += d; d *= 1.32; } });
    const neon = (str, x, y, px, col, al) => glow(c, col, 18, () => T(D, str, x, y, `${px}px "Press Start 2P", monospace`, col, al || 'center'));
    neon('COIN PURSE', W / 2, 88, 44, '#35f2ff'); neon('PLAYER 1', W / 2, 150, 22, '#ff2fd1');
    const nm = D.name.toUpperCase(); const px = D.h.fit(c, nm, (p) => `${p}px "Press Start 2P", monospace`, 760, 34, 14); neon(nm, W / 2, 200, px, '#ffe45e');
    c.strokeStyle = '#35f2ff'; glow(c, '#35f2ff', 12, () => { c.lineWidth = 4; c.strokeRect(24, 24, W - 48, Ht - 48); });
    [['silver', 'SILVER', 190, '#35f2ff'], ['gold', 'GOLD', 512, '#ffe45e'], ['bronze', 'BRONZE', 834, '#ff2fd1']].forEach(([k, lab, x, col]) => {
      const cnt = s[k]; const bw = 70, base = 780;
      const bg = c.createLinearGradient(0, 330, 0, base); bg.addColorStop(0, rgba(col, 0)); bg.addColorStop(1, rgba(col, 0.38)); c.fillStyle = bg; c.fillRect(x - bw / 2, 330, bw, base - 330);
      const bars = cnt <= 0 ? 0 : clamp(Math.round(Math.log2(cnt + 1) * 1.15), 1, 8);
      for (let i = 0; i < 8; i++) { const on = i < bars; glow(c, col, on ? 16 : 0, () => { c.fillStyle = on ? col : 'rgba(255,255,255,0.08)'; c.fillRect(x - 54, base - 28 - i * 28, 108, 18); }); }
      glow(c, col, 24, () => { c.strokeStyle = col; c.lineWidth = 4; c.beginPath(); c.arc(x, 380, 62, 0, 7); c.stroke(); c.lineWidth = 2; c.beginPath(); c.arc(x, 380, 46, 0, 7); c.stroke(); });
      c.fillStyle = 'rgba(8,2,20,0.85)'; c.beginPath(); c.arc(x, 380, 44, 0, 7); c.fill(); D.h.coin(c, x, 380, 34, k);
      neon(lab, x, 826, 16, col); neon(n(cnt), x, 876, D.h.fit(c, n(cnt), (p) => `${p}px "Press Start 2P", monospace`, 250, 34, 14), '#ffffff');
    });
    neon('SCORE ' + String(D.total).padStart(8, '0').slice(-9), W / 2, 960, 26, '#ffe45e');
    if (D.rank) neon('RANK ' + D.rank.slice(0, 2), W - 130, 66, 16, '#35f2ff');
    return out(D);
  };

  // ---------- 9 Rune Monolith ----------
  designs[9] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const s = D.s; const R = rnd(91);
    const g = c.createLinearGradient(0, 0, 0, Ht); g.addColorStop(0, '#1d2522'); g.addColorStop(1, '#0c110f'); c.fillStyle = g; c.fillRect(0, 0, W, Ht);
    speckle(c, 0, 0, W, Ht, 4500, 9, '120,150,140', 0.03, 0.14); glowBlob(c, W / 2, 500, 520, '40,160,150', 0.12);
    c.strokeStyle = '#3a4a44'; c.lineWidth = 8; c.strokeRect(30, 30, W - 60, Ht - 60); c.strokeStyle = 'rgba(60,200,190,0.35)'; c.lineWidth = 2; c.strokeRect(44, 44, W - 88, Ht - 88);
    const RUNES = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
    T(D, 'ᚱ ᚢ ᚾ ᛖ   ᛗ ᛟ ᚾ ᛟ ᛚ ᛁ ᚦ ᚺ', W / 2, 98, '32px "Noto Runic", serif', '#3fc9bd');
    TF(D, D.name, W / 2, 178, (px) => `700 ${px}px "Cinzel Deco", serif`, 680, 70, 30, '#cfe2da');
    if (D.sub) TF(D, D.sub, W / 2, 216, (px) => `italic ${px}px "IM Fell Italic", serif`, 540, 26, 15, '#7f9a92');
    [['silver', 'SILVER', 190, 0.92], ['gold', 'GOLD', 512, 1.0], ['bronze', 'BRONZE', 834, 0.92]].forEach(([k, lab, cx, sc]) => {
      const cnt = s[k]; const L = lvl(cnt); const baseY = 790, topY = baseY - 400 * sc, bw = 150 * sc, tw = 100 * sc; const col = k === 'bronze' ? '#ff9a3c' : k === 'gold' ? '#ffcf4a' : '#3fe0d0';
      softShadow(c, cx, baseY + 4, bw * 0.8, 14, 0.6);
      c.beginPath(); c.moveTo(cx - bw / 2, baseY); c.lineTo(cx - tw / 2, topY + 40); c.lineTo(cx, topY); c.lineTo(cx + tw / 2, topY + 40); c.lineTo(cx + bw / 2, baseY); c.closePath();
      const sg = c.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0); sg.addColorStop(0, '#202a27'); sg.addColorStop(0.45, '#46554f'); sg.addColorStop(1, '#161d1a'); c.fillStyle = sg; c.fill(); c.strokeStyle = '#0a0f0d'; c.lineWidth = 3; c.stroke();
      c.save(); c.clip(); speckle(c, cx - bw / 2, topY, bw, baseY - topY, 700, cx, '0,0,0', 0.1, 0.3); c.restore();
      const rows = 9; const lit = Math.round(rows * L);
      for (let i = 0; i < rows; i++) { const yy = baseY - 36 - i * ((baseY - topY - 150) / rows); const on = i < lit; const ch = RUNES[(i * 5 + cx) % RUNES.length] || 'ᚠ'; if (on) glowBlob(c, cx, yy - 10, 52, k === 'bronze' ? '255,140,40' : k === 'gold' ? '255,200,60' : '60,230,210', 0.28); glow(c, col, on ? 14 : 0, () => T(D, ch, cx, yy, '40px "Noto Runic", serif', on ? col : 'rgba(150,175,165,0.22)')); }
      glowBlob(c, cx, topY - 54, 90, RGB[k], cnt > 0 ? 0.4 : 0.1); c.fillStyle = '#0e1412'; c.beginPath(); c.arc(cx, topY - 54, 50, 0, 7); c.fill(); c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.arc(cx, topY - 54, 50, 0, 7); c.stroke();
      c.save(); c.globalAlpha = cnt > 0 ? 1 : 0.28; D.h.coin(c, cx, topY - 54, 38, k); c.restore();
      if (cnt >= 100) { const bx = cx + (k === 'bronze' ? -96 : 96) * sc; c.fillStyle = '#4a3320'; softShadow(c, bx, baseY + 6, 70, 12, 0.5); c.beginPath(); c.moveTo(bx - 20, baseY - 78); c.bezierCurveTo(bx - 70, baseY - 50, bx - 64, baseY, bx, baseY); c.bezierCurveTo(bx + 64, baseY, bx + 70, baseY - 50, bx + 20, baseY - 78); c.closePath(); const lg = c.createRadialGradient(bx - 14, baseY - 50, 4, bx, baseY - 30, 70); lg.addColorStop(0, '#8a5f36'); lg.addColorStop(1, '#3b2614'); c.fillStyle = lg; c.fill(); c.strokeStyle = '#1b1008'; c.lineWidth = 2; c.stroke(); flatCoin(D, bx - 6, baseY - 82, 18, k, 0.3); flatCoin(D, bx + 14, baseY - 76, 15, k, -0.4); }
      RR(c, cx - 100, baseY + 34, 200, 128, 10); c.fillStyle = '#18201d'; c.fill(); c.strokeStyle = '#3a4a44'; c.lineWidth = 3; c.stroke();
      T(D, lab, cx, baseY + 68, h.LABEL(18), '#7f9a92'); TF(D, n(cnt), cx, baseY + 130, (px) => `700 ${px}px "Cinzel", serif`, 180, 58, 24, col);
    });
    TF(D, cmpact(D), W / 2, 996, h.LABEL, 380, 28, 16, '#8fb0a6');
    if (D.rank) T(D, D.rank.slice(0, 2), W - 100, 104, '40px "Noto Runic", "Cinzel Deco", serif', '#3fc9bd');
    vignette(c, W, Ht, 0.45);
    return out(D);
  };

  // ---------- 10 Crimson Court ----------
  designs[10] = function (P, o) {
    const D = mk(o, 1024, 1024); const { c, W, Ht, h } = D; const s = D.s; const GL = '#e0b84a';
    const bg = c.createRadialGradient(W / 2, 420, 60, W / 2, 420, 760); bg.addColorStop(0, '#8e1424'); bg.addColorStop(1, '#3a0610'); c.fillStyle = bg; c.fillRect(0, 0, W, Ht);
    for (const side of [0, 1]) {
      const x0 = side ? W : 0, dir = side ? -1 : 1;
      c.beginPath(); c.moveTo(x0, 0); c.lineTo(x0 + dir * 170, 0); c.bezierCurveTo(x0 + dir * 120, 260, x0 + dir * 190, 520, x0 + dir * 90, 780); c.lineTo(x0 + dir * 60, 840); c.lineTo(x0, 840); c.closePath();
      const cg = c.createLinearGradient(x0, 0, x0 + dir * 190, 0); cg.addColorStop(0, '#2a040b'); cg.addColorStop(0.5, '#6b0c1c'); cg.addColorStop(1, '#a01a2e'); c.fillStyle = cg; c.fill();
      for (let i = 1; i < 6; i++) { c.strokeStyle = i % 2 ? 'rgba(0,0,0,0.3)' : 'rgba(255,120,130,0.12)'; c.lineWidth = 6; c.beginPath(); c.moveTo(x0 + dir * i * 28, 0); c.bezierCurveTo(x0 + dir * (i * 24 - 10), 260, x0 + dir * (i * 28 + 24), 520, x0 + dir * (i * 14), 800); c.stroke(); }
      const tx = x0 + dir * 70; c.strokeStyle = GL; c.lineWidth = 4; c.beginPath(); c.moveTo(x0 + dir * 120, 560); c.quadraticCurveTo(tx, 600, tx, 640); c.stroke(); c.fillStyle = GL; c.beginPath(); c.arc(tx, 650, 14, 0, 7); c.fill(); for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(tx + i * 4, 664); c.lineTo(tx + i * 6, 710); c.lineWidth = 3; c.strokeStyle = GL; c.stroke(); }
    }
    c.fillStyle = '#4a0612'; c.beginPath(); c.moveTo(0, 0); c.lineTo(W, 0); c.lineTo(W, 70); for (let x = W; x >= 0; x -= 64) c.quadraticCurveTo(x - 32, 110, x - 64, 70); c.closePath(); c.fill(); c.strokeStyle = GL; c.lineWidth = 4; c.beginPath(); c.moveTo(W, 70); for (let x = W; x > 0; x -= 64) c.quadraticCurveTo(x - 32, 110, x - 64, 70); c.stroke();
    const cx = W / 2, cy = 214;
    c.strokeStyle = GL; c.lineWidth = 2; c.beginPath(); c.moveTo(250, cy + 100); c.lineTo(W - 250, cy + 100); c.stroke(); sparkle(c, cx, cy + 100, 12, GL);
    TF(D, D.name, cx, cy + 22, (px) => `700 ${px}px "Cinzel Deco", serif`, 440, 74, 30, '#f6e2a0');
    T(D, 'C R I M S O N   C O U R T', cx, 118, h.LABEL(22), GL);
    if (D.sub) TF(D, D.sub, cx, cy + 72, (px) => `italic ${px}px "IM Fell Italic", serif`, 420, 26, 15, '#e8c9a0');
    const ty = 640; c.fillStyle = '#5c0916'; c.beginPath(); c.moveTo(150, ty); c.lineTo(W - 150, ty); c.lineTo(W - 90, 900); c.lineTo(90, 900); c.closePath(); const tg = c.createLinearGradient(0, ty, 0, 900); tg.addColorStop(0, '#a01a2e'); tg.addColorStop(1, '#4a0610'); c.fillStyle = tg; c.fill(); c.strokeStyle = GL; c.lineWidth = 4; c.beginPath(); c.moveTo(150, ty); c.lineTo(W - 150, ty); c.stroke(); c.beginPath(); c.moveTo(90, 892); c.lineTo(W - 90, 892); c.stroke();
    for (let i = 0; i < 34; i++) { c.beginPath(); c.moveTo(100 + i * 25, 892); c.lineTo(100 + i * 25, 912); c.lineWidth = 3; c.stroke(); }
    [['silver', 'SILVER', 215], ['gold', 'GOLD', 512], ['bronze', 'BRONZE', 809]].forEach(([k, lab, x]) => {
      const cnt = s[k]; const sc = k === 'gold' ? 1.2 : 1; const m = D.h.METAL[k];
      softShadow(c, x, ty + 14, 70 * sc, 12, 0.5);
      if (cnt >= 100) { const sx = x + (k === 'bronze' ? -118 : 118) * sc; K.sack(D, sx, ty + 8, 110, k, true); }
      const R = rnd(x); const k2 = cnt <= 0 ? 0 : clamp(Math.ceil(Math.log2(cnt + 1) * 2.6), 2, 26);
      for (let i = 0; i < k2; i++) { const row = Math.floor(Math.sqrt(i * 1.4)); const px = x + (R() - 0.5) * (80 - row * 8) * sc; const py = ty - 150 * sc - row * 11 * sc; flatCoin(D, px, py, 21 * sc, k, (R() - 0.5) * 1.4); }
      const bw = 66 * sc, bh = 130 * sc, by = ty;
      c.beginPath(); c.moveTo(x - bw, by - bh); c.quadraticCurveTo(x - bw * 0.9, by - bh * 0.35, x - 14, by - 40); c.lineTo(x - 14, by - 14); c.lineTo(x - bw * 0.8, by - 4); c.lineTo(x + bw * 0.8, by - 4); c.lineTo(x + 14, by - 14); c.lineTo(x + 14, by - 40); c.quadraticCurveTo(x + bw * 0.9, by - bh * 0.35, x + bw, by - bh); c.closePath();
      const gg = c.createLinearGradient(x - bw, 0, x + bw, 0); gg.addColorStop(0, m.dk); gg.addColorStop(0.3, m.hi); gg.addColorStop(0.6, m.mid); gg.addColorStop(1, m.dk); c.fillStyle = gg; c.fill(); c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 2; c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 3; c.beginPath(); c.ellipse(x, by - bh, bw, 12 * sc, 0, 0, Math.PI); c.stroke();
      if (cnt > 0) { for (let i = 0; i < 6; i++) flatCoin(D, x - bw * 0.8 + i * bw * 0.32, by - bh + 4 + (i % 2) * 6, 17 * sc, k, (i - 2.5) * 0.3); }
      RR(c, x - 88, 760, 176, 110, 10); c.fillStyle = 'rgba(30,2,8,0.78)'; c.fill(); c.strokeStyle = GL; c.lineWidth = 2.5; c.stroke();
      T(D, lab, x, 794, h.LABEL(18), GL); TF(D, n(cnt), x, 850, (px) => `700 ${px}px "Cinzel", serif`, 156, 52, 22, '#f6e2a0');
    });
    TF(D, cmpact(D), cx, 962, h.LABEL, 420, 44, 22, '#f6e2a0');
    if (D.rank) sealWax(D, W - 120, 944, 40, D.rank.slice(0, 2), '#a51d22');
    vignette(c, W, Ht, 0.3);
    return out(D);
  };
};
