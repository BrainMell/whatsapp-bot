#!/usr/bin/env python3
"""Original pixel-art 'realm under maintenance' card (no third-party art). Output: core/rpgasset/ui/rpg_maintenance.png"""
import random, math
from PIL import Image, ImageDraw, ImageFont
W, H, SC = 256, 144, 4
rnd = random.Random(7)
img = Image.new('RGB', (W, H)); px = img.load(); d = ImageDraw.Draw(img)
BAYER = [[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]]
def mix(a, b, t): return tuple(int(a[i] + (b[i]-a[i])*t) for i in range(3))
# dithered night sky
top, bot = (10, 12, 38), (58, 40, 92)
for y in range(H):
    for x in range(W):
        t = min(1, y / (H*0.72)); lvl = t*5; base = int(lvl); frac = lvl-base
        use = base + (1 if frac*16 > BAYER[y%4][x%4] else 0)
        px[x, y] = mix(top, bot, min(1, use/5))
for _ in range(70):
    x, y = rnd.randrange(W), rnd.randrange(int(H*0.5)); px[x, y] = (230, 230, 255) if rnd.random() < .7 else (255, 220, 160)
d.ellipse((196, 14, 222, 40), fill=(238, 232, 200)); d.ellipse((204, 12, 228, 38), fill=(30, 26, 64))   # crescent
# far hills + castle silhouette
for x in range(W):
    h = int(88 + 8*math.sin(x/17.0) + 5*math.sin(x/7.0+1)); d.line((x, h, x, H), fill=(26, 22, 56))
cx = 40
d.rectangle((cx, 64, cx+34, 100), fill=(20, 16, 44)); d.rectangle((cx-6, 52, cx+4, 100), fill=(20, 16, 44)); d.rectangle((cx+30, 48, cx+42, 100), fill=(20, 16, 44))
for tx in (cx-6, cx+30):
    for k in range(0, 12, 4): d.rectangle((tx+k, 47 if tx < cx else 43, tx+k+2, 50), fill=(20, 16, 44))
for (wx, wy) in ((cx+8, 72), (cx+20, 78), (cx-2, 62), (cx+35, 56)): d.rectangle((wx, wy, wx+2, wy+3), fill=(255, 200, 90))
# ground
for y in range(100, H):
    for x in range(W):
        t = (y-100)/(H-100); lvl = t*4; b = int(lvl); u = b + (1 if (lvl-b)*16 > BAYER[y%4][x%4] else 0)
        px[x, y] = mix((44, 34, 62), (22, 18, 34), min(1, u/4))
# forge glow (dithered radial) around the anvil
ax, ay = 150, 112
for y in range(60, H):
    for x in range(90, 220):
        dist = math.hypot((x-ax)*0.8, (y-ay)); g = max(0, 1 - dist/46)
        if g*16 > BAYER[y%4][x%4]*0.9 + 2:
            r, gg, b = px[x, y]; px[x, y] = (min(255, r+int(120*g)), min(255, gg+int(60*g)), b)
# anvil
d.polygon([(132, 104), (172, 104), (166, 110), (156, 112), (156, 120), (166, 124), (166, 128), (138, 128), (138, 124), (148, 120), (148, 112), (138, 110)], fill=(70, 74, 96))
d.rectangle((132, 102, 176, 105), fill=(104, 110, 138)); d.polygon([(176, 102), (188, 104), (176, 106)], fill=(104, 110, 138))
d.line((134, 103, 174, 103), fill=(160, 168, 196))
# glowing ingot + hammer
d.rectangle((146, 98, 160, 102), fill=(255, 150, 40)); d.rectangle((148, 98, 158, 100), fill=(255, 220, 120))
d.line((176, 70, 160, 94), fill=(120, 78, 40), width=2); d.rectangle((168, 62, 184, 72), fill=(96, 100, 124)); d.rectangle((168, 62, 184, 64), fill=(150, 156, 182))
# sparks
for _ in range(26):
    sx, sy = ax + rnd.randint(-26, 30), ay - rnd.randint(8, 54); px[max(0, min(W-1, sx)), max(0, min(H-1, sy))] = rnd.choice([(255, 210, 90), (255, 140, 40), (255, 240, 180)])
# gears
def gear(cx, cy, r, col):
    d.ellipse((cx-r, cy-r, cx+r, cy+r), fill=col); d.ellipse((cx-r//2, cy-r//2, cx+r//2, cy+r//2), fill=(26, 22, 48))
    for k in range(8):
        a = k*math.pi/4; d.rectangle((cx+int(math.cos(a)*r)-1, cy+int(math.sin(a)*r)-1, cx+int(math.cos(a)*r)+1, cy+int(math.sin(a)*r)+1), fill=col)
gear(206, 98, 10, (150, 132, 90)); gear(222, 112, 7, (120, 104, 70))
# sign board hanging on two posts
for sx in (62, 194): d.rectangle((sx, 20, sx+3, 80), fill=(92, 58, 32))
d.rectangle((52, 18, 204, 62), fill=(118, 76, 42)); d.rectangle((54, 20, 202, 60), fill=(150, 100, 56))
for k in range(0, 150, 6): d.line((54+k, 20, 54+k, 60), fill=(138, 90, 50))
for (nx, ny) in ((57, 23), (198, 23), (57, 56), (198, 56)): d.rectangle((nx, ny, nx+1, ny+1), fill=(60, 40, 24))
d.rectangle((52, 18, 204, 62), outline=(70, 44, 24))
img = img.resize((W*SC, H*SC), Image.NEAREST); d = ImageDraw.Draw(img)
def font(sz, bold=True):
    for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
        try: return ImageFont.truetype(p, sz)
        except Exception: pass
    return ImageFont.load_default()
def shadow_text(xy, text, f, fill, sh=(40, 22, 10), anchor='mm'):
    x, y = xy; d.text((x+3, y+3), text, font=f, fill=sh, anchor=anchor); d.text((x, y), text, font=f, fill=fill, anchor=anchor)
shadow_text((W*SC//2, 92), 'REALM UNDER', font(40), (255, 236, 190))
shadow_text((W*SC//2, 150), 'MAINTENANCE', font(46), (255, 214, 120))
d.rectangle((0, H*SC-44, W*SC, H*SC), fill=(14, 12, 30)); d.line((0, H*SC-44, W*SC, H*SC-44), fill=(200, 160, 70), width=3)
shadow_text((W*SC//2, H*SC-22), 'Blacksmiths at work  -  Game Testers & Mods only', font(19), (230, 214, 170), sh=(0, 0, 0))
img.save('core/rpgasset/ui/rpg_maintenance.png', optimize=True)
print('saved', img.size)
