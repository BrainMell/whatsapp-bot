# Guild War (Conquest) — how it should work, head to toe

Code root: `core/rpg/systems/guildwar/` (lifecycle, legacy ruins war) and `core/rpg/systems/guildwar/conquest/` (the war itself).
Conquest is the guild war. `GW_CONQUEST=0` or `GW_CONQUEST_MODE=legacy` brings the old ruins war back.

## 1. The fantasy

Guilds are rival companies on one seeded realm map of hex-like land tiles (about 3,500 per realm). Everyone starts at their guild Keep. You win by holding more valuable land than anyone else when the clock ends. Land is taken by walking there; what happens on arrival depends on the tile kind.

Three rules the design never breaks:

1. **Everybody plays.** Every member can walk, mine, fight and claim. Leaders add command powers (muster, send, writs, fortify) on top; they never gate basic play.
2. **You are never stuck.** Every state a player can be in has a timer, an AFK default and a way out (`cq retreat`). The ticker heals impossible states.
3. **One truth.** One document per war holds all state. Chat commands only change it through `store.mutate`; only the ticker resolves time.

## 2. Lifecycle

```
registration (GuildWarEvent REGISTRATION)
   │  .war start / join …  (legacy doc, per host group)
   ▼
startEvent  ──► legacy event becomes ACTIVE
   │            conquest/launch.launch(): newWar(), index every member jid -> war key, post "THE MAP IS OPEN", warm art
   ▼
ACTIVE  (guildwar/state.js tick, flow-lease holder only)
   │   every tick: conquest/ticker.tickWar  →  engine.tick  →  deliver events (cards, DMs, group lines)
   │   players: `cq …` from any chat (group or DM)
   ▼
endsAt reached  →  engine emits war_end  →  state.endEvent()  →  standings posted
```

Test war: `.war cqtest` builds its own in-memory event, 7x faster timers, two NPC guilds, its own 4 s ticker. Same engine, same commands.

### Who runs time
Only `ticker.tickWar` calls `engine.tick`. Commands never tick. (Old behaviour: every command also ticked and threw the resulting events away, so arrivals and siege rounds that happened to be due during a command were applied silently and nobody was told.) After a command the group path runs `tickWar` once so a completed round resolves immediately.

Multi-bot rule: the bot a player talks to claims `tickOwner` for 30 s, so the bot that can reach the chat is the one that delivers. The flow lease in `state.js` picks the background runner.

## 3. Player state machine

`p.status` is one of:

| status | meaning | leaves when |
|---|---|---|
| `idle` | standing at `p.at` | any command |
| `transit` | walking, `p.marchId` set | arrival tick, `cq retreat`, `cq recall`, teleport |
| `breach` | in a siege / ritual / treaty, `p.breachId` set | encounter resolves, expires, or `cq retreat` |

Invariants (enforced by `engine.heal` at the top of every tick):
- `transit` implies the march exists; `breach` implies the breach or encounter exists; else the player is set to `idle`.
- `idle` always has a valid `p.at` (falls back to the guild Keep).
- A breach with nobody in it is deleted.

`p.from` remembers where an assault started. A failed siege, an expired or failed rite and a retreat all put the player back on `p.from`, so a loss never leaves you marooned on an enemy tile.

## 4. Movement and reach

- **Who:** any member, for themselves (`cq march <#>`). Leaders additionally command others.
- **Where:** `cq targets` lists tiles bordering your territory (the frontier). `cq march <#>` takes a number from your last list. If the list is stale the engine answers with the real reason ("you already hold that tile", "shielded", …), never silence.
- **How long:** `45 s × tiles`, clamped to 20 s – 8 min. Test wars ×0.15.
- **Teleport:** War Writs (master only) snap people to a held Ley Gate or one tile past the border; Skyfall (once per war) strikes anywhere.
- **Orders budget** applies only to commanding other people: officers 6/hr, master 40/hr. Walking yourself is free.
- **Recall / retreat:** `cq recall` cancels your whole march (leader or member). `cq retreat` removes only yourself from a march, siege or rite.

## 5. Arrival and claiming

On arrival (`engine.arrive`):

1. Own tile → reinforce.
2. Rival tile still shielded → bounced.
3. **Someone is already fighting there:**
   - same guild: you join the live siege or rite (one fight per tile, never two);
   - rival guild: you fall back to where you came from and are told why.
4. Claim by tile kind:

| kind | how it is taken |
|---|---|
| plain, village, forest, gem vein | claimed on arrival (if undefended) |
| pass, fortress, ley gate, keep, held tiles | Wall Breach siege |
| ruins | glyph rite (`cq ritual ☀ ☾ ✦ ❄`, 4 tries, 6 min) |
| shrine | treaty (`cq offer supplies | gems | oath`, 5 min) |
| Titan's lair | boss siege against iron and rune golems |

Fresh conquests are shielded 5 min (so a tile cannot ping-pong); a repelled assault leaves a 90 s rest on the tile.

## 6. Siege (Wall Breach)

Phase 1 breaks four wall sections (gate, two towers, curtain) with `ram ladder sapper fire rune shield scout`; phase 2 fights the golems with `strike guard shatter lure rally ult`. Each round (75 s, ×0.15 in tests) draws an environment card. Anyone who does not act is auto-played (`ram` / `strike`), so a siege always finishes within 12 rounds. Joiners arrive with full HP and fight from the next round.

## 7. Economy and score

- Tile yields score and supplies per hour by kind; upkeep beyond 8 tiles.
- War Writs trickle in (2/hr) and drop from Titans; supplies buy walls, golems, turrets.
- Aether Gems: mined on veins, banked at the Keep or a Ley Gate, spent in the summon shop.
- Final score: hourly score + 2 per tile + 25 per held Titan.

## 8. Connection points (where it used to break) and the fix

| seam | what broke | fix |
|---|---|---|
| `marchSolo` → `spendOrder` | members could not move at all; officers ran out after 6 | solo marching no longer uses the order budget |
| two marchers → one tile | each arrival started its own siege; double claims, double rewards | `activeOn` merges same-guild arrivals, bounces rivals |
| command path `E.tick` | events produced during a command were dropped | commands do not tick; the ticker owns time and delivery |
| failed siege / rite | player stayed on the enemy tile | `p.from` restores position |
| stuck `transit` / `breach` | status pointing at a deleted march/breach locked the player forever | `engine.heal` each tick |
| no way out of a fight | had to wait up to 15 min | `cq retreat` |
| expired encounter | silent | `encounter_expired` event + DM |

## 9. What makes it engaging (design backlog, ordered)

Findings from comparing the usual territory and guild-war formats (adjacency fronts, shields, objectives, async turns): the loops that hold people are a visible shared front line, short personal actions with a clear payoff, and a reason to log in at a given hour.

1. **Front-line feed:** one group message per hour with border changes, who took what, who is exposed.
2. **Roles that matter:** scouts (reveal garrisons), miners (supply), breakers (siege damage), healers (rally). Give each a unique `cq` verb so a mixed party beats a stack of one class.
3. **Catch-up:** trailing guilds get cheaper writs and shorter shields; leaders get larger upkeep. Stops snowballing.
4. **Objectives:** a rotating "contested relic" tile worth triple score for the last hour.
5. **Personal progress:** per-member contribution score (tiles taken, damage, ore banked) shown on `cq top` so solo players feel counted.
6. **Alerts:** a defender DM when a tile of theirs is marched on (ETA), so defence is possible.

## 10. Test plan

- `node core/rpg/systems/guildwar/conquest/selftest.js` — invariants (members march, members cannot command, retreat frees, siege math, art renders).
- `scratchpad` simulations used for this pass: engine loop (36 tiles taken by one master in 40 moves, no stuck states), merge and retreat scenario, and a full-stack run through `handleChat` + ticker + in-memory store with two players (both march, one siege, tile claimed, second march accepted immediately).
- Manual on the box after deploy: `.war cqtest`, `cq targets`, `cq march 1` from two accounts at once, `cq retreat` during a siege.

## 11. Known gaps

- Art rendering was not exercised in the simulation (canvas native module unavailable there).
- Cross-bot delivery depends on `tickOwner`; if a war's chat is unreachable from the bot holding the lease, arrivals still resolve but the card may be delayed until a player types.
- Backlog items in §9 are not built yet.
