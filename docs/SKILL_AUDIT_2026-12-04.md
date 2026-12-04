# Skill Tree Audit — 2026-12-04

Read-only survey of `SKILL_TREES` (core/rpg/systems/characters/skillTree.js). **No balance numbers were changed.**

**Scope:** 249 skills across 45 classes / 56 trees.

## 1. SP cost curve by tier

| tier | n | min | median | max | outliers (cost <40% or >160% of tier median) |
|---|---|---|---|---|---|
| 1 | 73 | 8 | 12 | 15 | — |
| 2 | 77 | 12 | 15 | 25 | `ACOLYTE/group_heal`(25) |
| 3 | 60 | 20 | 30 | 40 | — |
| 4 | 39 | — | — | — | (no numeric costs) |

## 2. Prerequisite integrity (tier ≥ 2)

- `WARRIOR/cleave` T2 — no prerequisite at all (open tier skip)
- `WARRIOR/battle_cry` T2 — no prerequisite at all (open tier skip)
- `WARRIOR/whirlwind` T3 — no prerequisite at all (open tier skip)
- `WARRIOR/execute` T4 — no prerequisite at all (open tier skip)
- `ROGUE/shadow_step` T2 — no prerequisite at all (open tier skip)
- `ROGUE/blade_flurry` T2 — no prerequisite at all (open tier skip)
- `ROGUE/vanish` T3 — no prerequisite at all (open tier skip)
- `ROGUE/assassinate` T4 — no prerequisite at all (open tier skip)
- `MAGE/lightning_bolt` T2 — no prerequisite at all (open tier skip)
- `MAGE/blizzard` T3 — no prerequisite at all (open tier skip)
- `MAGE/meteor` T4 — no prerequisite at all (open tier skip)
- `MAGE/mana_drain` T2 — no prerequisite at all (open tier skip)
- `MAGE/mirror_image` T3 — no prerequisite at all (open tier skip)
- `BERSERKER/rampage` T2 — no prerequisite at all (open tier skip)
- `BERSERKER/reckless_assault` T3 — no prerequisite at all (open tier skip)
- `BERSERKER/dimensional_slash` T3 — no prerequisite at all (open tier skip)
- `BERSERKER/last_stand` T4 — no prerequisite at all (open tier skip)
- `PALADIN/consecration` T2 — no prerequisite at all (open tier skip)
- `PALADIN/lay_on_hands` T2 — no prerequisite at all (open tier skip)
- `PALADIN/avenging_wrath` T3 — no prerequisite at all (open tier skip)
- `PALADIN/divine_judgment` T4 — no prerequisite at all (open tier skip)
- `NECROMANCER/raise_skeleton` T2 — no prerequisite at all (open tier skip)
- `NECROMANCER/corpse_explosion` T2 — no prerequisite at all (open tier skip)
- `NECROMANCER/plague` T3 — no prerequisite at all (open tier skip)
- `NECROMANCER/army_of_dead` T4 — no prerequisite at all (open tier skip)
- `CHRONOMANCER/time_warp` T2 — no prerequisite at all (open tier skip)
- `CHRONOMANCER/temporal_rift` T2 — no prerequisite at all (open tier skip)
- `CHRONOMANCER/rewind` T3 — no prerequisite at all (open tier skip)
- `CHRONOMANCER/time_stop` T4 — no prerequisite at all (open tier skip)
- `MERCHANT/investment` T2 — no prerequisite at all (open tier skip)
- `MERCHANT/mercenary` T2 — no prerequisite at all (open tier skip)
- `MERCHANT/treasure_hunt` T3 — no prerequisite at all (open tier skip)
- `MERCHANT/money_rain` T4 — no prerequisite at all (open tier skip)
- `CLERIC/divine_wrath` T4 — no prerequisite at all (open tier skip)
- `CLERIC/blessing` T2 — no prerequisite at all (open tier skip)
- `CLERIC/cleanse` T2 — no prerequisite at all (open tier skip)
- `NINJA/final_eclipse` T4 — no prerequisite at all (open tier skip)
- `NINJA/shadow_clone_jutsu` T2 — no prerequisite at all (open tier skip)
- `NINJA/kunai_storm` T3 — no prerequisite at all (open tier skip)
- `MONK/enlightenment` T4 — no prerequisite at all (open tier skip)
- `MONK/whirlwind_kick` T2 — no prerequisite at all (open tier skip)
- `MONK/meditation` T2 — no prerequisite at all (open tier skip)
- `DRAGONSLAYER/wing_clipper` T2 — no prerequisite at all (open tier skip)
- `DRAGONSLAYER/scale_breaker` T3 — no prerequisite at all (open tier skip)
- `DRAGONSLAYER/tail_cleaver` T3 — no prerequisite at all (open tier skip)
- `DRAGONSLAYER/dragonfall` T4 — no prerequisite at all (open tier skip)
- `DRAGONSLAYER/piercing_shout` T4 — no prerequisite at all (open tier skip)
- `ELEMENTALIST/elemental_cataclysm` T4 — no prerequisite at all (open tier skip)
- `ELEMENTALIST/frost_nova` T2 — no prerequisite at all (open tier skip)
- `ELEMENTALIST/chain_lightning` T3 — no prerequisite at all (open tier skip)
- `WARLORD/phalanx_formation` T2 — no prerequisite at all (open tier skip)
- `WARLORD/rallying_cry` T2 — no prerequisite at all (open tier skip)
- `WARLORD/total_war` T4 — no prerequisite at all (open tier skip)
- `WARLORD/wide_cleave` T3 — no prerequisite at all (open tier skip)
- `WARLORD/shield_bash` T2 — no prerequisite at all (open tier skip)
- `WARLORD/banner_charge` T3 — no prerequisite at all (open tier skip)
- `DOOMSLAYER/eternal_rage` T2 — no prerequisite at all (open tier skip)
- `DOOMSLAYER/hellfire_blast` T2 — no prerequisite at all (open tier skip)
- `DOOMSLAYER/blood_siphon` T3 — no prerequisite at all (open tier skip)
- `DOOMSLAYER/crucible` T4 — no prerequisite at all (open tier skip)
- `AVATAR/primal_barrier` T2 — no prerequisite at all (open tier skip)
- `AVATAR/elemental_nova` T3 — no prerequisite at all (open tier skip)
- `AVATAR/universal_cataclysm` T4 — no prerequisite at all (open tier skip)
- `WARLOCK/soul_harvest` T4 — no prerequisite at all (open tier skip)
- `WARLOCK/curse_of_agony` T2 — no prerequisite at all (open tier skip)
- `WARLOCK/demon_armor` T2 — no prerequisite at all (open tier skip)
- `WARLOCK/hellfire` T3 — no prerequisite at all (open tier skip)
- `DRUID/natures_fury` T4 — no prerequisite at all (open tier skip)
- `DRUID/entangle` T2 — no prerequisite at all (open tier skip)
- `DRUID/healing_bloom` T2 — no prerequisite at all (open tier skip)
- `DRUID/thorn_surge` T3 — no prerequisite at all (open tier skip)
- `ARTIFICER/shield_generator` T2 — no prerequisite at all (open tier skip)
- `ARTIFICER/emp` T2 — no prerequisite at all (open tier skip)
- `ARTIFICER/mech_suit` T3 — no prerequisite at all (open tier skip)
- `ARTIFICER/omega_protocol` T4 — no prerequisite at all (open tier skip)
- `BARD/battle_hymn` T2 — no prerequisite at all (open tier skip)
- `BARD/mocking_tune` T2 — no prerequisite at all (open tier skip)
- `BARD/symphony` T3 — no prerequisite at all (open tier skip)
- `BARD/crescendo` T4 — no prerequisite at all (open tier skip)
- `SAMURAI/seven_cuts` T4 — no prerequisite at all (open tier skip)
- `SAMURAI/mindful_stance` T2 — no prerequisite at all (open tier skip)
- `SAMURAI/whirlwind_blade` T3 — no prerequisite at all (open tier skip)
- `LICH/death_bolt_asc` T2 — no prerequisite at all (open tier skip)
- `LICH/curse_of_ages` T2 — no prerequisite at all (open tier skip)
- `LICH/soul_bind` T3 — no prerequisite at all (open tier skip)
- `LICH/eternal_slumber` T3 — no prerequisite at all (open tier skip)
- `LICH/apocalypse_nova` T4 — no prerequisite at all (open tier skip)
- `TIMELORD/chrono_strike` T2 — no prerequisite at all (open tier skip)
- `TIMELORD/time_loop` T3 — no prerequisite at all (open tier skip)
- `TIMELORD/temporal_shield` T3 — no prerequisite at all (open tier skip)
- `TIMELORD/paradox_wave` T4 — no prerequisite at all (open tier skip)
- `SAINT/divine_light` T2 — no prerequisite at all (open tier skip)
- `SAINT/holy_resurrection` T3 — no prerequisite at all (open tier skip)
- `SAINT/guardian_angel` T3 — no prerequisite at all (open tier skip)
- `SAINT/heavenly_wrath` T4 — no prerequisite at all (open tier skip)
- `ARCHDRUID/spirit_bond` T2 — no prerequisite at all (open tier skip)
- `ARCHDRUID/thorn_armor` T2 — no prerequisite at all (open tier skip)
- `ARCHDRUID/ancient_growth` T3 — no prerequisite at all (open tier skip)
- `ARCHDRUID/gais_judgment` T4 — no prerequisite at all (open tier skip)
- `TYCOON/golden_barrier` T2 — no prerequisite at all (open tier skip)
- `TYCOON/bribe` T2 — no prerequisite at all (open tier skip)
- `TYCOON/market_crash` T3 — no prerequisite at all (open tier skip)
- `TYCOON/zeni_storm` T4 — no prerequisite at all (open tier skip)
- `ARCHMAGE/spell_shield` T2 — no prerequisite at all (open tier skip)
- `ARCHMAGE/reality_warp` T3 — no prerequisite at all (open tier skip)
- `ARCHMAGE/arcane_rain` T3 — no prerequisite at all (open tier skip)
- `ARCHMAGE/mana_surge` T3 — no prerequisite at all (open tier skip)
- `ARCHMAGE/singularity` T4 — no prerequisite at all (open tier skip)
- `VOIDWALKER/void_barrier` T2 — no prerequisite at all (open tier skip)
- `VOIDWALKER/essence_drain` T2 — no prerequisite at all (open tier skip)
- `VOIDWALKER/dimensional_rift` T3 — no prerequisite at all (open tier skip)
- `VOIDWALKER/abyssal_grasp` T3 — no prerequisite at all (open tier skip)
- `VOIDWALKER/oblivion` T4 — no prerequisite at all (open tier skip)
- `TEMPLAR/judgment_strike` T2 — no prerequisite at all (open tier skip)
- `TEMPLAR/divine_aura` T3 — no prerequisite at all (open tier skip)
- `TEMPLAR/sacred_ground` T3 — no prerequisite at all (open tier skip)
- `TEMPLAR/heavenly_sanctuary` T4 — no prerequisite at all (open tier skip)
- `TEMPLAR/divine_intervention` T4 — no prerequisite at all (open tier skip)
- `NIGHTBLADE/deadly_toxins` T2 — no prerequisite at all (open tier skip)
- `NIGHTBLADE/shadow_clone` T2 — no prerequisite at all (open tier skip)
- `NIGHTBLADE/eviscerate` T3 — no prerequisite at all (open tier skip)
- `NIGHTBLADE/eclipse` T4 — no prerequisite at all (open tier skip)
- `ZENMASTER/focused_meditation` T2 — no prerequisite at all (open tier skip)
- `ZENMASTER/ethereal_dodge` T2 — no prerequisite at all (open tier skip)
- `ZENMASTER/serene_impact` T3 — no prerequisite at all (open tier skip)
- `ZENMASTER/one_with_universe` T4 — no prerequisite at all (open tier skip)
- `DRAGON_GOD/leviathans_bane` T2 — no prerequisite at all (open tier skip)
- `DRAGON_GOD/dragonform` T3 — no prerequisite at all (open tier skip)
- `DRAGON_GOD/apocalypse_wing` T4 — no prerequisite at all (open tier skip)
- `DRAGON_GOD/dragon_gods_decree` T3 — no prerequisite at all (open tier skip)
- `DRAGON_LORD/scale_storm` T2 — no prerequisite at all (open tier skip)
- `DRAGON_LORD/lords_decree` T3 — no prerequisite at all (open tier skip)
- `DRAGON_LORD/flight_of_the_wyrms` T4 — no prerequisite at all (open tier skip)
- `DRAGON_LORD/dragon_lords_aegis` T3 — no prerequisite at all (open tier skip)
- `SHOGUN/iaijutsu` T2 — no prerequisite at all (open tier skip)
- `SHOGUN/daimyo_authority` T3 — no prerequisite at all (open tier skip)
- `SHOGUN/empire_strike` T4 — no prerequisite at all (open tier skip)
- `KAGE/phantom_step` T2 — no prerequisite at all (open tier skip)
- `KAGE/poison_needle` T2 — no prerequisite at all (open tier skip)
- `KAGE/thousand_shadows` T4 — no prerequisite at all (open tier skip)
- `VIRTUOSO/war_march` T2 — no prerequisite at all (open tier skip)
- `VIRTUOSO/serenade_of_peace` T2 — no prerequisite at all (open tier skip)
- `VIRTUOSO/crescendo` T3 — no prerequisite at all (open tier skip)
- `VIRTUOSO/requiem_of_the_void` T4 — no prerequisite at all (open tier skip)
- `GRAND_INVENTOR/force_field` T2 — no prerequisite at all (open tier skip)
- `GRAND_INVENTOR/automated_turret` T2 — no prerequisite at all (open tier skip)
- `GRAND_INVENTOR/overclock` T3 — no prerequisite at all (open tier skip)
- `GRAND_INVENTOR/orbital_strike` T4 — no prerequisite at all (open tier skip)
- `DIVINE_FIST/heavenly_step` T2 — no prerequisite at all (open tier skip)
- `DIVINE_FIST/eight_gates` T3 — no prerequisite at all (open tier skip)
- `REAPER/death_mark` T2 — no prerequisite at all (open tier skip)
- `REAPER/soul_shield` T2 — no prerequisite at all (open tier skip)
- `REAPER/grim_reaping` T3 — no prerequisite at all (open tier skip)
- `GOD_HAND/pressure_point` T2 — no prerequisite at all (open tier skip)
- `GOD_HAND/ki_blast` T2 — no prerequisite at all (open tier skip)
- `GOD_HAND/meditation` T3 — no prerequisite at all (open tier skip)
- `DEATH_LORD/raise_dead` T2 — no prerequisite at all (open tier skip)
- `DEATH_LORD/death_aura` T2 — no prerequisite at all (open tier skip)
- `DEATH_LORD/soul_tether` T3 — no prerequisite at all (open tier skip)

## 3. Duplicate skill ids across classes

- `cleave`: FIGHTER/OFFENSE, WARRIOR/COMBAT
- `execute`: FIGHTER/OFFENSE, WARRIOR/COMBAT
- `shield_bash`: FIGHTER/DEFENSE, WARRIOR/COMBAT, WARLORD/COMMAND
- `backstab`: SCOUT/ASSASSINATION, ROGUE/ASSASSINATION
- `assassinate`: SCOUT/ASSASSINATION, ROGUE/ASSASSINATION
- `smoke_bomb`: SCOUT/EVASION, ROGUE/ASSASSINATION
- `shadow_step`: SCOUT/EVASION, ROGUE/ASSASSINATION
- `fireball`: APPRENTICE/FIRE_MAGIC, MAGE/ARCANE
- `meteor`: APPRENTICE/FIRE_MAGIC, MAGE/ARCANE
- `frost_bolt`: APPRENTICE/ICE_MAGIC, MAGE/ARCANE
- `blizzard`: APPRENTICE/ICE_MAGIC, MAGE/ARCANE
- `time_warp`: APPRENTICE/ARCANE_MAGIC, CHRONOMANCER/TIME
- `smite`: ACOLYTE/HOLY_MAGIC, CLERIC/DIVINE
- `divine_judgment`: ACOLYTE/HOLY_MAGIC, PALADIN/HOLY
- `heal`: ACOLYTE/HEALING, CLERIC/DIVINE
- `blessing`: ACOLYTE/PROTECTION, CLERIC/DIVINE
- `bribe`: MERCHANT/GOLD, TYCOON/WEALTH
- `ki_blast`: MONK/ZEN, GOD_HAND/MARTIAL
- `meditation`: MONK/ZEN, GOD_HAND/MARTIAL
- `crescendo`: BARD/MUSIC, VIRTUOSO/MUSIC

_Duplicate ids are fine only when definitions are identical — spot-check before reuse._

## 4. Content gaps

- **No desc AND no effect payload (12):** `AVATAR/elemental_avatar`, `LICH/phylactery`, `TIMELORD/temporal_mastery`, `SAINT/sainthood`, `TYCOON/infinite_wealth`, `DRAGON_GOD/dragonform`, `DRAGON_GOD/empyreal_ward`, `DRAGON_GOD/dragon_gods_decree`, `DRAGON_LORD/wyrm_call`, `DRAGON_LORD/lords_decree`, `DRAGON_LORD/dragon_lords_aegis`, `VIRTUOSO/heavenly_melody`
- **No/falsy cooldown (5):** `AVATAR/elemental_avatar`, `LICH/phylactery`, `TIMELORD/temporal_mastery`, `SAINT/sainthood`, `TYCOON/infinite_wealth`
- **Effect-defined without desc (209):** intentional style — effects drive these; add desc only when players need the flavor.

## 5. Skills per class × tree

| class | tree | skills | tiers |
|---|---|---|---|
| FIGHTER | OFFENSE | 3 | 1,2,3 |
| FIGHTER | DEFENSE | 3 | 1,2,3 |
| FIGHTER | COMBAT_MASTERY | 1 | 1 |
| SCOUT | ASSASSINATION | 3 | 1,2,3 |
| SCOUT | EVASION | 3 | 1,2,3 |
| SCOUT | PRECISION | 1 | 1 |
| APPRENTICE | FIRE_MAGIC | 3 | 1,2,3 |
| APPRENTICE | ICE_MAGIC | 3 | 1,2,3 |
| APPRENTICE | ARCANE_MAGIC | 2 | 1,3 |
| ACOLYTE | HOLY_MAGIC | 3 | 1,2,3 |
| ACOLYTE | HEALING | 3 | 1,2,3 |
| ACOLYTE | PROTECTION | 1 | 1 |
| WARRIOR | COMBAT | 6 | 1,2,3,4 |
| ROGUE | ASSASSINATION | 6 | 1,2,3,4 |
| MAGE | ARCANE | 8 | 1,2,3,4 |
| BERSERKER | RAGE | 6 | 1,2,3,4 |
| PALADIN | HOLY | 6 | 1,2,3,4 |
| NECROMANCER | UNDEATH | 6 | 1,2,3,4 |
| CHRONOMANCER | TIME | 6 | 1,2,3,4 |
| MERCHANT | GOLD | 6 | 1,2,3,4 |
| CLERIC | DIVINE | 5 | 1,2,4 |
| NINJA | SHADOW | 5 | 1,2,3,4 |
| MONK | ZEN | 5 | 1,2,4 |
| DRAGONSLAYER | SLAYER | 5 | 1,2,3,4 |
| DRAGONSLAYER | GUARD | 3 | 1,4 |
| ELEMENTALIST | ELEMENTS | 5 | 1,2,3,4 |
| WARLORD | COMMAND | 7 | 1,2,3,4 |
| DOOMSLAYER | DESTRUCTION | 5 | 1,2,3,4 |
| AVATAR | ASCENSION | 4 | 1,2,3,4 |
| WARLOCK | DARK | 5 | 1,2,3,4 |
| DRUID | NATURE | 5 | 1,2,3,4 |
| ARTIFICER | TECH | 6 | 1,2,3,4 |
| BARD | MUSIC | 6 | 1,2,3,4 |
| SAMURAI | BUSHIDO | 5 | 1,2,3,4 |
| LICH | IMMORTALITY | 6 | 1,2,3,4 |
| TIMELORD | MASTERY | 5 | 1,2,3,4 |
| SAINT | HOLINESS | 5 | 1,2,3,4 |
| ARCHDRUID | GUARDIAN | 5 | 1,2,3,4 |
| TYCOON | WEALTH | 5 | 1,2,3,4 |
| ARCHMAGE | ARCANE | 6 | 1,2,3,4 |
| VOIDWALKER | VOID | 6 | 1,2,3,4 |
| TEMPLAR | DIVINE | 6 | 1,2,3,4 |
| NIGHTBLADE | SHADOW | 5 | 1,2,3,4 |
| ZENMASTER | ZEN | 5 | 1,2,3,4 |
| DRAGON_GOD | DRACO | 4 | 1,2,3,4 |
| DRAGON_GOD | ASCENDANCY | 2 | 1,3 |
| DRAGON_LORD | DOMINION | 4 | 1,2,3,4 |
| DRAGON_LORD | BROOD | 1 | 3 |
| SHOGUN | WAR | 4 | 1,2,3,4 |
| KAGE | SHADOW | 4 | 1,2,4 |
| VIRTUOSO | MUSIC | 5 | 1,2,3,4 |
| GRAND_INVENTOR | TECH | 5 | 1,2,3,4 |
| DIVINE_FIST | DIVINE | 4 | 1,2,3 |
| REAPER | HARVEST | 4 | 1,2,3 |
| GOD_HAND | MARTIAL | 4 | 1,2,3 |
| DEATH_LORD | DEATH | 4 | 1,2,3 |

## 6. maxLevel spread per tier

- T1: max1×4 · max5×69
- T2: max3×15 · max5×62
- T3: max3×23 · max5×37
- T4: max1×1 · max3×37 · max5×1
