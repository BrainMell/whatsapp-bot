# Cartoon (toon) shader

**Code:** `core/rpg/systems/shared/toonShader.js` · used by `world/worldAtlasRenderer.js` (world map) and `world/structureScenes.js` (every structure card: `.j shop`, mines, barracks, …).

Looks (`PRESETS`): `comiccel` (default, owner pick: comic ink + cel bands), `classic`, `bold`, `cel`, `storybook`, `comic`, `pastel`.

- Pick one globally with the env var `TOON_STYLE=<name>`, or per call with `toonStyle: '<name>'`.
- `cartoon: false` on a render call turns the pass off.
- The shader runs on the scene only; panel text is drawn afterwards so it stays crisp.
- Structure cards use `edgeBlur: 2` so thin hex-tile seams do not ink as dashes.
- Card cache keys include the preset name, and `shared/mediaCache.js` now hashes the real render files (it used stale flat paths before, so art edits never busted baked cards).
