# RPG Asset Licenses

Every third-party asset dropped into `core/rpgasset/` is logged here:
file(s), source URL, author, license, date added. Verified against the
license text shipped inside each download (not the page summary).

| File(s) | Source | Author | License | Added | Notes |
|---|---|---|---|---|---|
| `guildwar/ruins/atlas/props_atlas.png` + `props_atlas.json` | https://github.com/crawl/crawl (tiles shipped with Dungeon Crawl Stone Soup; pack fetched from https://opengameart.org/content/dungeon-crawl-32x32-tiles) | Dungeon Crawl Stone Soup dev team + contributors | CC0 (license text inside the pack: `LICENSE.txt` — "No Copyright … dedicated to the Commons") | 2026-11-02 | 26 props (torches, banner, broken columns, chests, crate, sarcophagus, statues, idols, altar, fountains, mold, bones) cropped from the 32x32 tileset, trimmed, shelf-packed. Drawn at scale 2. |
| `enemies/abyss/colossal/abyssal_god.png` | https://opengameart.org/content/demon-statue-flare-sprite-sheets | ryan.dansie | CC0 (stated on the OGA page) | 2026-11-02 | Front-facing frame (row 7, cell 0 of `demon_statue.png`), trimmed to 110x136 native — used as-is, no upscale (handoff rule). Mild abyss-palette regrade (tint only, no geometry). |
| `guildwar/conquest/{walls,floors,gates,turrets}/*.png` | https://github.com/crawl/crawl (`crawl-ref/source/rltiles/dngn/{wall,floor,doors,statues}`); RLTiles heritage | DCSS dev team + contributors (RLTiles public-domain base) | CC0 / public domain (`rltiles/license.txt`: "public domain roguelike tileset RLTiles"; DCSS tiles CC0) | 2026-11-13 | Conquest siege art: biome walls, gates (closed/runed/broken/open), floors, statue turrets (archer, fire/winter/entropy orbs). Copied unmodified by `scripts/conquest/bake_assets.py`. || `classcards/{fighter,scout,apprentice,acolyte}.png` | https://github.com/game-icons/icons (`lorc/crossed-swords`, `lorc/high-shot`, `lorc/wizard-staff`, `lorc/holy-symbol`; SVG rasterised to 256 px white glyphs, tinted at render time) | Lorc (game-icons.net) | **CC BY 3.0** (repo `license.txt`: "Icons provided under the Creative Commons 3.0 BY or CC0") - attribution REQUIRED: credited here and in the `classCard.js` header comment (no text on the image itself, owner's call 2026-12-07) | 2026-12-07 | starter-class card in `.awaken` (`arcanecore/classCard.js`) |
| `guildwar/conquest/golems/{clay,stone,iron,rune}.png` | Free Mythic Monsters (willibab) 023/020/012/025, 3x size, cropped | `packs/monsters/mythic-monsters` | itch.io free pack, "see source page" licence | 2026-11-16 | replaced the former dungeon `enemies/` sprites so no dungeon enemy art appears in Conquest. |
| `interior_npcs/{merchant,alchemist,smith,healer,guard_left,guard_right}.png` | https://github.com/crawl/crawl (`crawl-ref/source/rltiles/mon/humanoids/{halfling,dwarf}.png`, `humanoids/humans/{arcanist,human3,vault_guard,vault_sentinel}.png`) | Dungeon Crawl Stone Soup contributors; some tiles from the public-domain RLTiles set | CC0 (the DCSS repo ships `crawl-ref/docs/license/cc0.txt`; `rltiles/license.txt` credits public-domain RLTiles). Per-tile authorship not individually checked | 2026-12-13 | Stand-ins for the procedurally drawn shopkeeper/alchemist/smith/healer/guards in the base interiors; drawn nearest-neighbour by `interiorKit.sprite`. |

Both packs are CC0: no attribution required in-game; this log is kept for
provenance anyway.

## Rejected this pass (license / style)

- FGA/CraftPix monster pack (itch) — license redirects to craftpix.net
  file-licenses (attribution / account-bound); handoff says skip.
- "2D - Elemental Monster Spritesheets" (2DPIXX, CC-BY 4.0) — usable license
  but the art is chibi/cartoon "fly" creatures: wrong style for colossal
  abyss bosses, so not used.
- Kenney "Isometric Miniature Dungeon" — rejected in the handoff itself
  (3D-render look).

## Known gaps / notes

- Colossal art exists only for `ABYSSAL_GOD`. The other abyss boss ids
  (INFECTED_COLOSSUS, CORRUPTED_GUARDIAN, MUTATED_OVERSEER, ELDER_CHAOS,
  ELEMENTAL_ARCHON, VOID_HARBINGER, PRIMORDIAL_CHAOS, VOID_CORRUPTED,
  VOID_TITAN) have no license-clear >=128 px front-facing source found this
  pass; they keep rendering through the classic sheet pool (unchanged).
- Layered halls shipped for `obsidian_throne`, `drowned_crypt`,
  `void_sanctum`, composed and palette-graded from the same CC0 DCSS tiles
  (walls `church_*` / `catacombs_*` / `cobalt_stone_*` / `crystal_wall_*`,
  floors `black_cobalt_*` / `bog_green_*`, props `crumbled_column_*`,
  `zot_pillar`, `sarcophagus_open`, `boulder`, `mold_large_*`).
- The DCSS torch flames + zot pillar keep the artists' native semi-alpha
  pixels (glow), and the demon statue keeps its native soft shading — these
  are source-art alpha, not resize fringe; every other prop edge is hard.

## vfx_static/ (2026-11-14) — static VFX library for skill / ultimate / basic-attack cards
Built by `scripts/vfx/build_static_vfx.py` from `New Assets/vfx/*` (best single frame per effect, cropped). Per-pack terms live in each source folder's README.
| Pack folder | Source | Terms |
|---|---|---|
| `aw/` | artistworld — AW VFX Mega Pack (free) | personal + commercial, modify/recolor OK |
| `pvfx/` | nerijs — PVFX Foundry | CC0 1.0 |
| `pimen/` | Pimen — Dark/Holy/Ice spell effects, Battle VFX smears | use + modify, personal + commercial |
| `frostwindz/` | Frostwindz — Pixel Art VFX Slashes, Animated Portal | personal + commercial, modification OK |
| `pipoya/` | Pipoya — HEX Shield, Light Pillar, Time Magic | commercial + personal |
| `pixogen/` | Pixogen — Pixel Art RPG VFX Lite | CC0 |
| `slashfx/` | Jason Tomlee — Slash FX (demo) | CC BY 4.0 — credit "Jason Tomlee" |
| `sangoro/` | Sangoro — Anime Attack Effects | CC BY-SA 4.0 — credit "Sangoro" |
| `pixelspells/` | The Pixel Game — Pixel Spells starter | commercial + non-commercial |
| `gothicvania/` | Ansimuz — Gothicvania Magic Pack 9 | not stated on the page — confirm before public release |

## Animated ultimate sets (core/rpgasset/vfx/packs/newvfx)
59 clips exported from `New Assets/vfx/nerijs-pvfx-foundry` (pvfx foundry, pixel VFX; see that pack's licence in `New Assets/vfx/README.md`) by `scripts/vfx/export_ult_sets.py`, mapped per class theme through `vfx_assets.json` overrides (`layer@CLASS`, `fx:<name>@CLASS`).

## Conquest Titan bosses (core/rpgasset/guildwar/conquest/golems/titan_*.png)
Built by `scripts/vfx/build_titans.py` from `core/rpgasset/packs/monsters`: Frost Guardian (chierit), Minotaur (chierit), Free Mythic Monsters (willibab) - itch.io free packs, "see source page" licences (see packs/README.md); confirm commercial terms before public release.

## Abyss

Abyss monsters are cropped and upscaled from the Mythic Monsters free pack (see packs/monsters/mythic-monsters), built by scripts/abyss/build_bestiary.py. Abyss environments are procedurally generated by scripts/abyss/build_halls.py; no AI-generated art is used. The Abyssal God keeps the CC0 DCSS demon statue.

## purse/
Coin, pouch and table sprites cut from owner-generated artwork.
