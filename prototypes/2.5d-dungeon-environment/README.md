# 2.5D Dungeon Environment Prototype

This is an isolated visual experiment for the WhatsApp RPG. It does not change live combat, dungeon generation, encounter selection, or the production renderers.

## What this prototype tests

- A richer forest backdrop using existing RPG environment art.
- A layered composition: distant scenery, playable ground band, foreground foliage.
- Existing player and enemy sprites staged on the same ground plane.
- A side-on combat-card composition with enough environmental depth to avoid the current flat-background feel.

## Important scope note

The WhatsApp RPG is turn-based and renders encounter images/cards. It is not currently a real-time Godot side-scroller. This prototype therefore tests the *visual language* of a 2.5D side-view encounter card, not a playable 3D camera or movement system. If this direction is approved, the next step is to adapt the production Node Canvas / Go render pipeline.

## Run

From the repository root:

```bash
node scripts/render_25d_dungeon_prototype.js
```

Output: `scripts/render_out/25d_dungeon_prototype.png`

The script only reads existing assets and writes its preview to `scripts/render_out/`. It does not alter production assets or runtime files.

## Asset resolution

The script checks the repository's existing player/environment assets and the companion `Bot_genaration` asset layout for the enemy sprite. If an asset is unavailable locally, it reports the missing path instead of inventing a replacement.

## Review questions

1. Does the world feel like a place rather than a flat battle backdrop?
2. Is the side-on staging still readable for turn-based combat?
3. Is the foreground depth too busy around the player/enemy silhouettes?
4. Should rank progression change biome, vegetation density, architecture, lighting, or all four?
