'use strict';
// ── realistic cast shadow ────────────────────────────────────────────────
// Throws the sprite's OWN silhouette onto the floor: flattened (length), skewed
// away from the light (skew), soft (blur), fading toward the tip. Sits under the
// existing contact shadow, which keeps the feet glued to the ground.
//
// drawCastShadow(ctx, img, srcRect, dest, o)
//   img      – Image/Canvas holding the sprite
//   srcRect  – {sx, sy, sw, sh} the region of img that is drawn
//   dest     – {x, y, w, h, feetY, flip}  where the sprite lands on ctx; feetY is the
//              canvas Y of the ground contact (shadow starts there)
//   o        – {dir: +1 shadow falls right / -1 left, len: 0.34 flatten, skew: 0.55,
//               opacity: 0.42, blur: 3 (downscale factor), alpha: 1}

const { createCanvas } = require('canvas');

function drawCastShadow(ctx, img, srcRect, dest, o = {}) {
    try {
        const dir = o.dir === -1 ? -1 : 1;
        const len = o.len != null ? o.len : 0.34, skew = o.skew != null ? o.skew : 0.55;
        const opacity = (o.opacity != null ? o.opacity : 0.42) * (o.alpha != null ? o.alpha : 1);
        if (opacity <= 0.01) return;
        const dw = Math.max(2, Math.round(dest.w)), dh = Math.max(2, Math.round(dest.h));
        const feetFromTop = Math.max(2, Math.min(dh, dest.feetY - dest.y));       // ground line inside the sprite box
        // 1) silhouette (alpha only, black)
        const sil = createCanvas(dw, dh), sc = sil.getContext('2d');
        sc.imageSmoothingEnabled = false;
        if (dest.flip) { sc.translate(dw, 0); sc.scale(-1, 1); }
        sc.drawImage(img, srcRect.sx, srcRect.sy, srcRect.sw, srcRect.sh, 0, 0, dw, dh);
        sc.setTransform(1, 0, 0, 1, 0, 0);
        sc.globalCompositeOperation = 'source-in';
        sc.fillStyle = '#000'; sc.fillRect(0, 0, dw, dh);
        // 2) project onto the floor: x' = x + dir*skew*height, y' = len*height
        const reach = feetFromTop * skew, depth = feetFromTop * len;
        const pad = 6;
        const sw2 = Math.ceil(dw + reach + pad * 2), sh2 = Math.ceil(depth + pad * 2 + 4);
        const sh = createCanvas(sw2, sh2), hc = sh.getContext('2d');
        const ox = dir > 0 ? pad : pad + reach;       // where the foot origin sits inside the shadow canvas
        hc.setTransform(1, 0, -dir * skew, -len, ox, pad);
        hc.drawImage(sil, 0, -feetFromTop);
        hc.setTransform(1, 0, 0, 1, 0, 0);
        // 3) fade toward the tip (distance from the feet)
        hc.globalCompositeOperation = 'destination-in';
        const fg = hc.createLinearGradient(0, pad, 0, pad + depth);
        fg.addColorStop(0, 'rgba(0,0,0,1)'); fg.addColorStop(1, 'rgba(0,0,0,0.12)');
        hc.fillStyle = fg; hc.fillRect(0, 0, sw2, sh2);
        hc.globalCompositeOperation = 'source-over';
        // 4) soften: down-then-up scale is a cheap, dependable blur in node-canvas
        const f = Math.max(1, o.blur != null ? o.blur : 3);
        const tw = Math.max(1, Math.round(sw2 / f)), th = Math.max(1, Math.round(sh2 / f));
        const tiny = createCanvas(tw, th), tc = tiny.getContext('2d');
        tc.imageSmoothingEnabled = true; tc.drawImage(sh, 0, 0, tw, th);
        // 5) composite under the actor
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = Math.min(1, opacity);
        ctx.drawImage(tiny, 0, 0, tw, th, dest.x - ox, dest.feetY - pad, sw2, sh2);
        ctx.restore();
    } catch (e) { /* shadows are cosmetic — never block a render */ }
}

module.exports = { drawCastShadow };
