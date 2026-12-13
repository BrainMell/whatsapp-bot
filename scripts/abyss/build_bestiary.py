import os
from PIL import Image

SRC = os.path.join('core', 'rpgasset', 'packs', 'monsters', 'mythic-monsters', 'Free Mythic Monsters', 'Transparent', '1x Size')
OUT = os.path.join('core', 'rpgasset', 'enemies', 'abyss')
SCALE = 8

MAP = {
    'mutated_hound': '026_2',
    'shadow_stalker': '004_3',
    'venom_spider': '001_2',
    'void_corrupted': '002_3',
    'blood_reaver': '011_1',
    'gloom_brute': '023_1',
    'dusk_crawler': '012_3',
    'night_wraith': '006_1',
    'void_harbinger': '025_3',
    'mutated_overseer': '013_2',
    'infected_colossus': '018_2',
    'corrupted_guardian': '020_2',
    'elder_chaos': '010_1',
    'primordial_chaos': '021_2',
    'elemental_archon': '025_2',
    'crimson_devourer': '014_1',
    'hollow_seraph': '030_3',
    'abyss_weaver': '007_2',
    'void_titan': '031_2',
}

os.makedirs(OUT, exist_ok=True)
for name, key in MAP.items():
    im = Image.open(os.path.join(SRC, key + '.png')).convert('RGBA')
    box = im.getbbox()
    if box:
        im = im.crop(box)
    im = im.resize((im.width * SCALE, im.height * SCALE), Image.NEAREST)
    im.save(os.path.join(OUT, name + '.png'), optimize=True)
