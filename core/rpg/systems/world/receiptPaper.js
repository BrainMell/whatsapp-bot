'use strict';
// ═══════════════════════════════════════════════════════════════════════════
//  RECEIPT PAPER — the pop-up note the shopkeeper slides across the counter
//  when you buy something (owner 2026-12-13: "when someone buys an item take
//  that image card and add a paper pop up with info"). Drawn over the shop
//  scene by structureScenes.drawPanel when spec.receipt is present.
//
//  receipt: { name, rarity, desc, price, qty, id, kind, note, buyer, title, stamp, priceLabel, qtyLabel }  (the last four relabel it for crafting)
//  Everything is plain text; the icon is a procedural prop picked from the
//  item's id/kind so it never depends on art files existing.
// ═══════════════════════════════════════════════════════════════════════════
const KT = require('./interiorKit');

const RARITY = {
    COMMON: { col: '#b9b2a0', label: 'COMMON' },
    UNCOMMON: { col: '#4fae5e', label: 'UNCOMMON' },
    RARE: { col: '#4a86e0', label: 'RARE' },
    EPIC: { col: '#a05ce0', label: 'EPIC' },
    LEGENDARY: { col: '#e8932a', label: 'LEGENDARY' },
    MYTHIC: { col: '#d8343a', label: 'MYTHIC' },
};

function wrapText(ctx, text, maxW, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
    return lines;
}

function iconKind(r) {
    const s = `${r.kind || ''} ${r.id || ''} ${r.name || ''}`.toLowerCase();
    if (/potion|elixir|tonic|heal|mana|brew|flask|vial|serum/.test(s)) return 'potion';
    if (/sword|blade|axe|dagger|bow|staff|wand|spear|mace|katana|weapon/.test(s)) return 'weapon';
    if (/helm|armor|armour|plate|shield|boots|gauntlet|robe|mail/.test(s)) return 'armor';
    if (/scroll|tome|book|skill|rune|spell|grimoire|codex/.test(s)) return 'scroll';
    if (/ring|amulet|charm|talisman|pendant|gem|crystal/.test(s)) return 'gem';
    return 'sack';
}

function drawIcon(c, kind, x, y, col) {
    const rng = KT.mulberry32(7);
    c.save();
    if (kind === 'potion') KT.bottle(c, x, y + 38, 2.0, col, 0);
    else if (kind === 'weapon') KT.sword(c, x - 6, y + 20, 70, 0.5, 1.35);
    else if (kind === 'armor') KT.shield(c, x, y + 8, 1.45, col);
    else if (kind === 'scroll') KT.scroll(c, x, y + 4, 1.45, rng, -0.25);
    else if (kind === 'gem') {
        KT.glow(c, x, y, 80, col, 0.55);
        c.fillStyle = col; c.strokeStyle = 'rgba(10,5,2,0.9)'; c.lineWidth = 3.2;
        c.beginPath(); c.moveTo(x, y - 44); c.lineTo(x + 36, y - 10); c.lineTo(x + 22, y + 38); c.lineTo(x - 22, y + 38); c.lineTo(x - 36, y - 10); c.closePath(); c.fill(); c.stroke();
        c.strokeStyle = 'rgba(255,255,255,0.65)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 36, y - 10); c.lineTo(x + 36, y - 10); c.moveTo(x, y - 44); c.lineTo(x - 12, y - 10); c.lineTo(x - 22, y + 38); c.moveTo(x, y - 44); c.lineTo(x + 12, y - 10); c.lineTo(x + 22, y + 38); c.stroke();
    } else KT.sack(c, x, y + 44, 1.15, '#c8b07a', '#e6c04a');
    c.restore();
}

/** draw the paper note. u scales from the 1400x1000 card. */
function draw(ctx, W, H, r = {}) {
    const rar = RARITY[String(r.rarity || 'COMMON').toUpperCase()] || RARITY.COMMON;
    const pw = 420, ph = 560, px = W - pw - 64, py = 150, rot = 0.04;
    const c = ctx;
    c.save();
    c.translate(px + pw / 2, py + ph / 2); c.rotate(rot); c.translate(-pw / 2, -ph / 2);

    // drop shadow
    c.fillStyle = 'rgba(8,4,2,0.45)'; c.beginPath(); c.moveTo(14, 18); c.lineTo(pw + 14, 18); c.lineTo(pw + 14, ph + 24); c.lineTo(14, ph + 24); c.closePath(); c.fill();

    // paper body with a torn bottom edge
    const tear = (() => { const g = KT.mulberry32(11), pts = []; for (let i = 0; i <= 28; i++) pts.push([i * pw / 28, ph + (i % 2 ? 12 : -2) + (g() - 0.5) * 8]); return pts; })();
    c.beginPath(); c.moveTo(0, 0); c.lineTo(pw, 0); c.lineTo(pw, ph - 6); for (let i = tear.length - 1; i >= 0; i--) c.lineTo(tear[i][0], tear[i][1]); c.closePath();
    const pg = c.createLinearGradient(0, 0, pw, ph); pg.addColorStop(0, '#f6ead0'); pg.addColorStop(0.55, '#ecdcb4'); pg.addColorStop(1, '#dcc99a');
    c.fillStyle = pg; c.fill(); c.strokeStyle = 'rgba(70,44,16,0.9)'; c.lineWidth = 3; c.stroke();
    c.save(); c.clip();
    const fr = KT.mulberry32(21); for (let i = 0; i < 140; i++) { c.fillStyle = `rgba(110,70,20,${0.03 + fr() * 0.06})`; c.fillRect(fr() * pw, fr() * ph, 1 + fr() * 14, 1); }
    const sg = c.createRadialGradient(pw / 2, ph / 2, ph * 0.3, pw / 2, ph / 2, ph * 0.8); sg.addColorStop(0, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(120,70,20,0.28)'); c.fillStyle = sg; c.fillRect(0, 0, pw, ph + 20);
    c.restore();

    // inner rule
    c.strokeStyle = 'rgba(120,80,30,0.5)'; c.lineWidth = 2; KT.rr(c, 16, 16, pw - 32, ph - 38, 6); c.stroke();

    // header
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#5a3416'; c.font = '27px "Cinzel Deco", Cinzel'; c.fillText(String(r.title || 'RECEIPT OF SALE').slice(0, 20), pw / 2, 52);
    c.strokeStyle = 'rgba(120,80,30,0.7)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(60, 76); c.lineTo(pw - 60, 76); c.stroke();
    c.fillStyle = 'rgba(120,80,30,0.7)'; c.beginPath(); c.arc(pw / 2, 76, 4, 0, Math.PI * 2); c.fill();

    // icon medallion
    const ix = pw / 2, iy = 150;
    KT.glow(c, ix, iy, 110, rar.col, 0.35);
    c.fillStyle = 'rgba(70,44,16,0.12)'; c.beginPath(); c.arc(ix, iy, 62, 0, Math.PI * 2); c.fill();
    c.strokeStyle = rar.col; c.lineWidth = 6; c.beginPath(); c.arc(ix, iy, 62, 0, Math.PI * 2); c.stroke(); c.strokeStyle = 'rgba(40,24,8,0.8)'; c.lineWidth = 2; c.beginPath(); c.arc(ix, iy, 68, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.arc(ix, iy, 56, 0, Math.PI * 2); c.stroke();
    c.save(); c.beginPath(); c.arc(ix, iy, 56, 0, Math.PI * 2); c.clip(); drawIcon(c, iconKind(r), ix, iy, rar.col); c.restore();
    if ((r.qty || 1) > 1) { c.fillStyle = '#2a1a0c'; KT.rr(c, ix + 34, iy + 34, 54, 30, 9); c.fill(); c.fillStyle = '#f6e3a8'; c.font = '19px Cinzel'; c.fillText(`×${r.qty}`, ix + 61, iy + 50); }

    // name (auto-fit) + rarity pill
    let fs = 31; c.font = `${fs}px "Cinzel Deco", Cinzel`; const nm = String(r.name || 'Item').slice(0, 40);
    while (fs > 17 && c.measureText(nm).width > pw - 70) { fs -= 2; c.font = `${fs}px "Cinzel Deco", Cinzel`; }
    c.fillStyle = '#3a2210'; c.fillText(nm, pw / 2, 250);
    c.font = '15px Cinzel'; const lw = c.measureText(rar.label).width + 30;
    c.fillStyle = rar.col; KT.rr(c, pw / 2 - lw / 2, 274, lw, 26, 13); c.fill(); c.strokeStyle = 'rgba(30,16,6,0.85)'; c.lineWidth = 2; c.stroke(); c.fillStyle = '#fff8e6'; c.fillText(rar.label, pw / 2, 288);

    // description
    c.fillStyle = '#4a2f16'; c.font = '19px "IM Fell", Medieval'; c.textAlign = 'center';
    const dl = wrapText(c, r.desc || '', pw - 84, 4); dl.forEach((ln, i) => c.fillText(ln, pw / 2, 326 + i * 25));

    // dotted rule + rows
    const ry = 326 + Math.max(1, dl.length) * 25 + 10;
    c.strokeStyle = 'rgba(90,52,22,0.7)'; c.lineWidth = 2; c.setLineDash([2, 6]); c.lineCap = 'round'; c.beginPath(); c.moveTo(40, ry); c.lineTo(pw - 40, ry); c.stroke(); c.setLineDash([]);
    c.textAlign = 'left'; c.font = '17px Medieval'; c.fillStyle = '#7a5428';
    c.fillText(String(r.qtyLabel || 'QUANTITY').slice(0, 14), 44, ry + 26); c.fillText(String(r.priceLabel || 'PRICE PAID').slice(0, 14), 44, ry + 58);
    c.textAlign = 'right'; c.font = '22px Cinzel'; c.fillStyle = '#3a2210';
    c.fillText(`${r.qty || 1}`, pw - 44, ry + 26); c.fillText(String(r.price || '—').slice(0, 20), pw - 44, ry + 58);

    // footer
    c.textAlign = 'center'; c.fillStyle = '#6a4420'; c.font = '17px "IM Fell Italic", "IM Fell", Medieval';
    c.fillText(String(r.note || 'Thank you — come again!').slice(0, 40), pw / 2 - 36, ph - 44);

    // PAID stamp
    c.save(); c.translate(96, 196); c.rotate(-0.3); c.strokeStyle = 'rgba(190,40,40,0.82)'; c.fillStyle = 'rgba(190,40,40,0.82)'; c.lineWidth = 5; KT.rr(c, -64, -26, 128, 52, 8); c.stroke(); c.lineWidth = 2; KT.rr(c, -58, -20, 116, 40, 5); c.stroke(); const _st = String(r.stamp || 'PAID').toUpperCase().slice(0, 8); let _fs = 34; c.font = `${_fs}px "Cinzel Deco", Cinzel`; while (_fs > 16 && c.measureText(_st).width > 100) { _fs -= 2; c.font = `${_fs}px "Cinzel Deco", Cinzel`; } c.textAlign = 'center'; c.fillText(_st, 0, Math.round(_fs / 11)); c.restore();

    // wax seal
    c.save(); c.translate(pw - 72, ph - 66); const wg = c.createRadialGradient(-6, -6, 3, 0, 0, 34); wg.addColorStop(0, '#e24a4a'); wg.addColorStop(1, '#8a1a1a'); c.fillStyle = wg; c.beginPath(); for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2, rr2 = 32 + (i % 2) * 5; c.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2); } c.closePath(); c.fill(); c.strokeStyle = 'rgba(50,8,8,0.9)'; c.lineWidth = 2.4; c.stroke(); c.strokeStyle = 'rgba(255,200,200,0.5)'; c.lineWidth = 2.4; c.beginPath(); c.arc(0, 0, 20, 0, Math.PI * 2); c.stroke(); c.fillStyle = 'rgba(255,214,214,0.8)'; c.font = '22px "Cinzel Deco", Cinzel'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('M', 0, 2); c.restore();

    // masking tape on the top corners
    for (const [tx, ta] of [[44, -0.5], [pw - 44, 0.5]]) { c.save(); c.translate(tx, 6); c.rotate(ta); c.fillStyle = 'rgba(236,224,170,0.82)'; c.fillRect(-34, -13, 68, 26); c.strokeStyle = 'rgba(120,100,50,0.55)'; c.lineWidth = 1.5; c.strokeRect(-34, -13, 68, 26); c.fillStyle = 'rgba(255,255,255,0.3)'; c.fillRect(-34, -13, 68, 6); c.restore(); }
    c.restore();
}

module.exports = { draw, iconKind, RARITY };
