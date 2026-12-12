# Ludo (`.g ludo ...`)

> **Quick reference**
> - Command router: `core/engine.js` (search `ludo start`, ~L32923) and the group-departure hook (`handleParticipantLeave`, ~L9122)
> - Command layer: `core/games/ludo/index.js` - chat I/O only
> - Rules: `core/games/ludo/engine.js` - pure state machine, no I/O
> - Geometry: `core/games/ludo/board.js` - ring, home columns, safe squares, yards
> - Drawing: `core/games/ludo/render.js` (cached static board + per-turn overlay) and `core/games/ludo/anim.js` (dice + move clips)
> - Tests: `node scripts/ludo_engine_test.js` (rules + 200-game fuzz), `node scripts/ludo_flow_test.js` (real handlers, fake socket), `scripts/e2e_ludo.js` (needs Mongo)
> - Win clip: `core/games/winClips.js` -> `ludo()`. Clip encoder: `core/games/clipEncode.js` (one ffmpeg at a time)

## 1. What it is

2-4 registered players race four pieces around a 52-square ring and up a private home column to the centre.
Winner gets **500 Zeni**; every pair of players gets +5 relationship. Leaving, `.g ludo end`, or leaving the group is a forfeit
(the last player standing wins).

| Rule | Detail |
|---|---|
| Entering | Roll a **6** to bring a piece out onto your start square |
| Extra turn | A 6, a capture, or a piece reaching home |
| Burn | **3 sixes in a row** voids the third roll and loses the turn |
| Capture | Land on a lone enemy piece -> it goes back to its yard (not on safe squares) |
| Safe squares | The four start squares and the four star squares. Entering from the yard still captures an enemy on *your own* start |
| Wall | 2+ pieces of one colour on a square. Enemies can neither land on **nor pass** it; own pieces are unaffected |
| Finish | Exact roll to reach the centre |
| No rerolls | A rolled die must be played if any piece can move; a lone legal move is auto-played |
| Seating | 2 players -> red + yellow (opposite corners); 3 -> red, green, yellow; 4 -> all |

Piece model (shared by engine, renderer and animations): `progress` is `-1` yard, `0..50` ring
(`ring = (START[color] + progress) % 52`), `51..55` home column, `56` finished.

## 2. Execution tree

```text
".g ludo roll"
└── core/engine.js            -> ludo.rollDice(sock, chatId, senderJid, BOT_MARKER, m)
    └── ludo/index.js         rollDice()
        ├── withLock(chatId)                      one command per chat at a time (no interleaved clips)
        ├── validate (game exists, your turn, not forfeited, no pending roll)
        ├── engine.rollDice()                     burn / no-move / choose resolved in the rules engine
        ├── anim.getDiceClip(color, roll)         premade mp4 from memory -> instant
        ├── (one legal move) engine.movePiece()   + anim.renderMoveClip() starts rendering NOW
        ├── send dice clip
        └── send hop clip | board JPEG (+ winClips on victory)
".g ludo move 2" -> index.movePiece -> engine.movePiece -> anim.renderMoveClip -> send
".g ludo board"  -> index.showBoard  -> render.renderBoardJpeg (~40 ms once the static board is cached)
```

Refusals always `return { success: false, message }` - **engine.js sends that message**, so handlers must never send it
themselves and never return a bare `{ success: false }` (that sent `text: undefined` and showed "Command failed").

## 3. How it stays fast

- The static board (yards, ring, stars, home columns, centre) is painted once and cached; a turn only paints pawns, walls, chips.
- Dice clips: 24 tiny mp4s (4 colours x 6 faces) rendered once in the background after the first game starts, cached in
  memory and on disk under `getDataPath('ludo_clips')`. A roll sends instantly.
- Move clips: ~40 frames at 640px, only pawns repaint (about 0.5 s). Rendering starts before the dice clip is sent so they overlap.
- All encodes go through `clipEncode` (single queue, low priority ffmpeg, hard timeout).

## 4. How to modify

| Want to change | Edit |
|---|---|
| Win reward / idle timeout | `WIN_REWARD`, `IDLE_MS` at the top of `ludo/index.js` |
| House rules (burn limit, what gives an extra turn, wall behaviour, safe squares) | `ludo/engine.js` (`rollDice`, `planMove`, `movePiece`) and `SAFE` in `board.js` |
| Board colours / look | `PALETTE` and `getStatic()` in `render.js`. Bump `CACHE_VERSION` in `anim.js` so old cached dice clips regenerate |
| Clip size / speed | `LUDO_CLIP_SIZE` env var, `MOVE.FPS`, `segFrames` in `anim.js` |
| Seating | `seating()` in `board.js` |

## 5. Noob readthrough

---
- **Pure engine vs command layer**: `engine.js` never talks to WhatsApp, so `scripts/ludo_engine_test.js` can play 200 random games
  in a second. If you put chat code in it, you lose that.
- **`withLock`**: a promise chain per chat. Without it, two people typing `roll` at once could both pass the checks while the first
  one is still rendering a clip.
- **`generator functions` (`function*`) in `anim.js`**: each `yield` hands one video frame to ffmpeg, letting the bot breathe between frames.
- **`.catch(() => {})` on `pendingMove`**: the render starts early; if it fails before we await it, Node would otherwise report an
  unhandled rejection. The real error is handled where it is awaited.
- **Timers**: every game has one idle `setTimeout` (`game.timeout`), cleared in `dispose()` on every exit path.
