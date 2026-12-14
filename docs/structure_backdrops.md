# Structure backdrops (owner art)

`core/rpg/systems/world/structureBackdrops.js` paints the owner's generated art as the MAIN background of these base cards
(`renderStructureCard`, so `.j shop`, hospital, brewing, forging, repairs and the hunting-grounds card all get it):

| card type | art | notes |
|---|---|---|
| `shop` | `rpgasset/structure_bg/shop.jpg` | |
| `medbay` | `medbay.jpg` | hospital / healing |
| `alchemy` | `alchemy.jpg` | brewing. Art is painted at NIGHT, so daylight is lifted on |
| `blacksmith` | `blacksmith.jpg` | forging AND repairs (`activity: 'forging' | 'repair'` adds anvil sparks) |
| `hunting` | `hunting.jpg` | the hunting-grounds viewer + activity cards (the animated `.j hunt` GIF is untouched) |

**Day/night:** the game's phase (`shared/dayNight`) is worn on the art: windows/sky are repainted per hour (dawn, day, golden, dusk,
night with stars + moon), the scene gets `dayNight.grade()`, and lamps / forge / cauldron / campfire glow through the dark.
Pixel classification of window glass is done once per type; coordinates live in `SPEC` (source-art pixels).
The ledger / banner / panel are drawn on top exactly as before. No toon shading on these.

Opt out per call with `backdrop: false` (falls back to the old interiors / scenes).
`mediaCache` hashes the module and the five images, so replacing the art busts the cached cards.
