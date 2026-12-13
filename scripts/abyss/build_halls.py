import math
import os
import random
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops

W, H = 1200, 900
S = 2
HORIZON = 468
OUT_BOSS = os.path.join('core', 'rpgasset', 'environment', 'abyss')
OUT_REG = os.path.join(OUT_BOSS, 'regular')


def hexc(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(4))


def vgrad(w, h, stops):
    arr = np.zeros((h, w, 4), dtype=np.float32)
    ys = np.linspace(0, 1, h)
    for c in range(4):
        xs = [s[0] for s in stops]
        vs = [s[1][c] for s in stops]
        arr[:, :, c] = np.interp(ys, xs, vs)[:, None]
    return Image.fromarray(arr.astype(np.uint8), 'RGBA')


def glow(size, cx, cy, rx, ry, color, strength=1.0):
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
    a = np.clip(1 - d, 0, 1) ** 2 * strength
    arr = np.zeros((h, w, 4), dtype=np.uint8)
    arr[:, :, 0] = color[0]
    arr[:, :, 1] = color[1]
    arr[:, :, 2] = color[2]
    arr[:, :, 3] = np.clip(a * 255, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, 'RGBA')


def sc(v):
    return v * S


def poly(d, pts, fill, outline=None, width=3):
    d.polygon([(sc(x), sc(y)) for x, y in pts], fill=fill)
    if outline:
        d.line([(sc(x), sc(y)) for x, y in pts] + [(sc(pts[0][0]), sc(pts[0][1]))], fill=outline, width=width * S // 2 + 1, joint='curve')


def rect(d, x0, y0, x1, y1, fill, outline=None, width=3):
    poly(d, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], fill, outline, width)


def shade(c, k):
    return (max(0, min(255, int(c[0] * k))), max(0, min(255, int(c[1] * k))), max(0, min(255, int(c[2] * k))), c[3])


def fog_layer(size, y, h, color, alpha):
    w, hh = size
    layer = Image.new('RGBA', size, (0, 0, 0, 0))
    g = vgrad(w, int(h), [(0, (color[0], color[1], color[2], 0)), (0.5, (color[0], color[1], color[2], alpha)), (1, (color[0], color[1], color[2], 0))])
    layer.alpha_composite(g, (0, int(y)))
    return layer


def column(d, cx, base, width, height, body, ink, capital=True, light=0.0):
    x0, x1 = cx - width / 2, cx + width / 2
    top = base - height
    rect(d, x0, top, x1, base, body, ink, 3)
    rect(d, x0, top, x0 + width * 0.28, base, shade(body, 1.28), None)
    rect(d, x1 - width * 0.24, top, x1, base, shade(body, 0.7), None)
    if capital:
        rect(d, x0 - width * 0.18, top - width * 0.22, x1 + width * 0.18, top + width * 0.04, shade(body, 1.1), ink, 3)
        rect(d, x0 - width * 0.14, base - width * 0.12, x1 + width * 0.14, base + width * 0.04, shade(body, 1.0), ink, 3)
    for k in range(1, 4):
        xx = x0 + width * k / 4
        d.line([(sc(xx), sc(top + 6)), (sc(xx), sc(base - 6))], fill=shade(body, 0.82), width=S)


def floor_grid(img, vp, color, alpha, rows=14, cols=18, curve=1.7):
    d = ImageDraw.Draw(img)
    bottom = H
    for i in range(1, rows + 1):
        t = (i / rows) ** curve
        y = HORIZON + (bottom - HORIZON) * t
        a = int(alpha * (0.35 + 0.65 * t))
        d.line([(0, sc(y)), (sc(W), sc(y))], fill=(color[0], color[1], color[2], a), width=S)
    for j in range(-cols, cols + 1):
        xb = vp[0] + j * 120
        a = int(alpha * 0.8)
        d.line([(sc(vp[0] + j * 14), sc(HORIZON)), (sc(xb * 1.0 + (xb - vp[0]) * 1.2), sc(bottom))], fill=(color[0], color[1], color[2], a), width=S)


def arena_ring(img, color, cx=600, cy=715, rx=380, ry=95, glow_a=120):
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for k, (m, a) in enumerate([(1.0, 255), (0.78, 200), (0.56, 140)]):
        d.ellipse([sc(cx - rx * m), sc(cy - ry * m), sc(cx + rx * m), sc(cy + ry * m)], outline=(color[0], color[1], color[2], a), width=S * (3 if k == 0 else 2))
    for i in range(12):
        a = i / 12 * math.tau
        x = cx + math.cos(a) * rx * 0.89
        y = cy + math.sin(a) * ry * 0.89
        d.ellipse([sc(x - 7), sc(y - 3), sc(x + 7), sc(y + 3)], fill=(color[0], color[1], color[2], 230))
    bl = layer.filter(ImageFilter.GaussianBlur(sc(9)))
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    out.alpha_composite(bl)
    out.alpha_composite(bl)
    out.alpha_composite(layer)
    img.alpha_composite(out)


def motes(img, rnd, color, n=70, ymin=0.15, ymax=0.9):
    d = ImageDraw.Draw(img)
    for _ in range(n):
        x = rnd.uniform(0, W)
        y = rnd.uniform(H * ymin, H * ymax)
        r = rnd.choice([2, 2, 3, 4])
        a = rnd.randint(70, 200)
        d.ellipse([sc(x - r), sc(y - r), sc(x + r), sc(y + r)], fill=(color[0], color[1], color[2], a))


def rays(img, rnd, color, n=5, alpha=36):
    layer = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(n):
        x = rnd.uniform(150, 1050)
        w0 = rnd.uniform(30, 60)
        w1 = rnd.uniform(120, 220)
        drift = rnd.uniform(-160, 160)
        poly(d, [(x - w0, 0), (x + w0, 0), (x + drift + w1, HORIZON + 160), (x + drift - w1, HORIZON + 160)], (color[0], color[1], color[2], alpha))
    layer = layer.filter(ImageFilter.GaussianBlur(sc(14)))
    img.alpha_composite(layer)


VP = (600, 330)
S_BACK = 0.36


def proj(sx, sy, s):
    return (VP[0] + (sx - VP[0]) * s, VP[1] + (sy - VP[1]) * s)


def hall_scene(t, rnd):
    img = Image.new('RGBA', (W * S, H * S), shade(t['wall'], 0.3))
    d = ImageDraw.Draw(img)
    ink = t['ink']
    wall = t['wall']
    fl0, fl1 = t['floor']
    bl, br = proj(0, 0, S_BACK), proj(W, 0, S_BACK)
    bbl, bbr = proj(0, H, S_BACK), proj(W, H, S_BACK)
    back = [(bl[0], bl[1]), (br[0], br[1]), (bbr[0], bbr[1]), (bbl[0], bbl[1])]
    poly(d, back, shade(wall, 0.55), ink, 4)
    bw = vgrad(int((br[0] - bl[0]) * S), int((bbl[1] - bl[1]) * S), [(0, shade(wall, 0.32)), (1, shade(wall, 0.78))])
    img.alpha_composite(bw, (int(bl[0] * S), int(bl[1] * S)))
    d = ImageDraw.Draw(img)
    for r in range(1, 9):
        y = bl[1] + (bbl[1] - bl[1]) * r / 9
        d.line([(sc(bl[0]), sc(y)), (sc(br[0]), sc(y))], fill=shade(wall, 0.42), width=S)
    ceil_pts = [(0, 0), (W, 0), (br[0], br[1]), (bl[0], bl[1])]
    poly(d, ceil_pts, shade(wall, 0.22), ink, 4)
    left_wall = [(0, 0), (bl[0], bl[1]), (bbl[0], bbl[1]), (0, H)]
    right_wall = [(W, 0), (br[0], br[1]), (bbr[0], bbr[1]), (W, H)]
    poly(d, left_wall, shade(wall, 0.62), ink, 4)
    poly(d, right_wall, shade(wall, 0.5), ink, 4)
    floor_pts = [(0, H), (bbl[0], bbl[1]), (bbr[0], bbr[1]), (W, H)]
    poly(d, floor_pts, fl0, ink, 4)
    n_rows, n_cols = 14, 10
    def zrow(k):
        return 1 / (1 + (1 / S_BACK - 1) * (k / n_rows))
    for k in range(n_rows):
        s0, s1 = zrow(k), zrow(k + 1)
        for j in range(n_cols):
            u0, u1 = -1 + 2 * j / n_cols, -1 + 2 * (j + 1) / n_cols
            q = [proj(W / 2 + u0 * W / 2, H, s0), proj(W / 2 + u1 * W / 2, H, s0), proj(W / 2 + u1 * W / 2, H, s1), proj(W / 2 + u0 * W / 2, H, s1)]
            col = shade(fl1, 1.55) if (j + k) % 2 == 0 else shade(fl0, 1.25)
            poly(d, q, col, None)
    for k in range(n_rows + 1):
        s0 = zrow(k)
        a, b2 = proj(0, H, s0), proj(W, H, s0)
        d.line([(sc(a[0]), sc(a[1])), (sc(b2[0]), sc(b2[1]))], fill=shade(ink, 1.0), width=S)
    wall_glow = glow(img.size, sc(600), sc(380), sc(300), sc(210), t['glow'], 0.9)
    img.alpha_composite(wall_glow)
    d = ImageDraw.Draw(img)
    pw = (br[0] - bl[0])
    cx = 600
    p_top = bl[1] + (bbl[1] - bl[1]) * 0.12
    p_bot = bbl[1]
    p_half = pw * 0.2
    arch = [(cx - p_half, p_bot), (cx - p_half, p_top + 70), (cx - p_half * 0.7, p_top + 22), (cx, p_top), (cx + p_half * 0.7, p_top + 22), (cx + p_half, p_top + 70), (cx + p_half, p_bot)]
    poly(d, arch, shade(wall, 0.18), ink, 5)
    pin = [(cx - p_half + 12, p_bot), (cx - p_half + 12, p_top + 76), (cx - p_half * 0.66, p_top + 32), (cx, p_top + 14), (cx + p_half * 0.66, p_top + 32), (cx + p_half - 12, p_top + 76), (cx + p_half - 12, p_bot)]
    portal = Image.new('RGBA', img.size, (0, 0, 0, 0))
    dp = ImageDraw.Draw(portal)
    poly(dp, pin, (t['portal'][0], t['portal'][1], t['portal'][2], 255))
    img.alpha_composite(portal)
    pg = glow(img.size, sc(cx), sc(p_bot - 70), sc(p_half * 1.1), sc(150), t['accent'], 1.0)
    pmask = portal.split()[3]
    pg.putalpha(ImageChops.multiply(pg.split()[3], pmask))
    img.alpha_composite(pg)
    img.alpha_composite(glow(img.size, sc(cx), sc(p_bot - 20), sc(260), sc(70), t['accent'], 0.55))
    d = ImageDraw.Draw(img)
    for i in range(5):
        y = p_bot + 2 + i * 5
        hw = p_half + 14 + i * 14
        rect(d, cx - hw, y, cx + hw, y + 6, shade(fl1, 1.9 - i * 0.12), ink, 2)
    z_list = [1.22, 1.62, 2.1, 2.55]
    for zi, z in enumerate(z_list):
        s_ = 1 / z
        for sgn in (-1, 1):
            xw = 600 + sgn * 600 * s_
            yt = VP[1] - VP[1] * s_
            yb = VP[1] + (H - VP[1]) * s_
            wid = 84 * s_ + 10
            body = shade(wall, 0.62 + 0.55 * s_) if sgn < 0 else shade(wall, 0.5 + 0.5 * s_)
            x0 = xw if sgn < 0 else xw - wid
            rect(d, x0, yt, x0 + wid, yb, body, ink, 4)
            lit = x0 if sgn < 0 else x0 + wid * 0.72
            rect(d, lit, yt, lit + wid * 0.28, yb, shade(body, 1.25), None)
            rect(d, x0 - 8 * s_, yt, x0 + wid + 8 * s_, yt + 36 * s_ + 6, shade(body, 1.08), ink, 3)
            rect(d, x0 - 8 * s_, yb - 28 * s_ - 4, x0 + wid + 8 * s_, yb, shade(body, 1.08), ink, 3)
            ty = yt + (yb - yt) * 0.42
            tx = x0 + (wid if sgn < 0 else 0)
            img.alpha_composite(glow(img.size, sc(tx), sc(ty), sc(120 * s_ + 30), sc(120 * s_ + 30), t['accent'], 0.6))
            d = ImageDraw.Draw(img)
            fl = [(tx - 7 * s_ * sgn * -1, ty + 10 * s_), (tx - 4 * s_, ty - 6 * s_), (tx, ty - 26 * s_), (tx + 4 * s_, ty - 6 * s_), (tx + 7 * s_, ty + 10 * s_)]
            poly(d, fl, shade(t['accent'], 1.1), None)
    beams = [1.0, 1.22, 1.62, 2.1, 2.55]
    for z in beams:
        s_ = 1 / z
        yt = VP[1] - VP[1] * s_
        rect(d, 0, yt - 4, W, yt + 44 * s_ + 8, shade(wall, 0.34 + 0.22 * s_), ink, 4)
        rect(d, 0, yt + 30 * s_ + 2, W, yt + 44 * s_ + 8, shade(wall, 0.2), None)
    img.alpha_composite(glow(img.size, sc(600), sc(HORIZON + 160), sc(560), sc(230), t['glow'], 0.35))
    if t.get('floor_water'):
        wl = vgrad(W * S, (H - 520) * S, [(0, (t['accent'][0], t['accent'][1], t['accent'][2], 0)), (0.2, (t['accent'][0], t['accent'][1], t['accent'][2], 60)), (1, (t['accent'][0], t['accent'][1], t['accent'][2], 25))])
        img.alpha_composite(wl, (0, 520 * S))
    features(img, t, rnd)
    arena_ring(img, t['accent'], cy=735, rx=400, ry=100)
    img.alpha_composite(fog_layer(img.size, sc(470), sc(160), t['fog'], 105))
    rays(img, rnd, t['ray'], 4, 26)
    motes(img, rnd, t['mote'], 54)
    return img


def cavern_scene(t, rnd):
    img = vgrad(W * S, H * S, [(0, t['sky'][0]), (0.5, t['sky'][1]), (0.521, t['floor'][0]), (1, t['floor'][1])])
    img.alpha_composite(glow(img.size, sc(600), sc(420), sc(560), sc(300), t['glow'], 0.9))
    d = ImageDraw.Draw(img)
    ink = t['ink']
    wall = t['wall']
    for layer_i, (k, n, hmax) in enumerate([(0.45, 14, 190), (0.65, 11, 250), (0.9, 8, 330)]):
        col = shade(wall, k)
        xs = sorted(rnd.uniform(-40, W + 40) for _ in range(n))
        for x in xs:
            w0 = rnd.uniform(40, 100) * (0.8 + layer_i * 0.35)
            h0 = rnd.uniform(hmax * 0.45, hmax)
            poly(d, [(x - w0, -10), (x + w0, -10), (x + rnd.uniform(-14, 14), h0)], col, ink, 3)
            poly(d, [(x - w0, -10), (x - w0 * 0.2, -10), (x + rnd.uniform(-8, 8), h0 * 0.96)], shade(col, 1.22), None)
    ridge = []
    for i in range(0, 13):
        ridge.append((i * 100, HORIZON - rnd.uniform(40, 150) * (1 if 2 < i < 10 else 1.9)))
    poly(d, [(0, HORIZON + 4)] + ridge + [(W, HORIZON + 4)], shade(wall, 0.5), ink, 3)
    for sgn in (-1, 1):
        for i, (off, hh, ww) in enumerate([(430, 220, 90), (520, 320, 140), (610, 420, 190)]):
            cx = 600 + sgn * off
            base = HORIZON + 30 + i * 70
            poly(d, [(cx - ww / 2, base), (cx - ww * 0.2, base - hh), (cx + ww * 0.05, base - hh - 20), (cx + ww * 0.28, base - hh * 0.7), (cx + ww / 2, base)], shade(wall, 0.45 + i * 0.22), ink, 4)
        cluster = [(550, 250), (620, 330), (690, 290)]
        for off, hh in cluster:
            cx = 600 + sgn * off
            base = HORIZON + 40
            for kk in range(3):
                bx = cx + (kk - 1) * 18
                hgt = hh * (0.55 + 0.25 * ((kk * 7) % 3))
                poly(d, [(bx - 14, base), (bx - 6, base - hgt), (bx + 6, base - hgt - 20), (bx + 14, base)], t['crystal'], ink, 3)
                poly(d, [(bx - 14, base), (bx - 6, base - hgt), (bx, base - hgt * 0.5)], shade(t['crystal'], 1.35), None)
        img.alpha_composite(glow(img.size, sc(600 + sgn * 620), sc(HORIZON - 40), sc(220), sc(260), t['accent'], 0.8))
    ground = vgrad(W * S, (H - HORIZON) * S, [(0, shade(t['floor'][0], 1.8)), (0.4, shade(t['floor'][0], 1.3)), (1, shade(t['floor'][1], 1.5))])
    img.alpha_composite(ground, (0, HORIZON * S))
    d = ImageDraw.Draw(img)
    for _ in range(26):
        x = rnd.uniform(0, W)
        y = rnd.uniform(HORIZON + 40, H - 30)
        rw = rnd.uniform(26, 80) * (0.4 + (y - HORIZON) / (H - HORIZON))
        poly(d, [(x - rw, y), (x - rw * 0.4, y - rw * 0.35), (x + rw * 0.5, y - rw * 0.28), (x + rw, y), (x + rw * 0.3, y + rw * 0.2), (x - rw * 0.5, y + rw * 0.18)], shade(t['floor'][1], rnd.uniform(0.75, 1.15)), shade(t['floor'][0], 0.45), 2)
    arena_ring(img, t['accent'])
    img.alpha_composite(fog_layer(img.size, sc(HORIZON - 70), sc(200), t['fog'], 120))
    rays(img, rnd, t['ray'], 4, 30)
    motes(img, rnd, t['mote'], 70)
    return img


def ruins_scene(t, rnd):
    img = vgrad(W * S, H * S, [(0, t['sky'][0]), (0.3, t['sky'][1]), (0.52, t['sky'][2]), (0.521, t['floor'][0]), (1, t['floor'][1])])
    d = ImageDraw.Draw(img)
    ink = t['ink']
    mx, my = t['moon']
    img.alpha_composite(glow(img.size, sc(mx), sc(my), sc(380), sc(380), t['glow'], 0.9))
    d = ImageDraw.Draw(img)
    d.ellipse([sc(mx - 80), sc(my - 80), sc(mx + 80), sc(my + 80)], fill=t['moon_color'])
    d.ellipse([sc(mx - 80 + 24), sc(my - 80 - 10), sc(mx + 80 + 24), sc(my + 80 - 10)], fill=t['sky'][1]) if t.get('eclipse') else None
    d.ellipse([sc(mx - 80), sc(my - 80), sc(mx + 80), sc(my + 80)], outline=ink, width=S * 3) if not t.get('eclipse') else None
    for _ in range(60):
        x = rnd.uniform(0, W)
        y = rnd.uniform(0, 300)
        r = rnd.choice([1, 1, 2])
        d.ellipse([sc(x - r), sc(y - r), sc(x + r), sc(y + r)], fill=(255, 255, 255, rnd.randint(90, 220)))
    for layer_i, (k, amp, base) in enumerate([(0.55, 120, HORIZON - 40), (0.4, 90, HORIZON - 5)]):
        pts = [(0, HORIZON + 4)]
        x = -20
        while x < W + 60:
            pts.append((x, base - rnd.uniform(0.2, 1.0) * amp * (1 + 0.3 * math.sin(x / 140.0 + layer_i))))
            x += rnd.uniform(60, 120)
        pts.append((W, HORIZON + 4))
        poly(d, pts, shade(t['rock'], k), ink, 3)
    mid = t['mid']
    for sgn in (-1, 1):
        for i, (off, hh, ww) in enumerate([(540, 300, 70), (430, 230, 56), (330, 160, 44)]):
            cx = 600 + sgn * off
            base = HORIZON + 12 + i * 6
            body = shade(t['rock'], 0.95 + i * 0.1)
            column(d, cx, base, ww, hh, body, ink, capital=(i != 1))
            if i == 0:
                broken = [(cx - ww / 2 - 6, base - hh - 10), (cx - 8, base - hh - 40), (cx + 8, base - hh - 14), (cx + ww / 2 + 6, base - hh - 26), (cx + ww / 2 + 6, base - hh + 6), (cx - ww / 2 - 6, base - hh + 6)]
                poly(d, broken, body, ink, 3)
    arch_c = shade(t['rock'], 0.8)
    poly(d, [(190, HORIZON + 8), (190, 330), (250, 270), (330, 250), (400, 270), (440, 330), (440, HORIZON + 8), (400, HORIZON + 8), (400, 350), (365, 308), (330, 295), (290, 308), (250, 350), (250, HORIZON + 8)], arch_c, ink, 4)
    for ti in range(t.get('trees', 4)):
        x = rnd.choice([120, 180, 260, 940, 1010, 1080, 70, 1130, 330, 860])
        base = HORIZON + rnd.uniform(6, 60)
        h0 = rnd.uniform(170, 320)
        poly(d, [(x - 9, base), (x - 4, base - h0), (x + 4, base - h0), (x + 9, base)], shade(t['tree'], 0.8), ink, 3)
        for b in range(5):
            by = base - h0 * (0.35 + b * 0.14)
            dirx = rnd.choice([-1, 1])
            L = rnd.uniform(40, 100)
            d.line([(sc(x), sc(by)), (sc(x + dirx * L), sc(by - L * 0.55))], fill=ink, width=S * 7)
            d.line([(sc(x), sc(by)), (sc(x + dirx * L), sc(by - L * 0.55))], fill=shade(t['tree'], 0.8), width=S * 4)
    ground = vgrad(W * S, (H - HORIZON) * S, [(0, shade(t['floor'][0], 1.9)), (0.35, shade(t['floor'][0], 1.35)), (1, shade(t['floor'][1], 0.9))])
    img.alpha_composite(ground, (0, HORIZON * S))
    d = ImageDraw.Draw(img)
    for _ in range(46):
        y = rnd.uniform(HORIZON + 14, H - 10)
        k = (y - HORIZON) / (H - HORIZON)
        x = rnd.uniform(-40, W + 40)
        rw = (30 + 150 * k) * rnd.uniform(0.6, 1.4)
        rh = rw * 0.16
        tone = rnd.choice([0.8, 1.2])
        d.ellipse([sc(x - rw), sc(y - rh), sc(x + rw), sc(y + rh)], fill=shade(t['floor'][0], 1.35 * tone))
    for _ in range(34):
        y = rnd.uniform(HORIZON + 24, H - 20)
        k = (y - HORIZON) / (H - HORIZON)
        x = rnd.uniform(0, W)
        if abs(x - 600) < 300 and 640 < y < 800:
            continue
        rw = (14 + 70 * k) * rnd.uniform(0.7, 1.3)
        rh = rw * 0.55
        c0 = shade(t['rock'], rnd.uniform(0.9, 1.5))
        poly(d, [(x - rw, y), (x - rw * 0.5, y - rh), (x + rw * 0.3, y - rh * 1.1), (x + rw, y - rh * 0.2), (x + rw * 0.9, y), ], c0, t['ink'], 2)
        poly(d, [(x - rw, y), (x - rw * 0.5, y - rh), (x - rw * 0.1, y - rh * 0.9), (x - rw * 0.2, y)], shade(c0, 1.3), None)
    for _ in range(t.get('cracks', 7)):
        x = rnd.uniform(60, W - 60)
        y = rnd.uniform(HORIZON + 60, H - 40)
        kk = (y - HORIZON) / (H - HORIZON)
        pts = [(x, y)]
        for k in range(5):
            x += rnd.uniform(-30, 30) * (0.4 + kk)
            y += rnd.uniform(3, 12) * (0.4 + kk)
            pts.append((x, y))
        d.line([(sc(a), sc(b)) for a, b in pts], fill=(t['accent'][0], t['accent'][1], t['accent'][2], 70), width=int(S * (2 + 5 * kk)))
        d.line([(sc(a), sc(b)) for a, b in pts], fill=(t['accent'][0], t['accent'][1], t['accent'][2], 240), width=max(2, int(S * (1 + 2 * kk))))
    arena_ring(img, t['accent'], glow_a=90)
    img.alpha_composite(fog_layer(img.size, sc(HORIZON - 110), sc(230), t['fog'], 150))
    motes(img, rnd, t['mote'], 80, 0.1, 0.95)
    return img



def features(img, t, rnd, d_unused=None):
    f = t.get('feature')
    ink = t['ink']
    d = ImageDraw.Draw(img)
    if f == 'lava':
        for u in (-0.93, 0.93):
            pts_l = [proj(W / 2 + (u - 0.07) * W / 2, H, 1.0), proj(W / 2 + (u + 0.07) * W / 2, H, 1.0), proj(W / 2 + (u + 0.07) * W / 2, H, S_BACK), proj(W / 2 + (u - 0.07) * W / 2, H, S_BACK)]
            lay = Image.new('RGBA', img.size, (0, 0, 0, 0))
            dl = ImageDraw.Draw(lay)
            poly(dl, pts_l, hexc('#ff8a2a'), None)
            bl = lay.filter(ImageFilter.GaussianBlur(sc(10)))
            img.alpha_composite(bl)
            img.alpha_composite(lay)
            d = ImageDraw.Draw(img)
            core = [proj(W / 2 + (u - 0.03) * W / 2, H, 1.0), proj(W / 2 + (u + 0.03) * W / 2, H, 1.0), proj(W / 2 + (u + 0.03) * W / 2, H, S_BACK), proj(W / 2 + (u - 0.03) * W / 2, H, S_BACK)]
            poly(d, core, hexc('#ffe08a'), None)
    elif f == 'ice':
        for sgn in (-1, 1):
            for i in range(5):
                bx = 600 + sgn * (150 + i * 95 + rnd.uniform(-20, 20))
                by = 560 + i * 62
                for k in range(3):
                    cx = bx + (k - 1) * 22
                    hh = (60 + i * 22) * rnd.uniform(0.7, 1.2)
                    poly(d, [(cx - 12 - i * 2, by), (cx - 4, by - hh), (cx + 6, by - hh - 14), (cx + 12 + i * 2, by)], hexc('#b8e6ff'), ink, 3)
                    poly(d, [(cx - 12 - i * 2, by), (cx - 4, by - hh), (cx, by - hh * 0.4)], hexc('#eaf8ff'), None)
        for i in range(14):
            x = 40 + i * 85 + rnd.uniform(-20, 20)
            hh = rnd.uniform(40, 120)
            poly(d, [(x - 14, 128), (x + 14, 128), (x, 128 + hh)], hexc('#cfeeff'), ink, 3)
    elif f == 'rift':
        lay = Image.new('RGBA', img.size, (0, 0, 0, 0))
        dl = ImageDraw.Draw(lay)
        for k in range(7):
            r = 40 + k * 22
            dl.ellipse([sc(600 - r), sc(250 - r), sc(600 + r), sc(250 + r)], outline=hexc('#ff7ee0', 230 - k * 28), width=S * (6 - k // 2))
        dl.ellipse([sc(600 - 26), sc(250 - 26), sc(600 + 26), sc(250 + 26)], fill=hexc('#12040f'))
        bl = lay.filter(ImageFilter.GaussianBlur(sc(8)))
        img.alpha_composite(bl)
        img.alpha_composite(lay)
        img.alpha_composite(glow(img.size, sc(600), sc(250), sc(300), sc(250), hexc('#d02fb0'), 0.55))
    elif f == 'water':
        for k in range(18):
            y = 580 + k * 18 + rnd.uniform(-4, 4)
            kk = (y - 540) / 360.0
            w0 = 60 + 220 * kk * rnd.uniform(0.6, 1.2)
            x = rnd.uniform(100, 1100)
            d.line([(sc(x - w0), sc(y)), (sc(x + w0), sc(y))], fill=hexc('#c9fff6', 90), width=S * 2)
    elif f == 'ribs':
        for i, x in enumerate((220, 400, 600, 800, 980)):
            ytop = 100
            ybot = 250 + (i % 2) * 40
            d.line([(sc(x), sc(ytop)), (sc(x), sc(ybot))], fill=ink, width=S * 7)
            d.line([(sc(x), sc(ytop)), (sc(x), sc(ybot))], fill=hexc('#7a6a52'), width=S * 3)
            d.ellipse([sc(x - 46), sc(ybot - 9), sc(x + 46), sc(ybot + 9)], fill=hexc('#8a7556'), outline=ink, width=S * 3)
            img.alpha_composite(glow(img.size, sc(x), sc(ybot - 14), sc(120), sc(110), t['accent'], 0.75))
            d = ImageDraw.Draw(img)
            for k in range(-2, 3):
                cx = x + k * 18
                d.rectangle([sc(cx - 3), sc(ybot - 26), sc(cx + 3), sc(ybot - 8)], fill=hexc('#f3e9d0'), outline=ink)
                poly(d, [(cx - 5, ybot - 26), (cx, ybot - 44), (cx + 5, ybot - 26)], hexc('#ffd05a'), None)
    elif f == 'banners':
        for sgn in (-1, 1):
            for i, x in enumerate((250, 380, 470)):
                xx = 600 + sgn * (600 - x) * 0.0 + sgn * (x - 100)
                top = 120 + i * 10
                poly(d, [(xx - 30, top), (xx + 30, top), (xx + 30, top + 200 - i * 30), (xx, top + 170 - i * 30), (xx - 30, top + 200 - i * 30)], hexc('#5a2a8a'), ink, 3)
                poly(d, [(xx - 8, top + 40), (xx + 8, top + 40), (xx + 8, top + 90), (xx - 8, top + 90)], hexc('#d8b8ff'), None)


def finish(img, vig=0.38, tone=None):
    img = img.resize((W, H), Image.LANCZOS).convert('RGB')
    arr = np.asarray(img).astype(np.float32) / 255.0
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    d = np.sqrt(((xx - W / 2) / (W * 0.62)) ** 2 + ((yy - H * 0.52) / (H * 0.66)) ** 2)
    v = 1 - np.clip(d - 0.45, 0, 1) * vig * 1.4
    arr *= v[:, :, None]
    lum = arr.mean(axis=2, keepdims=True)
    arr = lum + (arr - lum) * 1.12
    arr = np.clip((arr - 0.5) * 1.1 + 0.5, 0, 1)
    levels = 16
    q = np.round(arr * (levels - 1)) / (levels - 1)
    arr = arr * 0.6 + q * 0.4
    return Image.fromarray((np.clip(arr, 0, 1) * 255).astype(np.uint8), 'RGB')


C = hexc
HALLS = {
    'obsidian_throne': dict(feature='banners', kind='hall', sky=[C('#120a1e'), C('#2a1840')], floor=[C('#1a1128'), C('#0b0712')], wall=C('#3a2a5a'), glow=C('#8a4cff'), accent=C('#b98bff'), portal=C('#1c0d33'), ink=C('#07040d'), fog=C('#6b3fb5'), ray=C('#b98bff'), mote=C('#d8c2ff'), seed=1),
    'drowned_crypt': dict(feature='water', kind='hall', sky=[C('#071a1c'), C('#12363a')], floor=[C('#0d2528'), C('#061214')], wall=C('#2c5a58'), glow=C('#2fd0b8'), accent=C('#4ff0d2'), portal=C('#04201f'), ink=C('#031010'), fog=C('#2a8f86'), ray=C('#7ff7e3'), mote=C('#b5fff1'), seed=2, floor_water=True),
    'ember_forge': dict(feature='lava', kind='hall', sky=[C('#1d0a06'), C('#4a1a0c')], floor=[C('#2a120a'), C('#0f0503')], wall=C('#6a3220'), glow=C('#ff7a2a'), accent=C('#ffa545'), portal=C('#3a0f05'), ink=C('#0d0402'), fog=C('#a8441c'), ray=C('#ffb86b'), mote=C('#ffd08a'), seed=3),
    'frost_reliquary': dict(feature='ice', kind='hall', sky=[C('#0a1424'), C('#1d3552')], floor=[C('#122238'), C('#080f1a')], wall=C('#4a6b92'), glow=C('#6fb7ff'), accent=C('#9fd8ff'), portal=C('#0a1c30'), ink=C('#050b14'), fog=C('#4f86b8'), ray=C('#bfe5ff'), mote=C('#e4f4ff'), seed=4),
    'void_sanctum': dict(feature='rift', kind='hall', sky=[C('#0a0612'), C('#1f0f33')], floor=[C('#140a22'), C('#05030a')], wall=C('#4b2a6e'), glow=C('#d02fb0'), accent=C('#ff6ad8'), portal=C('#2a0a26'), ink=C('#05020a'), fog=C('#8a2a8a'), ray=C('#ff8de6'), mote=C('#ffc2f2'), seed=5),
    'bone_cathedral': dict(feature='ribs', kind='hall', sky=[C('#1a1410'), C('#3a2d22')], floor=[C('#251d16'), C('#0d0a07')], wall=C('#7a6a52'), glow=C('#e6b86a'), accent=C('#ffd98a'), portal=C('#1c140c'), ink=C('#0a0705'), fog=C('#a58a5e'), ray=C('#ffe2a8'), mote=C('#fff0c6'), seed=6),
    'gargoyle_hall': dict(kind='cavern', sky=[C('#0c1210'), C('#1c2c26')], floor=[C('#15201c'), C('#070b09')], wall=C('#3b5a4c'), glow=C('#5fd89a'), accent=C('#7bffb8'), crystal=C('#46d58f'), ink=C('#040806'), fog=C('#3a8a64'), ray=C('#9bffd0'), mote=C('#c9ffe5'), seed=7),
    'crystal_vault': dict(kind='cavern', sky=[C('#0a0f24'), C('#1c2a5c')], floor=[C('#121a3a'), C('#060a18')], wall=C('#3a4c92'), glow=C('#5a8cff'), accent=C('#8fb4ff'), crystal=C('#6fa0ff'), ink=C('#04061a'), fog=C('#3f5fc0'), ray=C('#a9c6ff'), mote=C('#d4e2ff'), seed=8),
}
REGULAR = {
    'ashen_plains': dict(kind='ruins', sky=[C('#2a1a2e'), C('#5a2f40'), C('#c0654a')], floor=[C('#3a2430'), C('#120a10')], rock=C('#2d1d29'), mid=C('#4a3040'), tree=C('#241520'), glow=C('#ff9a5a'), moon=(840, 190), moon_color=C('#f4d3a8'), accent=C('#ff8a4a'), ink=C('#0b0508'), fog=C('#c0654a'), mote=C('#ffcf9c'), seed=11),
    'violet_ruins': dict(kind='ruins', sky=[C('#150f2e'), C('#3a2a6e'), C('#8a62c8')], floor=[C('#251a46'), C('#0c0818')], rock=C('#241a44'), mid=C('#3a2a6a'), tree=C('#1a1232'), glow=C('#b48cff'), moon=(330, 200), moon_color=C('#eadcff'), accent=C('#c8a6ff'), ink=C('#07040f'), fog=C('#8a62c8'), mote=C('#e6d6ff'), seed=12),
    'drowned_marsh': dict(kind='ruins', sky=[C('#0b1c1e'), C('#1f4a4c'), C('#5ab5a8')], floor=[C('#143638'), C('#061314')], rock=C('#143a3a'), mid=C('#24585a'), tree=C('#0d2a2a'), glow=C('#7ff0d8'), moon=(900, 170), moon_color=C('#d6fff4'), accent=C('#5ff5d6'), ink=C('#030f0f'), fog=C('#5ab5a8'), mote=C('#c9fff0'), seed=13),
    'crimson_basin': dict(kind='ruins', sky=[C('#240a0c'), C('#6a1c20'), C('#d8603a')], floor=[C('#3a1214'), C('#120506')], rock=C('#2e0f12'), mid=C('#551a1e'), tree=C('#1c090b'), glow=C('#ff6a3a'), moon=(600, 210), moon_color=C('#ffb27a'), eclipse=True, accent=C('#ff5a3a'), ink=C('#0b0304'), fog=C('#d8603a'), mote=C('#ffb890'), seed=14, trees=6),
    'frozen_causeway': dict(kind='ruins', sky=[C('#0c1630'), C('#2a4a7e'), C('#9ccbf0')], floor=[C('#1e3558'), C('#0a1426')], rock=C('#1a2c4e'), mid=C('#35558a'), tree=C('#142340'), glow=C('#bfe5ff'), moon=(250, 180), moon_color=C('#f1fbff'), accent=C('#9fe0ff'), ink=C('#050a16'), fog=C('#9ccbf0'), mote=C('#ffffff'), seed=15),
    'bone_fields': dict(kind='ruins', sky=[C('#1c1812'), C('#4a3e2c'), C('#c9a56a')], floor=[C('#3a3022'), C('#120e09')], rock=C('#2e271b'), mid=C('#5a4a34'), tree=C('#1e1810'), glow=C('#ffd48a'), moon=(960, 200), moon_color=C('#fff0c8'), accent=C('#ffc866'), ink=C('#0a0805'), fog=C('#c9a56a'), mote=C('#ffe6b0'), seed=16),
}


def build(name, t, out_dir):
    rnd = random.Random(t['seed'])
    fn = {'hall': hall_scene, 'cavern': cavern_scene, 'ruins': ruins_scene}[t['kind']]
    img = finish(fn(t, rnd))
    os.makedirs(out_dir, exist_ok=True)
    img.save(os.path.join(out_dir, name + '.png'), optimize=True)


if __name__ == '__main__':
    only = sys.argv[1:] 
    out_boss = OUT_BOSS if not os.environ.get('HALLS_OUT') else os.environ['HALLS_OUT']
    out_reg = os.path.join(out_boss, 'regular') if os.environ.get('HALLS_OUT') else OUT_REG
    for n, t in HALLS.items():
        if not only or n in only:
            build(n, t, out_boss)
    for n, t in REGULAR.items():
        if not only or n in only:
            build(n, t, out_reg)
